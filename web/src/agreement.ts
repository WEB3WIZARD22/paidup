// The work agreement: what a worker must do, and which part of the pay each task is worth.
// Only its fingerprint goes on the blockchain. The words stay in the employer's browser and in the worker's private link.
import { type Address, type Hex, bytesToHex, isAddress, isAddressEqual } from 'viem';

import { fingerprintOf } from './words.ts';

export type AgreedTask = { task: string; doneWhen: string; proof: string; share: number };
export type Agreement = { payPeriod: Address; worker: Address; tasks: AgreedTask[] };
/** The name is only for the employer. It is not part of the agreement. */
export type SavedAgreement = { name: string; text: string };

/** Writes the agreement down once. Both sides must use exactly this text, or the fingerprint is different. */
export function writeAgreement({ payPeriod, worker, tasks }: Agreement) {
  // The random part stops other people from guessing the words and comparing fingerprints.
  const random = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const text = JSON.stringify({ version: 1, payPeriod, worker, tasks, random });
  return { text, fingerprint: fingerprintOf(text) };
}

const place = (fingerprint: Hex) => `paidup-agreement-${fingerprint}`;

/** Saves the agreement, and says whether that worked. The browser can be full, or not allow it. */
export function saveAgreement(fingerprint: Hex, saved: SavedAgreement) {
  try {
    localStorage.setItem(place(fingerprint), JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

/** The agreement with this fingerprint, or `undefined` if this browser does not have it or it was changed. */
export function findAgreement(fingerprint: Hex): { name?: string; text: string; tasks: AgreedTask[] } | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(place(fingerprint)) ?? '') as SavedAgreement;
    if (fingerprintOf(saved.text) !== fingerprint) return undefined;
    const { tasks } = JSON.parse(saved.text) as Agreement;
    return { name: saved.name === '' ? undefined : saved.name, text: saved.text, tasks };
  } catch {
    return undefined;
  }
}

function isAgreedTask(task: unknown): task is AgreedTask {
  if (!(task instanceof Object)) return false;
  const { task: words, doneWhen, proof, share } = task as Record<string, unknown>;
  return [words, doneWhen, proof].every((part) => typeof part === 'string') && typeof share === 'number';
}

/** Understands an agreement that someone else wrote, or gives `undefined` if it is not one. */
export function readAgreement(text: string): Agreement | undefined {
  try {
    const { payPeriod, worker, tasks } = JSON.parse(text) as Record<string, unknown>;
    if (typeof payPeriod !== 'string' || !isAddress(payPeriod, { strict: false })) return undefined;
    if (typeof worker !== 'string' || !isAddress(worker, { strict: false })) return undefined;
    if (!Array.isArray(tasks) || !tasks.every(isAgreedTask)) return undefined;
    return { payPeriod, worker, tasks };
  } catch {
    return undefined;
  }
}

type Offer = { address: string; agreement: Hex; tasks: { share: number }[] };

/**
 * The tasks in this text, but only if they are exactly what the blockchain says this worker was offered.
 * The shares are compared too, because the contract pays by its own shares and not by the words.
 */
export function offeredTasks(text: string, payPeriod: string, offer: Offer): AgreedTask[] | undefined {
  if (fingerprintOf(text) !== offer.agreement) return undefined;
  const agreement = readAgreement(text);
  if (!agreement) return undefined;
  if (!isAddressEqual(agreement.payPeriod, payPeriod as Address)) return undefined;
  if (!isAddressEqual(agreement.worker, offer.address as Address)) return undefined;
  if (agreement.tasks.length !== offer.tasks.length) return undefined;
  if (agreement.tasks.some(({ share }, index) => share !== offer.tasks[index].share)) return undefined;
  return agreement.tasks;
}
