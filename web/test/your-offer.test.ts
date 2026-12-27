import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { OfferStatus, standing, whyNotAccept } from '../src/your-offer.ts';

const DAY = 24 * 60 * 60;
const PAYDAY = 30 * DAY;
/** The very last moment at which the pay can still become fully funded. */
const period = { closed: false, started: false, now: PAYDAY - 3 * DAY, payday: PAYDAY };
const nothingYet = { earned: 0, collected: 0, collectBy: 0 };
const offered = { ...nothingYet, offerStatus: OfferStatus.Offered };
const accepted = { ...nothingYet, offerStatus: OfferStatus.Accepted };

void describe('where a worker stands', () => {
  void it('lets the worker answer only an open offer while the work can still start', () => {
    assert.equal(standing(period, offered).canAnswer, true);
    assert.equal(standing({ ...period, now: period.now + 1 }, offered).canAnswer, false);
    assert.equal(standing(period, accepted).canAnswer, false);
    assert.equal(standing(period, { ...offered, offerStatus: OfferStatus.Declined }).canAnswer, false);
  });

  void it('tells the worker to wait until the pay is fully funded', () => {
    assert.match(standing(period, accepted).meaning, /Do not start work yet/);
    assert.match(standing({ ...period, started: true }, accepted).meaning, /can start your tasks.*collect its pay/);
    assert.match(standing({ ...period, now: period.now + 1 }, accepted).meaning, /not fully funded in time/);
  });

  void it('sends the worker to their pay as soon as there is some', () => {
    const working = { ...period, started: true };
    const some = { ...accepted, earned: 4500 };
    assert.match(standing(working, some).title, /pay is ready/);
    // The first part is collected, and another task is still open.
    assert.match(standing(working, { ...some, collected: 4500 }).title, /pay is locked/);
    assert.match(standing(working, { ...some, collected: 4500, collectBy: 3000 }).title, /work is done/);
  });

  void it('does not promise more pay after payday than there is', () => {
    const payday = { ...period, started: true, now: PAYDAY };
    const earned = { ...accepted, earned: 4500, collectBy: PAYDAY + DAY };
    assert.match(standing(payday, accepted).meaning, /not settled yet/);
    assert.match(standing(payday, earned).title, /pay is ready/);
    assert.match(standing(payday, { ...earned, collected: 4500 }).meaning, /nothing more to collect/);
  });

  void it('reads the numbers of the contract the right way around', () => {
    // The contract counts: none, offered, accepted, declined.
    const titles = [1, 2, 3].map((offerStatus) => standing(period, { ...accepted, offerStatus }).title);
    assert.deepEqual(titles, ['You have an offer', 'You accepted', 'You declined']);
  });

  void it('says when everything is over', () => {
    const over = { closed: true, started: true, now: PAYDAY + DAY, payday: PAYDAY };
    assert.match(standing(over, accepted).title, /is over/);
  });
});

void describe('accepting', () => {
  void it('needs the worker to see both the pay and the tasks', () => {
    assert.match(whyNotAccept(false, true) ?? '', /Open your pay/);
    assert.match(whyNotAccept(true, false) ?? '', /tasks/);
    assert.equal(whyNotAccept(true, true), undefined);
  });
});
