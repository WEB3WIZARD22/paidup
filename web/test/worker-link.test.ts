import assert from 'node:assert/strict';
import { it } from 'node:test';
import { zeroHash } from 'viem';

import { type Task, TaskStatus } from '../src/pay-period.ts';
import { fingerprintOf, rememberWords } from '../src/words.ts';
import { textsForWorker } from '../src/worker-link.ts';

const task = (status: number, reason: string): Task => ({
  share: 50,
  status,
  deadline: 0,
  proof: fingerprintOf('proof'),
  reason: reason === '' ? zeroHash : fingerprintOf(reason),
  reply: zeroHash,
});

void it('puts everything in the private link that this browser knows, also when that is only the reason', () => {
  const worker = {
    agreement: fingerprintOf('the agreement'),
    tasks: [
      task(TaskStatus.Objected, 'The third AMA is missing.'),
      task(TaskStatus.Objected, 'Written on another device.'),
      // This one was fixed, so its old reason does not matter any more.
      task(TaskStatus.Submitted, 'An old reason.'),
      task(TaskStatus.Open, ''),
    ],
  };
  rememberWords('An old reason.');
  assert.deepEqual(textsForWorker(worker), []);

  // The employer answers on a phone. The agreement is only on their laptop.
  rememberWords('The third AMA is missing.');
  assert.deepEqual(textsForWorker(worker), ['The third AMA is missing.']);

  rememberWords('the agreement');
  assert.deepEqual(textsForWorker(worker), ['the agreement', 'The third AMA is missing.']);
});
