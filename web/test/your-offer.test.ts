import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { OfferStatus, standing, whyNotAccept } from '../src/your-offer.ts';

const period = { closed: false, started: false, now: 1000, payday: 2000 };
const nothingYet = { earned: 0, collected: 0, collectBy: 0 };
const offered = { ...nothingYet, offerStatus: OfferStatus.Offered };
const accepted = { ...nothingYet, offerStatus: OfferStatus.Accepted };

void describe('where a worker stands', () => {
  void it('lets the worker answer only an open offer before payday', () => {
    assert.equal(standing(period, offered).canAnswer, true);
    assert.equal(standing({ ...period, now: 2000 }, offered).canAnswer, false);
    assert.equal(standing(period, accepted).canAnswer, false);
    assert.equal(standing(period, { ...offered, offerStatus: OfferStatus.Declined }).canAnswer, false);
  });

  void it('tells the worker to wait until the pay is fully funded', () => {
    assert.match(standing(period, accepted).meaning, /Do not start work yet/);
    assert.match(standing({ ...period, started: true }, accepted).meaning, /can start your tasks/);
    assert.match(standing({ ...period, now: 2000 }, accepted).meaning, /Do not start work/);
  });

  void it('sends the worker to their pay from payday on', () => {
    const payday = { ...period, started: true, now: 2000 };
    const earned = { ...accepted, earned: 4500, collectBy: 3000 };
    assert.match(standing(payday, accepted).title, /Payday/);
    assert.match(standing(payday, earned).title, /Payday/);
    assert.match(standing(payday, { ...earned, collected: 4500 }).meaning, /nothing more to collect/);
  });

  void it('reads the numbers of the contract the right way around', () => {
    // The contract counts: none, offered, accepted, declined.
    const titles = [1, 2, 3].map((offerStatus) => standing(period, { ...accepted, offerStatus }).title);
    assert.deepEqual(titles, ['You have an offer', 'You accepted', 'You declined']);
  });

  void it('says when everything is over', () => {
    const over = { closed: true, started: true, now: 3000, payday: 2000 };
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
