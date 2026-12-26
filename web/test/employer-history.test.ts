import assert from 'node:assert/strict';
import { it } from 'node:test';

import { zeroHash } from 'viem';

import { historyOf, missingPart } from '../src/employer-history.ts';
import { NOBODY, type Task, TaskStatus, type Worker, decider } from '../src/pay-period.ts';

const words = `0x${'1'.repeat(64)}` as const;
const task = (status: number, known: Partial<Task> = {}): Task => ({
  share: 25,
  status,
  deadline: 0,
  proof: words,
  reason: zeroHash,
  reply: zeroHash,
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
    task(TaskStatus.Split, { reply: words }),
    // A person decided this one. It still was a dispute.
    task(TaskStatus.Approved, { reply: words }),
    task(TaskStatus.Submitted),
  ]);
  const periods = [
    { started: true, workers: [first, second] },
    { started: true, workers: [worker([task(TaskStatus.Disputed, { reply: words })])] },
    { started: false, workers: [worker([task(TaskStatus.Open)])] },
  ];
  assert.deepEqual(historyOf(periods), { funded: 2, approved: 2, refused: 1, disputed: 3 });
  assert.deepEqual(historyOf([]), { funded: 0, approved: 0, refused: 0, disputed: 0 });
});

void it('warns when a part of the history is missing', () => {
  assert.equal(missingPart({ unread: 0, old: false }), undefined);
  assert.match(
    missingPart({ unread: 1, old: false }) ?? '',
    /not read 1 pay period of this employer, so there can be more disputes/,
  );
  assert.match(missingPart({ unread: 204, old: false }) ?? '', /not read 204 pay periods of this employer/);
});

void it('knows when no person decides disputes', () => {
  assert.equal(decider({ neutralPerson: NOBODY.toLowerCase() }), undefined);
  assert.equal(decider({ neutralPerson: '0x7fB1e8F7221755d10AbB0404d6F0Eb13af939742' })?.length, 42);
});
