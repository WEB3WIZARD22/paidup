import assert from 'node:assert/strict';
import { it, mock } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { act, createElement } from 'react';
import { zeroHash } from 'viem';

import type * as Collecting from '../src/Collect.tsx';
import type * as Closing from '../src/Funding.tsx';
import type * as Review from '../src/ReviewTask.tsx';
import type * as WorkerSide from '../src/WorkerPage.tsx';
import { type PayPeriod, TaskStatus, type Worker } from '../src/pay-period.ts';
import type { Connection } from '../src/use-wallet.ts';
import { load, openPage } from './page.ts';

const { Collect } = (await load('Collect.tsx')) as typeof Collecting;
const { Funding } = (await load('Funding.tsx')) as typeof Closing;
const { ReviewTask } = (await load('ReviewTask.tsx')) as typeof Review;
const { YourOffer } = (await load('WorkerPage.tsx')) as typeof WorkerSide;

/** The pages already start the encryption in the background. Nothing in these tests is encrypted. */
const workers: PretendWorker[] = [];
class PretendWorker extends EventTarget {
  constructor() {
    super();
    workers.push(this);
  }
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
  const withTasks = true;
  await show(
    createElement(Collect, { period, worker: { ...worker, collected }, pay, covered, withTasks, connection, refresh }),
  );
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

const agreed = [1, 2].map((task) => ({ task: `Task ${String(task)}`, doneWhen: '', proof: '', share: 50 }));
const chainTask = (status: number) => ({
  share: 50,
  status,
  deadline: payday + 2 * DAY,
  proof: zeroHash,
  reason: zeroHash,
  resent: 0,
});
const sentBack = { ...worker, collectBy: 0, tasks: [chainTask(TaskStatus.Approved), chainTask(TaskStatus.Objected)] };

async function workerPage(first: Worker, tasks?: typeof agreed) {
  const page = openPage();
  const showAs = (worker: Worker) => {
    const rest = { texts: [], unclear: false, madeFor: undefined, stale: false, tasks };
    return page.show(createElement(YourOffer, { ...rest, worker, period, connection, refresh }));
  };
  await showAs(first);
  return { main: page.main, showAs };
}

void it('also lets a worker without the private link collect', async () => {
  const { main } = await workerPage(worker);
  assert.match(main.textContent, /does not have the words of your current offer/);
  assert.equal(buttonIn(main, /^Collect my pay$/).disabled, false);
});

void it('puts collecting above the tasks once something is earned, and leaves what the worker is typing alone', async () => {
  const { main, showAs } = await workerPage({ ...sentBack, earned: 0 }, agreed);
  const titles = () => [...main.querySelectorAll('h2')].map(({ textContent }) => textContent);
  assert.deepEqual(titles().slice(0, 1), ['Your agreement']);
  const field = main.querySelector('textarea');
  await showAs(sentBack);
  assert.deepEqual(titles().slice(0, 2), ['Collect your pay', 'Your agreement']);
  assert.equal(titles().filter((title) => title === 'Collect your pay').length, 1);
  assert.ok(field);
  assert.equal(main.querySelector('textarea'), field);
});

void it('warns about a task that was sent back, before and after collecting', async () => {
  for (const collected of [0, 4000]) {
    const { main } = await workerPage({ ...sentBack, collected }, agreed);
    assert.match(main.textContent, /Task 2 was sent back\. Answer before 31 Jan 2027, 12:00 UTC, or it is not paid/);
    document.body.append(main);
    let shown = '';
    window.HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      shown = this.id;
    };
    buttonIn(main, /^Go to task 2$/).click();
    assert.equal(shown, 'task-2');
    assert.equal(document.activeElement?.id, 'task-2');
    assert.equal(document.activeElement.querySelector('div > strong')?.textContent, 'Task 2');
    main.remove();
  }
});

void it('also warns without the private link, but then there is no task to go to', async () => {
  const { main } = await workerPage(sentBack);
  assert.match(main.textContent, /Task 2 was sent back/);
  assert.doesNotMatch(main.textContent, /Go to task/);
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

const hasButton = (main: HTMLElement, words: RegExp) =>
  [...main.querySelectorAll('button')].some(({ textContent }) => words.test(textContent));

void it('offers the proof form only while the contract still takes new proof', async () => {
  for (const [resent, allowed] of [
    [1, true],
    [2, false],
  ] as const) {
    const tasks = [chainTask(TaskStatus.Approved), { ...chainTask(TaskStatus.Objected), resent }];
    const { main } = await workerPage({ ...sentBack, tasks }, agreed);
    assert.equal(hasButton(main, /^Send proof$/), allowed, `after ${String(resent)} times`);
    assert.ok(hasButton(main, /^I disagree with the employer$/));
  }
});

void it('tells the employer what the worker can still do after this objection', async () => {
  for (const [resent, words] of [
    [1, /The worker can fix it, or disagree\./],
    [2, /already sent new proof twice, so now they can only disagree\./],
  ] as const) {
    const { main, show } = openPage();
    const tasks = [{ ...chainTask(TaskStatus.Submitted), resent }];
    const task = { period, worker: { ...worker, tasks }, index: 0, doneWhen: undefined, connection, refresh };
    await show(createElement(ReviewTask, task));
    await act(async () => {
      buttonIn(main, /^Send back$/).click();
      await Promise.resolve();
    });
    assert.match(main.textContent, words);
  }
});

void it('offers "Check the pay" until 3 days before payday, and not one second longer', async () => {
  for (const [now, allowed] of [
    [payday - 3 * DAY, true],
    [payday - 3 * DAY + 1, false],
  ] as const) {
    const { main, show } = openPage();
    const notStarted = { ...period, now, started: false, badge: 0 } as PayPeriod;
    await show(createElement(Funding, { period: notStarted, connection, refresh }));
    assert.equal(hasButton(main, /^Check the pay$/), allowed);
    assert.equal(main.textContent.includes('can no longer start'), !allowed);
  }
});

void it('already gets ready to open amounts when a worker or an employer opens the page', async () => {
  for (const openIt of [() => workerPage(sentBack), () => closing(payday, {})]) {
    // This one stops working, so the next page has to start a new one.
    workers.at(-1)?.dispatchEvent(new MessageEvent('message', { data: { broken: true } }));
    const before = workers.length;
    await openIt();
    assert.equal(workers.length, before + 1);
  }
});
