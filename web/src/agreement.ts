// The work agreement: what a worker must do, and which part of the pay each task is worth.
// Only its fingerprint goes on the blockchain. The words stay in the employer's browser and in the worker's private link.
import { type Address, type Hex, bytesToHex, isAddress, isAddressEqual, keccak256, stringToBytes } from 'viem';

import { hidesSomething, visibleText } from './visible-text.ts';

export type AgreedTask = { task: string; doneWhen: string; proof: string; share: number };
export type Agreement = { payPeriod: Address; worker: Address; tasks: AgreedTask[] };
/** The name is only for the employer. It is not part of the agreement. */
export type SavedAgreement = { name: string; text: string };

/** The only way to write an agreement. The page shows each of these parts to the worker, and there are no others. */
const textOf = ({ payPeriod, worker, tasks }: Agreement, random: string) =>
  JSON.stringify({
    version: 1,
    payPeriod,
    worker,
    tasks: tasks.map(({ task, doneWhen, proof, share }) => ({ task, doneWhen, proof, share })),
    random,
  });

/** Writes the agreement down once. Both sides must use exactly this text, or the fingerprint is different. */
export function writeAgreement(agreement: Agreement) {
  // The random part stops other people from guessing the words and comparing fingerprints.
  const random = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const text = textOf(agreement, random);
  return { text, fingerprint: fingerprintOf(text) };
}

export const fingerprintOf = (text: string) => keccak256(stringToBytes(text));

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

/** The worker's link. Browsers never send the part after the # to a server, so only people with the link can read it. */
export function privateLink(website: string, payPeriod: string, text: string) {
  const letters = Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join('');
  const words = btoa(letters).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `${website}/work/${payPeriod}#${words}`;
}

/** The agreement's text from the part of a link after the #, or `undefined` if there is none or it is damaged. */
export function textInLink(hash: string): string | undefined {
  const words = hash.replace(/^#/, '');
  if (words === '') return undefined;
  try {
    const letters = atob(words.replaceAll('-', '+').replaceAll('_', '/'));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(letters, (letter) => letter.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

function isAgreedTask(task: unknown): task is AgreedTask {
  if (!(task instanceof Object)) return false;
  const { task: words, doneWhen, proof, share } = task as Record<string, unknown>;
  const readable = (part: unknown) => typeof part === 'string' && visibleText(part) !== '' && !hidesSomething(part);
  return [words, doneWhen, proof].every(readable) && typeof share === 'number';
}

/**
 * Understands an agreement that someone else wrote. Gives `undefined` if it is not one, or if it has anything in it that
 * the page would not show. Otherwise a worker could accept extra rules without ever seeing them.
 */
export function readAgreement(text: string): Agreement | undefined {
  try {
    const { payPeriod, worker, tasks, random } = JSON.parse(text) as Record<string, unknown>;
    if (typeof payPeriod !== 'string' || !isAddress(payPeriod, { strict: false })) return undefined;
    if (typeof worker !== 'string' || !isAddress(worker, { strict: false })) return undefined;
    if (!Array.isArray(tasks) || !tasks.every(isAgreedTask)) return undefined;
    // Words can be hidden here too, so it must look exactly like our random numbers.
    if (typeof random !== 'string' || !/^0x[\da-f]{32}$/.test(random)) return undefined;
    const agreement = { payPeriod, worker, tasks };
    return textOf(agreement, random) === text ? agreement : undefined;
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
