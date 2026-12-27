import assert from 'node:assert/strict';
import { beforeEach, it } from 'node:test';

import { type ToWorker, gettingReady, hide, open, prepareEncryption, prepareOpening } from '../src/encryption.ts';

const WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const RESULT = { box: '0xaa', proof: '0xbb' } as const;

/** The background workers that the page started. The test plays their part. */
let workers: PretendWorker[];
/** The one that got the newest message. */
let current: PretendWorker;
const remember = (worker: PretendWorker) => {
  current = worker;
};
class PretendWorker extends EventTarget {
  heard: ToWorker[] = [];
  constructor() {
    super();
    workers.push(this);
  }
  postMessage(message: ToWorker) {
    remember(this);
    this.heard.push(message);
  }
  say(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
  /** The number of the newest job. */
  job() {
    const last = this.heard.at(-1);
    return last && 'job' in last ? last.id : assert.fail('no job');
  }
}

beforeEach((t) => {
  workers = [];
  Object.defineProperty(globalThis, 'Worker', { value: PretendWorker, configurable: true });
  (t as unknown as { mock: typeof import('node:test').mock }).mock.method(console, 'warn', () => undefined);
});

void it('starts again with a new worker after the encryption could not start', async () => {
  const seen: number[] = [];
  const press = () => hide(1n, WALLET, WALLET, (percent) => seen.push(percent));

  prepareEncryption();
  const first = press();
  assert.equal(workers.length, 1);
  workers[0].say({ downloaded: 60 });
  workers[0].say({ broken: true });
  workers[0].say({ id: workers[0].job(), problem: 'no internet' });
  await assert.rejects(first, /Check your internet, then try again/);

  const second = press();
  assert.equal(workers.length, 2);
  workers[1].say({ downloaded: 100 });
  workers[1].say({ id: workers[1].job(), result: RESULT });
  assert.deepEqual(await second, RESULT);
  assert.deepEqual(seen, [0, 60, 0, 100]);

  // Once it works, the same worker is used again.
  const third = press();
  assert.equal(workers.length, 2);
  workers[1].say({ id: workers[1].job(), result: RESULT });
  await third;
});

void it('asks to refresh when the background worker did not load, and then starts a new one', async () => {
  // An earlier test left a working worker behind, so this first replaces it.
  prepareOpening();
  const press = () => hide(1n, WALLET, WALLET, () => undefined);
  const first = press();
  const worker = current;
  worker.dispatchEvent(new Event('error'));
  await assert.rejects(first, /Refresh the page/);

  const second = press();
  assert.notEqual(current, worker);
  current.say({ id: current.job(), result: RESULT });
  assert.deepEqual(await second, RESULT);
});

void it('never says 99% for minutes, because that looks stuck', () => {
  assert.match(gettingReady(46), /46%.*wallet opens by itself/);
  assert.match(gettingReady(99), /Almost ready.*slow internet.*few more minutes/);
});

void it('keeps the new worker when the old one has another problem', async () => {
  const press = () => hide(1n, WALLET, WALLET, () => undefined);
  const first = press();
  const old = current;
  old.say({ broken: true });
  old.say({ id: old.job(), problem: 'no internet' });
  await assert.rejects(first);

  const second = press();
  const fresh = current;
  assert.notEqual(fresh, old);
  old.say({ broken: true });
  const third = press();
  assert.equal(current, fresh);
  for (const heard of fresh.heard) if ('job' in heard) fresh.say({ id: heard.id, result: RESULT });
  assert.deepEqual(await Promise.all([second, third]), [RESULT, RESULT]);
});

void it('gives the signature to the worker that asked for it, also when there is a new one', async () => {
  let sign: (signature: '0xcc') => void = () => assert.fail('not asked');
  const wallet = () => new Promise<'0xcc'>((resolve) => (sign = resolve));
  const opening = open([{ box: '0xaa', contract: WALLET }], [WALLET], WALLET, wallet);
  const old = current;
  const id = old.job();
  old.say({ id, sign: {} });
  old.say({ broken: true });
  const hiding = hide(1n, WALLET, WALLET, () => undefined);
  const fresh = current;
  assert.notEqual(fresh, old);

  sign('0xcc');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(old.heard.at(-1), { id, signature: '0xcc' });
  assert.ok(!fresh.heard.some((message) => 'signature' in message));
  old.say({ id, result: [5n] });
  fresh.say({ id: fresh.job(), result: RESULT });
  assert.deepEqual(await opening, [5n]);
  assert.deepEqual(await hiding, RESULT);
});
