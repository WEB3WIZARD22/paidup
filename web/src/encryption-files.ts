// Gets the two public files that Zama's kit needs to hide a number, and keeps them in this browser for the next time.
// The kit checks them against the blockchain before using them, so a wrong copy is refused.
import type { FetchFheEncryptionKeyBytesReturnType as EncryptionFiles } from '@fhevm/sdk/actions/chain';

import { OUR_COPY } from './our-copy.ts';

const STORE = 'paidup-encryption-files';
/** What the kit calls its error when a file is not the one on the blockchain. A lost connection has another name. */
const REFUSED = 'FheEncryptionKeyVerificationError';
const CRS_CAPACITY = 2048 as EncryptionFiles['crsBytes']['capacity'];
const TRIES_WITHOUT_PROGRESS = 5;
const LONGEST_SILENCE = 30_000;
const PIECE_SIZE = 200_000;
/** Browsers open at most 6 connections to one server. */
const PIECES_AT_ONCE = 6;

type FileInfo = { dataId: string; urls: string[] };
type KeyList = { response: { fheKeyInfo: { fhePublicKey: FileInfo }[]; crs: Record<string, FileInfo | undefined> } };
type OnProgress = (percent: number) => void;

/** Asks for something, and gives up when nothing arrives for a while. `read` must call `alive` for every piece. */
async function ask<T>(url: string, options: RequestInit, read: (response: Response, alive: () => void) => Promise<T>) {
  const silence = new AbortController();
  const giveUp = () => {
    silence.abort();
  };
  let timer = setTimeout(giveUp, LONGEST_SILENCE);
  try {
    const response = await fetch(url, { ...options, signal: silence.signal });
    if (!response.ok) throw new Error(`The server answered ${String(response.status)}.`);
    return await read(response, () => {
      clearTimeout(timer);
      timer = setTimeout(giveUp, LONGEST_SILENCE);
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Does this again after a problem, until it fails too often without any progress in between. */
export async function persistently<T>(work: () => Promise<T>, progress = () => 0) {
  for (let failures = 0, before = progress(); ;) {
    try {
      return await work();
    } catch (error) {
      failures = progress() > before ? 0 : failures + 1;
      before = progress();
      if (failures === TRIES_WITHOUT_PROGRESS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (failures + 1)));
    }
  }
}

const sizeOf = (url: string) =>
  persistently(() =>
    ask(url, { method: 'HEAD' }, (response) => {
      const size = Number(response.headers.get('content-length'));
      if (!size) throw new Error('The server did not say how big the file is.');
      return Promise.resolve(size);
    }),
  );

/**
 * Downloads a file in pieces, a few at the same time. On some connections that is ten times faster than one long
 * download. If the internet drops, every piece carries on from its last byte.
 */
async function download(url: string, onProgress: OnProgress) {
  const file = new Uint8Array(await sizeOf(url));
  let arrived = 0;
  const getPiece = async (start: number) => {
    const end = Math.min(start + PIECE_SIZE, file.length);
    let at = start;
    const carryOn = () =>
      ask(url, { headers: { range: `bytes=${String(at)}-${String(end - 1)}` } }, async (response, alive) => {
        if (response.status !== 206 || !response.body)
          throw new Error('The server did not send the piece we asked for.');
        const reader = response.body.getReader();
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
          alive();
          file.set(part.value, at);
          at += part.value.length;
          arrived += part.value.length;
          onProgress(Math.floor((arrived / file.length) * 100));
        }
        if (at < end) throw new Error('The download stopped too early.');
      });
    await persistently(carryOn, () => at);
  };

  const starts = Array.from({ length: Math.ceil(file.length / PIECE_SIZE) }, (_, index) => index * PIECE_SIZE);
  const takeNext = async () => {
    for (let start = starts.shift(); start !== undefined; start = starts.shift()) await getPiece(start);
  };
  try {
    await Promise.all(Array.from({ length: PIECES_AT_ONCE }, takeNext));
  } finally {
    // If one piece cannot be downloaded, the others do not start new pieces.
    starts.length = 0;
  }
  return file;
}

/** Our own copy of this file, or `undefined` if there is none or anything is wrong with it. */
async function ourCopy(id: string, onProgress: OnProgress) {
  if (id !== OUR_COPY.id) return undefined;
  try {
    return await ask(OUR_COPY.path, {}, async (response, alive) => {
      if (!response.body) return undefined;
      const file = new Uint8Array(OUR_COPY.size);
      let at = 0;
      const reader = response.body.getReader();
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        alive();
        // This throws when more arrives than fits.
        file.set(part.value, at);
        at += part.value.length;
        onProgress(Math.floor((at / file.length) * 100));
      }
      const print = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
      const sha256 = Array.from(print, (byte) => byte.toString(16).padStart(2, '0')).join('');
      return sha256 === OUR_COPY.sha256 ? file : undefined;
    });
  } catch {
    return undefined;
  }
}

async function getFile({ dataId, urls }: FileInfo, onProgress: OnProgress = () => undefined) {
  // Some private windows have no storage. Then the file is downloaded again each time.
  const store = await caches.open(STORE).catch(() => undefined);
  const saved = await store?.match(urls[0]);
  if (saved) return { id: dataId, bytes: new Uint8Array(await saved.arrayBuffer()) };
  const bytes = (await ourCopy(dataId, onProgress)) ?? (await download(urls[0], onProgress));
  await store?.put(urls[0], new Response(bytes)).catch(() => undefined);
  return { id: dataId, bytes };
}

/** Throws away saved files that the kit refused, so the next try downloads them again. Good files stay. */
export async function forgetRefusedFiles(error: unknown) {
  if (error instanceof Error && error.name === REFUSED) await caches.delete(STORE).catch(() => undefined);
}

export async function getEncryptionFiles(
  relayerUrl: string,
  chainId: number,
  onProgress: OnProgress,
): Promise<EncryptionFiles> {
  const { response } = await persistently(() =>
    ask(`${relayerUrl}/v2/keyurl`, {}, (list) => list.json() as Promise<KeyList>),
  );
  const crs = response.crs[String(CRS_CAPACITY)];
  if (!crs) throw new Error('Zama’s service did not list the encryption file.');
  const [publicKeyBytes, crsBytes] = await Promise.all([
    getFile(response.fheKeyInfo[0].fhePublicKey),
    // Almost everything is in this file, so it alone decides the progress.
    getFile(crs, onProgress),
  ]);
  return { publicKeyBytes, crsBytes: { ...crsBytes, capacity: CRS_CAPACITY }, metadata: { relayerUrl, chainId } };
}
