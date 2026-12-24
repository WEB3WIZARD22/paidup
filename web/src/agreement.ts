// The work agreement: what a worker must do, and which part of the pay each task is worth.
// Only its fingerprint goes on the blockchain. The words stay in the employer's browser.
import { type Address, type Hex, bytesToHex, keccak256, stringToBytes } from 'viem';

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
export function findAgreement(fingerprint: Hex): { name?: string; tasks: AgreedTask[] } | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(place(fingerprint)) ?? '') as SavedAgreement;
    if (fingerprintOf(saved.text) !== fingerprint) return undefined;
    return { name: saved.name === '' ? undefined : saved.name, tasks: (JSON.parse(saved.text) as Agreement).tasks };
  } catch {
    return undefined;
  }
}
