import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { OfferStatus, standing, whyNotAccept } from '../src/your-offer.ts';

const period = { closed: false, started: false, now: 1000, payday: 2000 };
const offered = { offerStatus: OfferStatus.Offered };
const accepted = { offerStatus: OfferStatus.Accepted };

void describe('where a worker stands', () => {
  void it('lets the worker answer only an open offer before payday', () => {
    assert.equal(standing(period, offered).canAnswer, true);
    assert.equal(standing({ ...period, now: 2000 }, offered).canAnswer, false);
    assert.equal(standing(period, accepted).canAnswer, false);
    assert.equal(standing(period, { offerStatus: OfferStatus.Declined }).canAnswer, false);
  });

  void it('tells the worker to wait until the pay is fully funded', () => {
    assert.match(standing(period, accepted).meaning, /Do not start work yet/);
    assert.match(standing({ ...period, started: true }, accepted).meaning, /can start your tasks/);
    assert.match(standing({ ...period, now: 2000 }, accepted).meaning, /Do not start work/);
  });

  void it('reads the numbers of the contract the right way around', () => {
    // The contract counts: none, offered, accepted, declined.
    const titles = [1, 2, 3].map((offerStatus) => standing(period, { offerStatus }).title);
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
