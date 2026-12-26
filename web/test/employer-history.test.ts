import assert from 'node:assert/strict';
import { it } from 'node:test';

import { zeroHash } from 'viem';

import { betterOf, historyOf, missingPart } from '../src/employer-history.ts';
import { type Task, TaskStatus, type Worker } from '../src/pay-period.ts';

const words = `0x${'1'.repeat(64)}` as const;
const task = (status: number, known: Partial<Task> = {}): Task => ({
  share: 25,
  status,
  resent: 0,
  deadline: 0,
  proof: words,
  reason: zeroHash,
  ...known,
});
const worker = (tasks: Task[]): Worker => ({
  address: '0x1',
  offerStatus: 2,
  agreement: '0x',
  payBox: '0x',
  tasks,
  earned: 0,
  collected: 0,
  collectBy: 0,
});

void it('adds up how an employer treated every task', () => {
  const first = worker([task(TaskStatus.Approved), task(TaskStatus.Approved), task(TaskStatus.Rejected)]);
  const second = worker([
    // The worker never sent proof, so this says nothing about the employer.
    task(TaskStatus.Rejected, { proof: zeroHash }),
    task(TaskStatus.Split),
    task(TaskStatus.Submitted),
  ]);
  const periods = [
    { started: true, workers: [first, second] },
    { started: true, workers: [worker([task(TaskStatus.Split), task(TaskStatus.Objected)])] },
    { started: false, workers: [worker([task(TaskStatus.Open)])] },
  ];
  assert.deepEqual(historyOf(periods), { funded: 2, approved: 2, refused: 1, disputed: 2 });
  assert.deepEqual(historyOf([]), { funded: 0, approved: 0, refused: 0, disputed: 0 });
});

void it('keeps the numbers on the page until an answer that is at least as complete', () => {
  const known = (disputed: number, unread: number) => ({
    history: { funded: 1, approved: 0, refused: 0, disputed },
    unread,
  });
  assert.deepEqual(betterOf(known(1, 0), known(0, 5)), known(1, 0));
  assert.deepEqual(betterOf(known(1, 2), known(0, 5)), known(1, 2));
  assert.deepEqual(betterOf(known(1, 0), known(2, 0)), known(2, 0));
  assert.deepEqual(betterOf(known(1, 5), known(2, 1)), known(2, 1));
});

void it('warns when a part of the history is missing', () => {
  assert.equal(missingPart(0), undefined);
  assert.match(missingPart(1) ?? '', /not read 1 pay period of this employer, so there can be more disputes/);
  assert.match(missingPart(204) ?? '', /not read 204 pay periods of this employer/);
});
