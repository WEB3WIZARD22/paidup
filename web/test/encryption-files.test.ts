import assert from 'node:assert/strict';
import { it } from 'node:test';

import { getEncryptionFiles } from '../src/encryption-files.ts';

const FILE = Uint8Array.from({ length: 1000 }, (_, index) => index % 251);
const LIST = {
  response: {
    fheKeyInfo: [{ fhePublicKey: { dataId: '1', urls: ['https://files/key'] } }],
    crs: { 2048: { dataId: '2', urls: ['https://files/crs'] } },
  },
};

/** Sends part of the file, and then loses the connection if `breaks` is true. */
function send(from: number, to: number, breaks: boolean) {
  const body = new ReadableStream({
    pull(controller) {
      if (from < to) controller.enqueue(FILE.slice(from, (from = Math.min(from + 100, to))));
      else if (breaks) controller.error(new TypeError('connection lost'));
      else controller.close();
    },
  });
  return body;
}

void it('carries on after a lost connection, and downloads nothing the second time', async (t) => {
  const saved = new Map<string, Response>();
  const store = {
    match: (url: string) => Promise.resolve(saved.get(url)?.clone()),
    put: (url: string, response: Response) => Promise.resolve(void saved.set(url, response)),
  };
  Object.defineProperty(globalThis, 'caches', { value: { open: () => Promise.resolve(store) }, configurable: true });

  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', (url: string, options?: RequestInit) => {
    const range = new Headers(options?.headers).get('range');
    asked.push(`${url} ${range ?? 'whole'}`);
    if (url.endsWith('keyurl')) return Promise.resolve(Response.json(LIST));
    if (url.endsWith('key'))
      return Promise.resolve(new Response(FILE.slice(0, 10), { headers: { 'content-length': '10' } }));
    if (!range) return Promise.resolve(new Response(send(0, 400, true), { headers: { 'content-length': '1000' } }));
    const from = Number(/^bytes=(\d+)-$/.exec(range)?.[1]);
    const headers = { 'content-length': String(1000 - from) };
    return Promise.resolve(new Response(send(from, 1000, false), { status: 206, headers }));
  });

  const progress: number[] = [];
  const get = () => getEncryptionFiles('https://zama', 97, (percent) => progress.push(percent));
  const files = await get();
  assert.deepEqual(files.crsBytes.bytes, FILE);
  assert.equal(files.publicKeyBytes.bytes.length, 10);
  assert.ok(asked.includes('https://files/crs bytes=400-'));
  assert.equal(progress.at(-1), 100);
  assert.deepEqual(
    progress,
    progress.toSorted((a, b) => a - b),
  );

  asked.length = 0;
  assert.deepEqual((await get()).crsBytes.bytes, FILE);
  assert.deepEqual(asked, ['https://zama/v2/keyurl whole']);
});
