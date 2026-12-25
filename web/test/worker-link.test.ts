import assert from 'node:assert/strict';
import { it } from 'node:test';
import { zeroHash } from 'viem';

import { type Task, TaskStatus } from '../src/pay-period.ts';
import { fingerprintOf, rememberWords } from '../src/words.ts';
import { writeNote } from '../src/task-notes.ts';
import { readableReasons, textsForWorker } from '../src/worker-link.ts';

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

void it('shows the worker the reason on a new device, without the agreement', () => {
  const payPeriod = '0x09dBa47Ef244524D2769e0F91e820750Ec60474a';
  const address = '0x39245cFD7df245E9a03A6704c0ecdAC8E37f8278';
  const note = (index: number, words: string) =>
    writeNote('reason', { payPeriod, worker: address, task: index }, words);
  const fixed = note(0, 'This was fixed already.');
  const missing = note(1, 'The third AMA is missing.');
  const unknown = note(2, 'Only on another device.');
  const wrongTask = note(0, 'This is about another task.');
  const worker = {
    address,
    tasks: [
      { ...task(TaskStatus.Submitted, ''), reason: fixed.fingerprint },
      { ...task(TaskStatus.Objected, ''), reason: missing.fingerprint, deadline: 5 },
      { ...task(TaskStatus.Objected, ''), reason: unknown.fingerprint },
      { ...task(TaskStatus.Objected, ''), reason: wrongTask.fingerprint },
    ],
  };
  assert.deepEqual(readableReasons(worker, payPeriod), []);
  for (const { text } of [fixed, missing, wrongTask]) rememberWords(text);
  assert.deepEqual(readableReasons(worker, payPeriod), [{ task: 1, words: 'The third AMA is missing.', deadline: 5 }]);
});
