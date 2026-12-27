import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { beforeEach, describe, it } from 'node:test';

import { forgetRefusedFiles, getEncryptionFiles } from '../src/encryption-files.ts';
import { OUR_COPY } from '../src/our-copy.ts';

const FILE = Uint8Array.from({ length: 1_000_000 }, (_, index) => index % 251);
const KEY = FILE.slice(0, 10);
const LIST = {
  response: {
    fheKeyInfo: [{ fhePublicKey: { dataId: '1', urls: ['https://files/key'] } }],
    crs: { 2048: { dataId: '2', urls: ['https://files/crs'] } },
  },
};

/** Sends these bytes, and then loses the connection if `breaks` is true. */
function send(bytes: Uint8Array, breaks: boolean, gaveUp = () => false) {
  let at = 0;
  return new ReadableStream({
    async pull(controller) {
      // The pieces take turns, like on a real connection.
      await new Promise((resolve) => setImmediate(resolve));
      if (gaveUp()) controller.error(new DOMException('gave up', 'AbortError'));
      else if (at < bytes.length) controller.enqueue(bytes.slice(at, (at += 30_000)));
      else if (breaks) controller.error(new TypeError('connection lost'));
      else controller.close();
    },
  });
}

void describe('the encryption files', () => {
  let asked: string[];
  let progress: number[];
  /** How many of the next pieces lose the connection halfway. */
  let losses: number;
  /** True if a lost connection brings nothing at all. */
  let silent: boolean;
  /** True if the server ends a piece halfway as if it were complete, instead of losing the connection. */
  let quietly: boolean;
  /** How many times the server does not say how big a file is. */
  let sizeHidden: number;
  /** The big file. */
  let crs: Uint8Array;
  /** Every piece except the first one waits for this. */
  let held: Promise<void> | undefined;
  /** The waits of 30 seconds, on a clock that only moves when a slow piece arrives. */
  let slowClock: { now: number; waits: Map<number, { at: number; run: () => void }> } | undefined;
  /** How many times asking for the list of files fails first. */
  let listFails: number;
  let downNow: number;
  let mostAtOnce: number;
  let emptyStore: () => void;
  /** What our own website sends for its copy. */
  let ours: () => Response;

  beforeEach((t) => {
    asked = [];
    progress = [];
    losses = 0;
    silent = false;
    quietly = false;
    sizeHidden = 0;
    crs = FILE;
    held = undefined;
    slowClock = undefined;
    listFails = 0;
    downNow = 0;
    mostAtOnce = 0;
    ours = () => assert.fail('asked for our copy');
    LIST.response.crs[2048].dataId = '2';
    const saved = new Map<string, Response>();
    emptyStore = () => {
      saved.clear();
    };
    const store = {
      match: (url: string) => Promise.resolve(saved.get(url)?.clone()),
      put: (url: string, response: Response) => Promise.resolve(void saved.set(url, response)),
    };
    Object.defineProperty(globalThis, 'caches', {
      value: {
        open: () => Promise.resolve(store),
        delete: (name: string) => {
          assert.equal(name, 'paidup-encryption-files');
          emptyStore();
          return Promise.resolve(true);
        },
      },
      configurable: true,
    });
    const { setTimeout: realSetTimeout, clearTimeout: realClearTimeout } = globalThis;
    let lastWait = 0;
    const { mock } = t as unknown as { mock: typeof import('node:test').mock };
    mock.method(globalThis, 'setTimeout', (run: () => void, wait = 0) => {
      if (!slowClock || wait < 30_000) return realSetTimeout(run, Math.min(wait, 500) / 100);
      slowClock.waits.set((lastWait += 1), { at: slowClock.now + wait, run });
      return lastWait;
    });
    mock.method(globalThis, 'clearTimeout', (timer: NodeJS.Timeout | number) => {
      if (typeof timer === 'number') slowClock?.waits.delete(timer);
      else realClearTimeout(timer);
    });
    mock.method(globalThis, 'fetch', async (url: string, options: RequestInit = {}) => {
      const range = new Headers(options.headers).get('range');
      asked.push(`${options.method ?? 'GET'} ${url} ${range ?? 'whole'}`);
      if (url.endsWith('keyurl')) {
        if (listFails > 0) {
          listFails -= 1;
          throw new TypeError('no internet');
        }
        return Response.json(LIST);
      }
      if (url === OUR_COPY.path) return ours();
      const file = url.endsWith('key') ? KEY : crs;
      if (options.method === 'HEAD' && sizeHidden > 0) {
        sizeHidden -= 1;
        return new Response(null);
      }
      if (options.method === 'HEAD') return new Response(null, { headers: { 'content-length': String(file.length) } });
      downNow += 1;
      mostAtOnce = Math.max(mostAtOnce, downNow);
      await new Promise((resolve) => setImmediate(resolve));
      downNow -= 1;
      const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range ?? '') ?? assert.fail(`no range for ${url}`);
      if (file === crs && from !== '0') await held;
      const bytes = file.slice(Number(from), Number(to) + 1);
      const breaks = file === crs && losses > 0 && !(held && from !== '0');
      if (breaks) losses -= 1;
      const part = breaks ? bytes.slice(0, silent ? 0 : bytes.length / 2) : bytes;
      return new Response(
        send(part, breaks && !quietly, () => passTime(options.signal)),
        { status: 206 },
      );
    });
  });
  /** Moves the slow clock 2 seconds for every bit that arrives, and says if the page gave up on this piece. */
  function passTime(signal?: AbortSignal | null) {
    if (!slowClock) return false;
    slowClock.now += 2_000;
    for (const [id, { at, run }] of slowClock.waits) {
      if (at > slowClock.now) continue;
      slowClock.waits.delete(id);
      run();
    }
    return signal?.aborted === true;
  }
  const get = () => getEncryptionFiles('https://zama', 97, (percent) => progress.push(percent));

  void it('downloads in pieces, a few at the same time, and nothing the second time', async () => {
    const files = await get();
    assert.deepEqual(files.crsBytes.bytes, FILE);
    assert.deepEqual(files.publicKeyBytes.bytes, KEY);
    assert.equal(asked.filter((line) => line.startsWith('GET https://files/crs')).length, 5);
    assert.ok(mostAtOnce >= 5, `only ${String(mostAtOnce)} at the same time`);
    assert.equal(progress.at(-1), 100);
    assert.deepEqual(
      progress,
      progress.toSorted((a, b) => a - b),
    );

    asked.length = 0;
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
    assert.deepEqual(asked, ['GET https://zama/v2/keyurl whole']);
  });

  void it('carries on from the last byte when the connection is lost', async () => {
    losses = 3;
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
    assert.ok(asked.includes('GET https://files/crs bytes=100000-199999'), asked.join('\n'));
    assert.equal(progress.at(-1), 100);
  });

  void it('asks for the list again when the internet drops', async () => {
    listFails = 2;
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
    assert.equal(asked.filter((line) => line.includes('keyurl')).length, 3);
  });

  void it('uses our own copy when it is right, and Zama’s file when anything is wrong with it', async (t) => {
    const real = { ...OUR_COPY };
    t.after(() => Object.assign(OUR_COPY, real));
    LIST.response.crs[2048].dataId = OUR_COPY.id;
    const sha256 = createHash('sha256').update(FILE).digest('hex');
    Object.assign(OUR_COPY, { size: FILE.length, sha256 });
    const fromZama = () => asked.filter((line) => line.startsWith('GET https://files/crs')).length;

    const damaged = FILE.slice();
    damaged[500_000] ^= 1;
    const wrong: Record<string, () => Response> = {
      missing: () => new Response('', { status: 404 }),
      damaged: () => new Response(damaged),
      short: () => new Response(FILE.slice(1)),
      long: () => new Response(Uint8Array.from([...FILE, 1])),
      'the home page': () => new Response('<!doctype html>'),
      'a lost connection': () => new Response(send(FILE.slice(0, 90_000), true)),
      offline: () => {
        throw new TypeError('no internet');
      },
    };
    for (const [name, answer] of Object.entries(wrong)) {
      asked.length = 0;
      ours = answer;
      emptyStore();
      assert.deepEqual((await get()).crsBytes.bytes, FILE, name);
      assert.equal(fromZama(), 5, name);
    }

    asked.length = 0;
    ours = () => new Response(send(FILE, false));
    emptyStore();
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
    assert.equal(fromZama(), 0);
    assert.equal(progress.at(-1), 100);

    // Once Zama uses a newer file, our copy is the old one, however undamaged it is.
    asked.length = 0;
    LIST.response.crs[2048].dataId = 'a newer file';
    emptyStore();
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
    assert.equal(fromZama(), 5);
  });

  const pieces = () => asked.filter((line) => line.startsWith('GET https://files/crs'));

  void it('never takes half a piece for a whole one', async () => {
    losses = 3;
    quietly = true;
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
  });

  void it('asks again when the server does not say how big the file is', async () => {
    sizeHidden = 3;
    const files = await get();
    assert.deepEqual(files.crsBytes.bytes, FILE);
    assert.deepEqual(files.publicKeyBytes.bytes, KEY);
  });

  void it('keeps going on a connection that drops often, as long as something arrives', async () => {
    losses = 40;
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
    assert.equal(pieces().length, 45);
  });

  void it('lets a slow download take minutes, as long as something arrives', async () => {
    const clock = { now: 0, waits: new Map<number, { at: number; run: () => void }>() };
    slowClock = clock;
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
    assert.ok(clock.now > 60_000, `only ${String(clock.now)} milliseconds`);
    assert.equal(pieces().length, 5);
  });

  void it('starts no new pieces after one of them failed for good', async () => {
    crs = new Uint8Array(4_000_000);
    losses = Infinity;
    silent = true;
    let release = () => assert.fail('not held');
    held = new Promise((resolve) => {
      release = resolve as typeof release;
    });
    await assert.rejects(get(), /connection lost/);
    release();
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    // The first piece was tried 5 times, and the 5 pieces next to it had already started.
    assert.equal(pieces().length, 10, pieces().join('\n'));
  });

  void it('downloads a file again after the kit refused it, but not after another problem', async () => {
    const good = crs;
    crs = FILE.toReversed();
    assert.deepEqual((await get()).crsBytes.bytes, crs);
    crs = good;

    await forgetRefusedFiles(new TypeError('no internet'));
    assert.deepEqual((await get()).crsBytes.bytes, FILE.toReversed());

    const refused = Object.assign(new Error('CRS digest mismatch'), { name: 'FheEncryptionKeyVerificationError' });
    await forgetRefusedFiles(refused);
    assert.deepEqual((await get()).crsBytes.bytes, FILE);
  });

  void it('stops trying when nothing arrives at all', async () => {
    losses = Infinity;
    silent = true;
    await assert.rejects(get(), /connection lost/);
  });
});
