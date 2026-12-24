// What a worker and an employer tell each other about one task: the proof, or the reason it was sent back.
import { type Address, type Hex, bytesToHex, isAddress, isAddressEqual } from 'viem';

import { visibleText } from './visible-text.ts';
import { findWords, fingerprintOf } from './words.ts';

export type NoteKind = 'proof' | 'reason';
/** The task a note belongs to. Tasks are counted from zero, like in the contract. */
export type TaskPlace = { payPeriod: string; worker: string; task: number };

const MOST_LINKS = 20;
const LONGEST_LINK = 500;
export const LONGEST_REASON = 500;

export function writeNote(kind: NoteKind, { payPeriod, worker, task }: TaskPlace, words: string) {
  // The random part stops other people from guessing the words and comparing fingerprints.
  const random = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const text = JSON.stringify({ version: 1, kind, payPeriod, worker, task, words, random });
  return { text, fingerprint: fingerprintOf(text) };
}

const same = (one: unknown, other: string) =>
  typeof one === 'string' && isAddress(one, { strict: false }) && isAddressEqual(one, other as Address);

/** The words of a note, but only if it was written for exactly this task. A worker cannot reuse someone else's proof. */
export function readNote(text: string, kind: NoteKind, place: TaskPlace): string | undefined {
  try {
    const note = JSON.parse(text) as Record<string, unknown>;
    const fits = note.kind === kind && note.task === place.task;
    if (!fits || !same(note.payPeriod, place.payPeriod) || !same(note.worker, place.worker)) return undefined;
    return typeof note.words === 'string' ? note.words : undefined;
  } catch {
    return undefined;
  }
}

/** The words behind a fingerprint on the blockchain, or `undefined` if this browser does not have them. */
export function findNote(fingerprint: Hex, kind: NoteKind, place: TaskPlace) {
  const text = findWords(fingerprint);
  return text === undefined ? undefined : readNote(text, kind, place);
}

/** A normal web link, or `undefined`. Other kinds of links could run code when someone presses them. */
export function webLink(line: string): string | undefined {
  const typed = line.trim();
  const full = /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`;
  if (/\s/.test(typed) || !URL.canParse(full)) return undefined;
  const { protocol, hostname, username, href } = new URL(full);
  if (!['http:', 'https:'].includes(protocol) || username !== '' || !hostname.includes('.')) return undefined;
  return href.length <= LONGEST_LINK ? href : undefined;
}

export const linesOf = (words: string) =>
  words
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

/** Checks the links that a worker typed, one on each line. */
export function checkProof(typed: string): { links: string } | { problem: string } {
  const lines = linesOf(typed);
  if (lines.length === 0) return { problem: 'Add at least one link to your proof.' };
  if (lines.length > MOST_LINKS) return { problem: `Add at most ${String(MOST_LINKS)} links.` };
  const links = lines.map(webLink);
  const wrong = links.indexOf(undefined);
  if (wrong >= 0) {
    return { problem: `Line ${String(wrong + 1)} is not a web link. Use one like https://example.com/recording.` };
  }
  return { links: links.join('\n') };
}

export function reasonProblem(typed: string) {
  return visibleText(typed).length < 10 ? 'Say what is missing, so the worker knows what to fix.' : undefined;
}
