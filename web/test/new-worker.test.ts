import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { findAgreement, saveAgreement, writeAgreement } from '../src/agreement.ts';
import { readDollars, writeDollars } from '../src/dollars.ts';
import { type TaskDraft, type WorkerDraft, checkWorker, sharesNote } from '../src/new-worker.ts';
import { fingerprintOf } from '../src/words.ts';

const EMPLOYER = '0x7fB1e8F7221755d10AbB0404d6F0Eb13af939742';
const NEUTRAL = '0x001eF9d31fC1448cdB97EE8F356bF890E511eA9e';
const ADA = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const TUNDE = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const period = { employer: EMPLOYER, neutralPerson: NEUTRAL, workers: [{ address: TUNDE }] };
const task = (share: string, words = 'AMAs'): TaskDraft => ({
  id: 1,
  task: words,
  doneWhen: 'Done',
  proof: 'Link',
  share,
});
const good: WorkerDraft = { name: ' Ada ', wallet: ` ${ADA} `, pay: '200', tasks: [task('60'), task('40')] };
const problems = (change: Partial<WorkerDraft>) => checkWorker({ ...good, ...change }, period).problems;

void describe('a new worker', () => {
  void it('turns good answers into an offer', () => {
    const { problems, worker } = checkWorker(good, period);
    assert.deepEqual(problems, {});
    assert.equal(worker?.name, 'Ada');
    assert.equal(worker.wallet, ADA);
    assert.equal(worker.pay, 200_000_000n);
    assert.deepEqual(
      worker.tasks.map(({ share }) => share),
      [60, 40],
    );
  });

  void it('reads dollars, and never guesses what an unclear amount means', () => {
    assert.equal(readDollars('99.50'), 99_500_000n);
    assert.equal(readDollars('$1,000'), 1_000_000_000n);
    assert.equal(readDollars('0.000001'), 1n);
    for (const unclear of ['', '1,5', '10,00', '-5', '1e3', '1.0000001', '1 000', 'ten', '1234567890']) {
      assert.equal(readDollars(unclear), undefined, unclear);
    }
    for (const amount of ['0', '7', '99.50', '1,000', '1,234,567.000001', '100,000']) {
      assert.equal(writeDollars(readDollars(amount) ?? -1n), amount);
    }
    assert.match(problems({ pay: '0' }).pay ?? '', /above zero/);
  });

  void it('refuses a wallet that cannot be a worker', () => {
    assert.match(problems({ wallet: '0x12' }).wallet ?? '', /Enter a wallet/);
    // The last capital C is small here. One wrong letter could send the pay to somebody else.
    assert.match(problems({ wallet: ADA.replace('79C8', '79c8') }).wallet ?? '', /typing mistake/);
    assert.equal(problems({ wallet: ADA.toLowerCase() }).wallet, undefined);
    assert.match(problems({ wallet: EMPLOYER }).wallet ?? '', /your own wallet/);
    assert.match(problems({ wallet: NEUTRAL.toLowerCase() }).wallet ?? '', /cannot be a worker/);
    assert.match(problems({ wallet: TUNDE }).wallet ?? '', /already on the team/);
    const full = { ...period, workers: Array.from({ length: 50 }, () => ({ address: TUNDE })) };
    assert.match(checkWorker(good, full).problems.wallet ?? '', /at most 50/);
  });

  void it('refuses tasks that are unfinished or do not add up to 100%', () => {
    assert.match(problems({ tasks: [task('60'), task('40', ' ')] }).tasks ?? '', /every box of task 2/);
    const invisible = '\u200B'.repeat(10);
    for (const box of ['task', 'doneWhen', 'proof']) {
      assert.match(problems({ tasks: [{ ...task('100'), [box]: invisible }] }).tasks ?? '', /every box of task 1/, box);
    }
    for (const box of ['task', 'doneWhen', 'proof']) {
      const hiding = { ...task('100'), [box]: `Done${'\u200B'.repeat(8)}` };
      assert.match(problems({ tasks: [hiding] }).tasks ?? '', /Task 1 has hidden characters/, box);
    }
    for (const share of ['', '0', '1.5', '-1', 'x']) {
      assert.match(problems({ tasks: [task(share), task('100')] }).tasks ?? '', /task 1 a share/, share);
    }
    for (const second of ['30', '39', '41', '50']) {
      assert.match(problems({ tasks: [task('60'), task(second)] }).tasks ?? '', /exactly 100%/, second);
    }
    assert.match(sharesNote([task('60'), task('30')]), /10% is left/);
    assert.match(sharesNote([task('60'), task('50')]), /10% too much/);
    assert.match(sharesNote([task('60'), task('40')]), /add up to 100%/);
  });
});

void describe('the work agreement', () => {
  const agreement = {
    payPeriod: NEUTRAL,
    worker: ADA,
    tasks: [{ task: 'AMAs', doneWhen: '', proof: '', share: 100 }],
  } as const;
  const write = () => writeAgreement({ ...agreement, tasks: [...agreement.tasks] });
  let saved: Map<string, string>;
  beforeEach(() => {
    saved = new Map();
    const localStorage = {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    };
    Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true });
  });

  void it('gives the same words a different fingerprint each time, so nobody can guess them', () => {
    assert.notEqual(write().fingerprint, write().fingerprint);
  });

  void it('finds a saved agreement, but not one that was changed or never saved', () => {
    const { text, fingerprint } = write();
    assert.equal(findAgreement(fingerprint), undefined);
    saveAgreement(fingerprint, { name: 'Ada', text });
    assert.equal(fingerprintOf(text), fingerprint);
    assert.deepEqual(findAgreement(fingerprint), { name: 'Ada', text, tasks: agreement.tasks });
    saveAgreement(fingerprint, { name: 'Ada', text: text.replace('100', '90') });
    assert.equal(findAgreement(fingerprint), undefined);
  });

  void it('says whether it could be saved', () => {
    const { text, fingerprint } = write();
    assert.equal(saveAgreement(fingerprint, { name: 'Ada', text }), true);
    const setItem = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
    Object.defineProperty(globalThis, 'localStorage', { value: { setItem }, configurable: true });
    assert.equal(saveAgreement(fingerprint, { name: 'Ada', text }), false);
  });
});
