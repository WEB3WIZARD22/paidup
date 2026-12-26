import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { zeroHash } from 'viem';

import {
  type PayPeriod,
  type Task,
  type Worker,
  canResend,
  duration,
  progress,
  sentBackNote,
  steps,
  tasksToReview,
  verdict,
  whyNotPaid,
  workerStatus,
} from '../src/pay-period.ts';

const PAYDAY = Date.UTC(2027, 0, 29, 12) / 1000;
const DAY = 24 * 60 * 60;

const task = (share: number, status: number): Task => ({
  share,
  status,
  resent: 0,
  deadline: 0,
  proof: '0x',
  reason: '0x',
});
const worker: Worker = {
  address: '0x4f2e00000000000000000000000000000000a91c',
  offerStatus: 2,
  agreement: '0x',
  payBox: '0x',
  tasks: [task(40, 3), task(40, 3), task(20, 4)],
  earned: 8000,
  collected: 0,
  collectBy: PAYDAY + 28 * DAY,
};
const funded: PayPeriod = {
  address: '0x71c000000000000000000000000000000000b2e8',
  employer: '0x0000000000000000000000000000000000000001',
  payday: PAYDAY,
  collectionTime: 28 * DAY,
  started: true,
  closed: false,
  acceptedCount: 1,
  badge: 2,
  checkedAt: PAYDAY - 28 * DAY,
  lockedBox: '0x',
  workers: [worker],
  now: PAYDAY - DAY,
};
const waiting: PayPeriod = { ...funded, started: false, badge: 0, checkedAt: 0, now: PAYDAY - 3 * DAY };
const labels = (period: PayPeriod) => steps(period).map(({ label, done }) => `${done ? 'x' : '-'} ${label}`);

void it('tells a worker how often they can still send new proof', () => {
  const note = (resent: number) => sentBackNote({ resent, deadline: PAYDAY });
  assert.match(note(0), /before 29 Jan 2027, 12:00 UTC.*2 more times/);
  assert.match(note(1), /1 more time\./);
  assert.match(note(2), /already sent new proof 2 times.*Disagree/);
  assert.deepEqual(
    [0, 1, 2].map((resent) => canResend({ resent })),
    [true, true, false],
  );
});

void describe('the badge', () => {
  void it('says Fully funded, with the moment of the check', () => {
    const { look, title, checked } = verdict(funded);
    assert.deepEqual([look, title, checked], ['funded', 'Fully funded', 'Checked on 1 Jan 2027, 12:00 UTC']);
  });

  void it('does not say the money is still locked after the pay period closed', () => {
    const { title, meaning } = verdict({ ...funded, closed: true, now: PAYDAY + DAY });
    assert.equal(title, 'Fully funded');
    assert.match(meaning, /is over/);
    assert.doesNotMatch(meaning, /already locked/);
  });

  void it('says Not enough money, and that it is too late once payday has passed', () => {
    const short = { ...waiting, badge: 1, checkedAt: PAYDAY - DAY };
    assert.equal(verdict(short).title, 'Not enough money');
    assert.match(verdict(short).meaning, /should wait/);
    assert.match(verdict({ ...short, now: PAYDAY - 3 * DAY + 1 }).meaning, /less than 3 days away.*no longer start/);
    assert.match(verdict({ ...short, now: PAYDAY }).meaning, /has passed.*no longer start/);
  });

  void it('explains why there is no answer yet', () => {
    assert.equal(verdict(waiting).title, 'Not checked yet');
    assert.match(verdict({ ...waiting, workers: [], acceptedCount: 0 }).meaning, /not added any workers/);
    assert.match(verdict({ ...waiting, acceptedCount: 0 }).meaning, /once every worker has accepted/);
    assert.match(verdict(waiting).meaning, /nobody has checked/);
    assert.match(verdict({ ...waiting, checkedAt: 1 }).meaning, /not published yet/);
    assert.match(verdict({ ...waiting, now: PAYDAY - 3 * DAY + 1 }).meaning, /less than 3 days away.*no longer start/);
    assert.match(verdict({ ...waiting, now: PAYDAY }).meaning, /has passed.*no longer start/);
  });
});

void describe('the workers', () => {
  void it('adds up tasks that stand at the same point', () => {
    assert.deepEqual(
      progress(worker.tasks).map(({ share, words }) => [share, words]),
      [
        [80, 'approved'],
        [20, 'not approved'],
      ],
    );
  });

  void it('counts the tasks that wait for the employer', () => {
    const busy = { ...worker, tasks: [task(40, 1), task(40, 2), task(20, 1)] };
    assert.equal(tasksToReview({ workers: [busy, worker] }), 2);
    assert.equal(tasksToReview(funded), 0);
  });

  void it('describes work only after the pay is funded', () => {
    assert.equal(workerStatus(worker, true), '80% approved, 20% not approved');
    assert.equal(workerStatus(worker, false), 'Accepted. Work has not started');
    assert.equal(workerStatus({ ...worker, offerStatus: 1 }, false), 'Has not accepted yet');
    assert.equal(workerStatus({ ...worker, offerStatus: 3 }, false), 'Declined the offer');
  });
});

void describe('the steps', () => {
  void it('stops at payday while the pay is not funded', () => {
    assert.deepEqual(labels(waiting), ['x Every worker accepted', '- The pay is fully funded', '- Payday']);
  });

  void it('shows how long workers can collect, and when tasks are not settled', () => {
    assert.equal(steps(funded)[3].when, 'Until 26 Feb 2027, 12:00 UTC');
    assert.equal(steps({ ...funded, workers: [{ ...worker, collectBy: 0 }] })[3].when, 'Some tasks are not settled');
  });

  void it('is all done once everyone collected and the period closed', () => {
    const end = { ...funded, closed: true, now: PAYDAY + DAY, workers: [{ ...worker, collected: 8000 }] };
    assert.ok(steps(end).every(({ done }) => done));
    assert.equal(steps(end).length, 5);
  });

  void it('can be all done before payday', () => {
    const paid = { ...funded, now: PAYDAY - 20 * DAY, workers: [{ ...worker, collected: 8000 }] };
    assert.deepEqual(labels(paid).slice(2), [
      '- Payday',
      'x Workers collected what they earned',
      '- The pay period closes',
    ]);
    assert.ok(steps({ ...paid, closed: true }).every(({ done }) => done));
  });

  void it('does not claim that everyone collected when someone did not', () => {
    const end = { ...funded, closed: true, now: PAYDAY + 60 * DAY };
    assert.ok(!labels(end).some((label) => label.includes('collected what')));
  });
});

void it('writes the time to collect in words', () => {
  assert.deepEqual(
    [7, 28, 30, 365].map((days) => duration(days * DAY)),
    ['1 week', '4 weeks', '30 days', '365 days'],
  );
});

void it('says why a task is not paid', () => {
  assert.match(whyNotPaid({ proof: zeroHash }), /No proof was sent/);
  assert.match(whyNotPaid({ proof: '0x01' }), /time ran out/);
});
