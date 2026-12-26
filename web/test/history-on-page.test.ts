import assert from 'node:assert/strict';
import { it, mock } from 'node:test';

import { createElement } from 'react';
import { type Hex, zeroHash } from 'viem';

import type * as History from '../src/EmployerHistory.tsx';
import type { PastPeriod, Reading } from '../src/employer-history.ts';
import { type PayPeriod, TaskStatus } from '../src/pay-period.ts';
import { load, openPage } from './page.ts';

const { EmployerHistory } = (await load('EmployerHistory.tsx')) as typeof History;

const words = `0x${'1'.repeat(64)}` as const;
const pastPeriod = (status: number, reply: Hex = zeroHash): PastPeriod => ({
  started: true,
  workers: [{ tasks: [{ status, proof: words, reply }] }],
});
const approved = pastPeriod(TaskStatus.Approved);
const disputed = pastPeriod(TaskStatus.Disputed, words);
const reading = (periods: Record<string, PastPeriod>, unread: string[] = []): Reading => ({
  periods: new Map(Object.entries(periods)),
  unread,
});

// The page also tells the console when nobody answered.
mock.method(console, 'warn', () => undefined);

/** Shows the page, and gives it these answers after each other. `undefined` means that nobody answered. */
async function after(...answers: (Reading | undefined)[]) {
  const { main, show } = openPage();
  let next = 0;
  const read = () => {
    const answer = answers[next];
    next += 1;
    return answer ? Promise.resolve(answer) : Promise.reject(new Error('offline'));
  };
  for (const [index] of answers.entries()) {
    // The page reads the history again when another task on it is settled.
    const tasks = Array.from({ length: index }, () => ({ status: TaskStatus.Approved, proof: words, reply: zeroHash }));
    const period = { employer: '0x1', started: true, workers: [{ tasks }] } as unknown as PayPeriod;
    await show(createElement(EmployerHistory, { period, read }));
  }
  assert.equal(next, answers.length);
  return main.textContent;
}

void it('shows the numbers, and no warning when nothing is missing', async () => {
  const text = await after(reading({ a: approved, b: disputed }));
  assert.match(text, /Fully funded pay periods2Tasks approved1.*in a dispute1/);
  assert.doesNotMatch(text, /could not/);
});

void it('shows a warning under the numbers when a part is missing', async () => {
  assert.match(await after(reading({ a: disputed }, ['b', 'c'])), /in a dispute1.*could not read 2 pay periods/);
});

void it('never says that there is no history when it could not read everything', async () => {
  const text = await after(reading({}, ['a']));
  assert.match(text, /could not read 1 pay period/);
  assert.doesNotMatch(text, /No history yet/);
  const offline = await after(undefined);
  assert.match(offline, /could not read how/);
  assert.doesNotMatch(offline, /No history yet/);
});

void it('says so when this employer is new', async () => {
  assert.match(await after(reading({})), /No history yet/);
});

void it('keeps every number, and says that they can be old, when a later answer misses something', async () => {
  const first = reading({ a: disputed, b: approved });
  const old = /in a dispute1.*could not check everything again/;
  assert.match(await after(first, undefined), old);
  assert.match(await after(first, reading({ b: approved }, ['a'])), old);
});

void it('still adds a new dispute when it cannot read another pay period again', async () => {
  const text = await after(reading({ a: disputed, b: approved }), reading({ b: disputed }, ['a']));
  assert.match(text, /in a dispute2.*could not check everything again/);
});

void it('keeps a dispute when the two answers miss something else', async () => {
  const text = await after(reading({ a: disputed }, ['b']), reading({ b: approved }, ['a']));
  assert.match(text, /Tasks approved1.*in a dispute1.*could not check everything again/);
});

void it('takes the warning away when everything can be read again', async () => {
  const text = await after(reading({ a: approved }), undefined, reading({ a: disputed }));
  assert.match(text, /Tasks approved0.*in a dispute1/);
  assert.doesNotMatch(text, /could not/);
});
