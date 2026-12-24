import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { writeAgreement } from '../src/agreement.ts';
import { writeNote } from '../src/task-notes.ts';
import { wordsToKeep } from '../src/words-to-keep.ts';
import { fingerprintOf } from '../src/words.ts';

const payPeriod = '0x09dBa47Ef244524D2769e0F91e820750Ec60474a';
const ada = '0x39245cFD7df245E9a03A6704c0ecdAC8E37f8278';
const stranger = '0x8dfaf8c94625234bF605574CC85eDacEaB248bEB';
const nothing = `0x${'0'.repeat(64)}` as const;

const agreement = writeAgreement({
  payPeriod,
  worker: ada,
  tasks: [
    { task: 'Host 5 AMAs', doneWhen: 'Each lasts 30 minutes', proof: 'Recording link', share: 60 },
    { task: 'Write 2 posts', doneWhen: 'Both are online', proof: 'Post link', share: 40 },
  ],
});
const proof = writeNote('proof', { payPeriod, worker: ada, task: 0 }, 'https://example.com/a');
const reason = writeNote('reason', { payPeriod, worker: ada, task: 1 }, 'The second post is missing');
const open = { status: 0, resent: 0, deadline: 0, proof: nothing, reason: nothing };
const worker = {
  address: ada,
  agreement: agreement.fingerprint,
  tasks: [
    { ...open, share: 60, proof: proof.fingerprint },
    { ...open, share: 40, reason: reason.fingerprint },
  ],
};

void describe('words from a link', () => {
  void it('are kept when they are the agreement, proof or reason on the blockchain', () => {
    const texts = [agreement.text, proof.text, reason.text];
    assert.deepEqual(wordsToKeep(texts, payPeriod, [worker]), texts);
  });

  void it('are not kept when the blockchain does not know them', () => {
    const older = writeNote('proof', { payPeriod, worker: ada, task: 0 }, 'https://example.com/a');
    assert.deepEqual(wordsToKeep(['junk', '', older.text, proof.text], payPeriod, [worker]), [proof.text]);
    assert.deepEqual(wordsToKeep([agreement.text, proof.text], payPeriod, []), []);
  });

  void it('are not kept for another worker or another pay period', () => {
    const texts = [agreement.text, proof.text, reason.text];
    assert.deepEqual(wordsToKeep(texts, payPeriod, [{ ...worker, address: stranger }]), []);
    assert.deepEqual(wordsToKeep(texts, stranger, [worker]), []);
  });

  void it('are not kept when only the fingerprint is right', () => {
    const fingerprint = fingerprintOf('junk');
    const tasks = [{ ...open, share: 100, proof: fingerprint, reason: fingerprint }];
    assert.deepEqual(wordsToKeep(['junk'], payPeriod, [{ ...worker, tasks }]), []);
    assert.deepEqual(wordsToKeep(['junk'], payPeriod, [{ ...worker, agreement: fingerprint }]), []);
    // A proof does not count as a reason.
    const mixed = [{ ...open, share: 100, reason: proof.fingerprint }];
    assert.deepEqual(wordsToKeep([proof.text], payPeriod, [{ ...worker, tasks: mixed }]), []);
  });
});
