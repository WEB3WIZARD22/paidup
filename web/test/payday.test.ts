import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Worker } from '../src/pay-period.ts';
import { collectFirst, collectNews, due, notCollected, whyNotClose, yourPayday } from '../src/payday.ts';

const DAY = 24 * 60 * 60;
const payday = Date.UTC(2027, 0, 29, 12) / 1000;
const collectBy = payday + 7 * DAY;
const period = { closed: false, started: true, now: payday, payday };
const known = { earned: 7250, collected: 0, collectBy };
const worker = (part: Partial<Worker>): Worker => ({
  address: '0x1',
  offerStatus: 2,
  agreement: '0x',
  payBox: '0x',
  tasks: [],
  ...known,
  ...part,
});

void describe('collecting', () => {
  void it('starts exactly on payday', () => {
    const before = yourPayday({ ...period, now: payday - 1 }, known);
    assert.equal(before.canCollect, false);
    assert.match(before.text, /72\.5%.*from 29 Jan 2027/);
    const after = yourPayday(period, known);
    assert.equal(after.canCollect, true);
    assert.match(after.text, /72\.5% of your pay\. Collect it before 5 Feb 2027/);
  });

  void it('lets a worker come back for a task that is settled later', () => {
    assert.match(yourPayday(period, { ...known, collectBy: 0 }).text, /come back for that part/);
    const waiting = yourPayday(period, { earned: 4500, collected: 4500, collectBy: 0 });
    assert.equal(waiting.canCollect, false);
    assert.match(waiting.text, /collected 45%.*not settled/);
    const again = yourPayday(period, { ...known, collected: 4500 });
    assert.equal(again.canCollect, true);
    assert.match(again.text, /Another 27\.5%.*already collected 45%/);
  });

  void it('still pays a late worker, until the employer closes', () => {
    const late = yourPayday({ ...period, now: collectBy + 1 }, known);
    assert.equal(late.canCollect, true);
    assert.match(late.text, /collect now/);
    const closed = yourPayday({ ...period, closed: true }, known);
    assert.equal(closed.canCollect, false);
    assert.match(closed.text, /went back to the employer/);
  });

  void it('says when a worker has everything, or earned nothing', () => {
    for (const closed of [false, true]) {
      assert.equal(yourPayday({ ...period, closed }, { ...known, collected: 7250 }).title, 'You have been paid');
      const none = yourPayday({ ...period, closed }, { earned: 0, collected: 0, collectBy });
      assert.deepEqual([none.title, none.canCollect], ['Nothing to collect', false]);
    }
  });

  void it('comes first on a phone from payday on, also after collecting', () => {
    assert.equal(collectFirst({ ...period, now: payday - 1 }, worker({})), false);
    assert.equal(collectFirst(period, worker({})), true);
    assert.equal(collectFirst(period, worker({ collected: 7250 })), true);
    assert.equal(collectFirst(period, worker({ earned: 0 })), false);
    assert.equal(collectFirst({ ...period, started: false }, worker({})), false);
  });

  void it('rounds down like the contract, also over two visits', () => {
    assert.equal(due(200_000_000n, { earned: 7250, collected: 0 }), 145_000_000n);
    assert.equal(due(101n, { earned: 5050, collected: 0 }), 51n);
    assert.equal(due(101n, { earned: 5050, collected: 0 }) + due(101n, { earned: 10_000, collected: 5050 }), 101n);
  });
});

void describe('closing', () => {
  const paid = worker({ collected: 7250 });

  void it('waits for every task, and for every worker to collect or run out of time', () => {
    assert.match(whyNotClose({ now: payday, workers: [paid, worker({ collectBy: 0 })] }) ?? '', /task is settled/);
    assert.match(whyNotClose({ now: collectBy, workers: [paid, worker({})] }) ?? '', /after 5 Feb 2027/);
    assert.equal(whyNotClose({ now: collectBy + 1, workers: [paid, worker({})] }), undefined);
    assert.equal(whyNotClose({ now: payday, workers: [paid, worker({ earned: 0 })] }), undefined);
  });

  void it('waits for the last worker, not the first', () => {
    const later = worker({ collectBy: collectBy + 3 * DAY });
    for (const workers of [
      [worker({}), later],
      [later, worker({})],
    ]) {
      assert.match(whyNotClose({ now: payday, workers }) ?? '', /after 8 Feb 2027/);
      assert.match(whyNotClose({ now: collectBy + 1, workers }) ?? '', /after 8 Feb 2027/);
    }
  });

  void it('knows who would lose pay', () => {
    assert.equal(notCollected({ workers: [paid, worker({})] }).length, 1);
    const part = worker({ collected: 4500 });
    assert.equal(notCollected({ workers: [paid, part] }).length, 1);
    assert.match(collectNews(period, part), /not collected/);
    assert.match(collectNews(period, worker({})), /not collected/);
    assert.match(collectNews(period, paid), /^Collected/);
    assert.equal(collectNews({ ...period, now: payday - 1 }, worker({})), '');
  });
});
