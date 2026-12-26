import assert from 'node:assert/strict';
import { it, mock } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { act, createElement } from 'react';
import { zeroHash } from 'viem';

import type * as Collecting from '../src/Collect.tsx';
import type * as Closing from '../src/Funding.tsx';
import type * as WorkerSide from '../src/WorkerPage.tsx';
import type { PayPeriod, Worker } from '../src/pay-period.ts';
import type { Connection } from '../src/use-wallet.ts';
import { load, openPage } from './page.ts';

const { Collect } = (await load('Collect.tsx')) as typeof Collecting;
const { Funding } = (await load('Funding.tsx')) as typeof Closing;
const { YourOffer } = (await load('WorkerPage.tsx')) as typeof WorkerSide;

/** The pages already start the encryption in the background. Nothing in these tests is encrypted. */
class PretendWorker extends EventTarget {
  postMessage = () => undefined;
  terminate = () => undefined;
}
Object.assign(globalThis, { Worker: PretendWorker });

// Nobody answers in these tests, so what is sent stays on its way.
const fetch = mock.method(globalThis, 'fetch', () => new Promise(() => undefined));
// The website gives up after 10 seconds. The tests do not have to wait for that.
const { setTimeout: realSetTimeout } = globalThis;
mock.method(globalThis, 'setTimeout', (run: () => void, time: number) => realSetTimeout(run, time).unref());

const DAY = 24 * 60 * 60;
const payday = Date.UTC(2027, 0, 29, 12) / 1000;
const account = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const worker: Worker = {
  address: account,
  offerStatus: 2,
  agreement: zeroHash,
  payBox: zeroHash,
  tasks: [],
  earned: 4000,
  collected: 0,
  collectBy: payday + 7 * DAY,
};
const period = {
  address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
  employer: '0x7fB1e8F7221755d10AbB0404d6F0Eb13af939742',
  neutralPerson: '0x000000000000000000000000000000000000dEaD',
  payday,
  collectionTime: 7 * DAY,
  started: true,
  closed: false,
  acceptedCount: 1,
  badge: 2,
  checkedAt: payday - DAY,
  lockedBox: zeroHash,
  workers: [worker],
  now: payday,
} as PayPeriod;
const connection = { app: { provider: {} }, account, onTestnet: true } as unknown as Connection;
const refresh = () => undefined;
const buttonIn = (main: HTMLElement, words: RegExp) => {
  const found = [...main.querySelectorAll('button')].find(({ textContent }) => words.test(textContent));
  assert.ok(found, `no button with ${String(words)}`);
  return found;
};

async function collect(known: { pay?: bigint; covered?: boolean; collected?: number }) {
  const { main, show } = openPage();
  const { pay, covered = false, collected = 0 } = known;
  await show(createElement(Collect, { period, worker: { ...worker, collected }, pay, covered, connection, refresh }));
  return main;
}

void it('promises only what is due, not the full pay', async () => {
  assert.ok(buttonIn(await collect({ pay: 200_000_000n }), /^Collect \$80$/));
  assert.ok(buttonIn(await collect({ pay: 200_000_000n, collected: 1500 }), /^Collect \$50$/));
});

void it('hides the amount on the button together with the pay', async () => {
  const main = await collect({ pay: 200_000_000n, covered: true });
  assert.ok(buttonIn(main, /^Collect my pay$/));
  assert.doesNotMatch(main.textContent, /\$/);
});

void it('asks only once when the button is pressed twice', async () => {
  const button = buttonIn(await collect({}), /^Collect my pay$/);
  assert.equal(button.disabled, false);
  const before = fetch.mock.callCount();
  await act(async () => {
    button.click();
    await wait(100);
  });
  assert.equal(button.disabled, true);
  assert.equal(fetch.mock.callCount(), before + 1);
  button.click();
  await wait(100);
  assert.equal(fetch.mock.callCount(), before + 1);
});

async function workerPage(earned = worker.earned) {
  const { main, show } = openPage();
  const known = { texts: [], tasks: undefined, unclear: false, madeFor: undefined, stale: false };
  await show(createElement(YourOffer, { ...known, period, worker: { ...worker, earned }, connection, refresh }));
  return main;
}

void it('also lets a worker without the private link collect', async () => {
  const main = await workerPage();
  assert.match(main.textContent, /does not have the words of your current offer/);
  assert.equal(buttonIn(main, /^Collect my pay$/).disabled, false);
});

void it('puts collecting first on a phone, but only once something is earned', async () => {
  assert.ok((await workerPage()).querySelector('.collect-first aside button'));
  assert.equal((await workerPage(0)).querySelector('.collect-first'), null);
});

async function closing(now: number, ...workers: Partial<Worker>[]) {
  const { main, show } = openPage();
  const team = workers.map((known) => ({ ...worker, ...known }));
  await show(createElement(Funding, { period: { ...period, now, workers: team }, connection, refresh }));
  return main;
}

void it('does not let the employer close while a worker can still collect', async () => {
  const main = await closing(worker.collectBy, {});
  assert.equal(buttonIn(main, /^Close the pay period$/).disabled, true);
  assert.match(main.textContent, /You can close once every worker has collected, or after 5 Feb 2027/);
});

void it('warns the employer that late workers lose their pay', async () => {
  const main = await closing(worker.collectBy + 1, {}, { collected: 1500 }, { collected: 4000 });
  assert.equal(buttonIn(main, /^Close the pay period$/).disabled, false);
  assert.match(main.textContent, /2 workers have not collected everything they earned/);
  assert.doesNotMatch((await closing(payday, { collected: 4000 })).textContent, /not collected/);
});
