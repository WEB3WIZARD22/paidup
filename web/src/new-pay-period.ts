// Checks what an employer typed for a new pay period, before their wallet is asked for anything.
import { type Address, isAddressEqual } from 'viem';

import { walletAddressProblem } from './wallet-address.ts';

const DAY = 24 * 60 * 60;

/** Payday starts at noon UTC, so it is the same date for almost everyone in the world. */
const PAYDAY_HOUR = 12;

export const COLLECTION_CHOICES = [7, 14, 28, 90, 365];

export type Draft = { payday: string; collectionDays: number; neutralPerson: string };
export type Settings = { payday: number; collectionTime: number; neutralPerson: Address };
export type Problems = { payday?: string; neutralPerson?: string };

/** The date in UTC, written the way a date field needs it. */
export const dateField = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/** The moment payday starts, in seconds, or `undefined` while the date is not complete. */
export function paydayMoment(date: string) {
  const midnight = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(midnight) ? undefined : midnight / 1000 + PAYDAY_HOUR * 60 * 60;
}

export function checkDraft(draft: Draft, employer: Address, now: number): { problems: Problems; settings?: Settings } {
  const problems: Problems = {};
  const payday = paydayMoment(draft.payday);
  if (payday === undefined) problems.payday = 'Choose a date.';
  else if (draft.payday <= dateField(now)) problems.payday = 'Choose a day after today.';
  else if (payday > now + 365 * DAY) problems.payday = 'Choose a day within one year.';

  const neutralPerson = draft.neutralPerson.trim();
  const wrongAddress = walletAddressProblem(neutralPerson);
  if (wrongAddress) problems.neutralPerson = wrongAddress;
  else if (isAddressEqual(neutralPerson as Address, employer)) {
    problems.neutralPerson = 'This is your own wallet. Choose someone both sides trust.';
  }

  if (payday === undefined || problems.payday || problems.neutralPerson) return { problems };
  const settings = {
    payday,
    collectionTime: draft.collectionDays * DAY,
    neutralPerson: neutralPerson as Address,
  };
  return { problems, settings };
}
