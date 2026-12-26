import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { zeroHash } from 'viem';

import { writeDollars } from '../src/dollars.ts';
import { lockProblem, money, whyNotCheck } from '../src/money.ts';
import type { PayPeriod, Worker } from '../src/pay-period.ts';

const worker = (payBox: Worker['payBox']): Worker => ({
  address: '0x1',
  offerStatus: 2,
  agreement: '0x',
  payBox,
  tasks: [{ share: 100, status: 0, resent: 0, deadline: 0, proof: '0x', reason: '0x' }],
  earned: 0,
  collected: 0,
  collectBy: 0,
});
const period: PayPeriod = {
  address: '0x2',
  employer: '0x3',
  payday: 100,
  collectionTime: 100,
  started: false,
  closed: false,
  acceptedCount: 2,
  badge: 0,
  checkedAt: 0,
  lockedBox: '0xc',
  workers: [worker('0xa'), worker('0xb')],
  now: 0,
};
const usd = (dollars: number) => BigInt(dollars) * 1_000_000n;
const opened = new Map([
  ['0xa', usd(200)],
  ['0xb', usd(300)],
  ['0xc', usd(400)],
  ['0xd', usd(50)],
] as const);

void describe('the money', () => {
  void it('adds up the pay, only once every amount is opened', () => {
    assert.deepEqual(money(period, '0xd', opened), { total: usd(500), locked: usd(400), balance: usd(50) });
    assert.equal(money(period, undefined, opened), undefined);
    for (const box of opened.keys()) {
      const without = new Map([...opened].filter(([known]) => known !== box));
      assert.equal(money(period, '0xd', without), undefined, box);
    }
  });

  void it('knows that an empty box is zero', () => {
    const empty = { ...period, workers: [], lockedBox: zeroHash };
    assert.deepEqual(money(empty, zeroHash, new Map()), { total: 0n, locked: 0n, balance: 0n });
  });

  void it('stops an amount that the token would silently turn into zero', () => {
    assert.equal(lockProblem(usd(50), usd(50), writeDollars), undefined);
    assert.match(lockProblem(usd(51), usd(50), writeDollars) ?? '', /only have \$50 /);
    assert.match(lockProblem(undefined, usd(50), writeDollars) ?? '', /above zero/);
    assert.match(lockProblem(0n, usd(50), writeDollars) ?? '', /above zero/);
  });

  void it('says why the pay cannot be checked yet', () => {
    assert.equal(whyNotCheck(period), undefined);
    assert.match(whyNotCheck({ ...period, workers: [] }) ?? '', /Add your workers/);
    assert.match(whyNotCheck({ ...period, acceptedCount: 1 }) ?? '', /every worker has accepted/);
    assert.match(whyNotCheck({ ...period, lockedBox: `0x${'0'.repeat(64)}` }) ?? '', /Lock the money first/);
    assert.match(whyNotCheck({ ...period, badge: 1 }) ?? '', /was checked/);
  });
});
