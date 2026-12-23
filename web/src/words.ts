// Private words, such as agreements, proof and reasons. Only their fingerprints go on the blockchain. The words travel
// in links that people send each other, and stay in their browsers.
import { type Hex, keccak256, stringToBytes } from 'viem';

export const fingerprintOf = (text: string) => keccak256(stringToBytes(text));

const place = (fingerprint: Hex) => `paidup-words-${fingerprint}`;
/** For browsers that do not let a website save anything. */
const thisVisit = new Map<Hex, string>();

/** Keeps a text, and says whether it will still be here after the page is closed. */
export function keepWords(text: string) {
  const fingerprint = fingerprintOf(text);
  thisVisit.set(fingerprint, text);
  try {
    localStorage.setItem(place(fingerprint), text);
    return true;
  } catch {
    return false;
  }
}

/** The text with this fingerprint, or `undefined` if this browser does not have it or it was changed. */
export function findWords(fingerprint: Hex): string | undefined {
  const known = thisVisit.get(fingerprint);
  if (known !== undefined) return known;
  try {
    const saved = localStorage.getItem(place(fingerprint));
    return saved !== null && fingerprintOf(saved) === fingerprint ? saved : undefined;
  } catch {
    return undefined;
  }
}

function encode(text: string) {
  const letters = Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join('');
  return btoa(letters).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function decode(words: string): string | undefined {
  try {
    const letters = atob(words.replaceAll('-', '+').replaceAll('_', '/'));
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(letters, (letter) => letter.charCodeAt(0)));
  } catch {
    return undefined;
  }
}

/** A link with these texts. Browsers never send the part after the # to a server, so only people with the link can read it. */
export const privateLink = (page: string, texts: string[]) => `${page}#${texts.map(encode).join('.')}`;

/** The texts in the part of a link after the #, without any that are damaged. */
export function textsInLink(hash: string): string[] {
  const parts = hash.replace(/^#/, '').split('.');
  return parts.filter((part) => part !== '').flatMap((part) => decode(part) ?? []);
}
