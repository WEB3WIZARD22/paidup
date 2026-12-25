// What a worker and an employer tell each other about one task: the proof, or the reason it was sent back.
import { type Address, type Hex, bytesToHex, isAddress, isAddressEqual } from 'viem';

import { hidesSomething, visibleText } from './visible-text.ts';
import { findWords, fingerprintOf } from './words.ts';

export type NoteKind = 'proof' | 'reason';
/** The task a note belongs to. Tasks are counted from zero, like in the contract. */
export type TaskPlace = { payPeriod: string; worker: string; task: number };

const MOST_LINKS = 20;
const LONGEST_LINK = 500;
export const LONGEST_REASON = 500;

/** The only way to write a note. The page shows or checks each of these parts, and there are no others. */
const textOf = (kind: NoteKind, { payPeriod, worker, task }: TaskPlace, words: string, random: string) =>
  JSON.stringify({ version: 1, kind, payPeriod, worker, task, words, random });

export function writeNote(kind: NoteKind, place: TaskPlace, words: string) {
  // The random part stops other people from guessing the words and comparing fingerprints.
  const random = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const text = textOf(kind, place, words, random);
  return { text, fingerprint: fingerprintOf(text) };
}

const same = (one: unknown, other: string): one is string =>
  typeof one === 'string' && isAddress(one, { strict: false }) && isAddressEqual(one, other as Address);

/**
 * The words of a note, but only if it was written for exactly this task. A worker cannot reuse someone else's proof.
 * A note that hides something is refused too, because the other side could later say that it was sent.
 */
export function readNote(text: string, kind: NoteKind, place: TaskPlace): string | undefined {
  try {
    const { payPeriod, worker, words, random } = JSON.parse(text) as Record<string, unknown>;
    if (!same(payPeriod, place.payPeriod) || !same(worker, place.worker)) return undefined;
    if (typeof random !== 'string' || !/^0x[\da-f]{32}$/.test(random) || typeof words !== 'string') return undefined;
    if (textOf(kind, { payPeriod, worker, task: place.task }, words, random) !== text) return undefined;
    return couldBeTyped(kind, words) ? words : undefined;
  } catch {
    return undefined;
  }
}

/** The words behind a fingerprint on the blockchain, or `undefined` if this browser does not have them. */
export function findNote(fingerprint: Hex, kind: NoteKind, place: TaskPlace) {
  const text = findWords(fingerprint);
  return text === undefined ? undefined : readNote(text, kind, place);
}

/** Whether this browser has the note, but cannot show all of it or it belongs to something else. */
export const isUnclear = (fingerprint: Hex, kind: NoteKind, place: TaskPlace) =>
  findWords(fingerprint) !== undefined && findNote(fingerprint, kind, place) === undefined;

/** A normal web link, or `undefined`. Other kinds of links could run code when someone presses them. */
export function webLink(line: string): string | undefined {
  const typed = line.trim();
  const full = /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`;
  if (/\s/.test(typed) || !URL.canParse(full)) return undefined;
  const { protocol, hostname, username, password, href } = new URL(full);
  if (!['http:', 'https:'].includes(protocol) || !hostname.includes('.')) return undefined;
  // In https://example.com@evil.example/ everything before the @ is only a name, so the link looks like another website.
  if (username !== '' || password !== '') return undefined;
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

/** Chinese, Japanese and Korean say in one character what takes a few letters in other languages. */
const sizeOf = (words: string) =>
  words.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu, 'abc').length;

export function reasonProblem(typed: string) {
  if (sizeOf(visibleText(typed)) < 10) return 'Say what is missing, so the worker knows what to fix.';
  if (hidesSomething(typed)) return 'Your reason has hidden characters in it. Type it yourself instead of pasting it.';
  return undefined;
}

/** Some browsers write | in a link, and others write %7C. Both mean the same, and the page shows all of it either way. */
export function sameLinks(one: string, other: string) {
  // Only codes for visible ASCII characters. Browsers agree about all the others.
  const plain = (links: string) =>
    links
      .replace(/%[\da-f]{2}/gi, (code) => code.toUpperCase())
      .replace(/%(?:2[1-9A-F]|[3-6][\dA-F]|7[\dA-E])/g, (code) => String.fromCharCode(parseInt(code.slice(1), 16)));
  return plain(one) === plain(other);
}

/** Whether our own forms accept these words. Other words were made some other way. */
function couldBeTyped(kind: NoteKind, words: string) {
  if (kind === 'reason') return reasonProblem(words) === undefined;
  const checked = checkProof(words);
  return 'links' in checked && sameLinks(checked.links, words);
}
