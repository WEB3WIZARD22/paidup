// Works out what an employer can do with the money of a pay period. Nothing here talks to the blockchain.
import { type Hex, zeroHash } from 'viem';

import type { PayPeriod } from './pay-period.ts';

/** The amounts this browser has opened, by the box they were in. A box never changes what is inside. */
export type Opened = ReadonlyMap<Hex, bigint>;

/** The amount in a box, or `undefined` while it is not opened. An empty box is zero and needs no opening. */
export const inside = (box: Hex | undefined, opened: Opened) => (box === zeroHash ? 0n : box && opened.get(box));

export type Money = { total: bigint; locked: bigint; balance: bigint };

/** Everything the team was offered together, or `undefined` until every offer is opened. */
export function totalPay({ workers }: PayPeriod, opened: Opened) {
  let total = 0n;
  for (const { payBox } of workers) {
    const pay = inside(payBox, opened);
    if (pay === undefined) return undefined;
    total += pay;
  }
  return total;
}

/** All the amounts, or `undefined` until every box is opened. */
export function money(period: PayPeriod, balanceBox: Hex | undefined, opened: Opened): Money | undefined {
  const total = totalPay(period, opened);
  const locked = inside(period.lockedBox, opened);
  const balance = inside(balanceBox, opened);
  if (total === undefined || locked === undefined || balance === undefined) return undefined;
  return { total, locked, balance };
}

/** Why the pay cannot be checked yet, or `undefined` if it can. */
export function whyNotCheck({ acceptedCount, badge, lockedBox, workers }: PayPeriod) {
  if (workers.length === 0) return 'Add your workers first.';
  if (acceptedCount < workers.length) return 'You can check the pay once every worker has accepted.';
  // The answer could only be no, and both steps cost a fee.
  if (/^0x0*$/.test(lockedBox)) return 'Lock the money first.';
  if (badge !== 0) return 'The pay was checked. Lock more money or change the team to check it again.';
  return undefined;
}

/** What is wrong with the amount to lock, or `undefined` if it is fine. */
export function lockProblem(amount: bigint | undefined, balance: bigint, write: (units: bigint) => string) {
  if (!amount) return 'Enter an amount above zero, such as 500 or 99.50.';
  // The token would send nothing at all, without any warning.
  if (amount > balance) return `You only have $${write(balance)} in private test dollars. Get more first.`;
  return undefined;
}
