// Gets the two public files that Zama's kit needs to hide a number, and keeps them in this browser for the next time.
// The kit checks them against the blockchain before using them, so a wrong copy is refused.
import type { FetchFheEncryptionKeyBytesReturnType as EncryptionFiles } from '@fhevm/sdk/actions/chain';

const STORE = 'paidup-encryption-files';
const CRS_CAPACITY = 2048 as EncryptionFiles['crsBytes']['capacity'];
const TRIES_WITHOUT_PROGRESS = 5;
const LONGEST_SILENCE = 30_000;

type FileInfo = { dataId: string; urls: string[] };
type KeyList = { response: { fheKeyInfo: { fhePublicKey: FileInfo }[]; crs: Record<string, FileInfo | undefined> } };
type OnProgress = (percent: number) => void;

/** Downloads a file. If the internet drops, it carries on from the last byte that arrived. */
async function download(url: string, onProgress: OnProgress) {
  let pieces: Uint8Array[] = [];
  let size = 0;
  let total = Infinity;
  for (let failures = 0; size < total;) {
    const sizeBefore = size;
    const silence = new AbortController();
    let timer = setTimeout(() => {
      silence.abort();
    }, LONGEST_SILENCE);
    try {
      const headers: HeadersInit = size > 0 ? { range: `bytes=${String(size)}-` } : {};
      const response = await fetch(url, { headers, signal: silence.signal });
      if (!response.ok || !response.body) throw new Error(`The server answered ${String(response.status)}.`);
      if (response.status !== 206) {
        pieces = [];
        size = 0;
      }
      total = size + Number(response.headers.get('content-length'));
      const reader = response.body.getReader();
      for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
        clearTimeout(timer);
        timer = setTimeout(() => {
          silence.abort();
        }, LONGEST_SILENCE);
        pieces.push(piece.value);
        size += piece.value.length;
        onProgress(Math.floor((size / total) * 100));
      }
      if (size < total) throw new Error('The download stopped too early.');
    } catch (error) {
      failures = size > sizeBefore ? 0 : failures + 1;
      if (failures === TRIES_WITHOUT_PROGRESS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (failures + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  return new Uint8Array(await new Blob(pieces as BlobPart[]).arrayBuffer());
}

async function getFile({ dataId, urls }: FileInfo, onProgress: OnProgress = () => undefined) {
  // Some private windows have no storage. Then the file is downloaded again each time.
  const store = await caches.open(STORE).catch(() => undefined);
  const saved = await store?.match(urls[0]);
  if (saved) return { id: dataId, bytes: new Uint8Array(await saved.arrayBuffer()) };
  const bytes = await download(urls[0], onProgress);
  await store?.put(urls[0], new Response(bytes)).catch(() => undefined);
  return { id: dataId, bytes };
}

export async function getEncryptionFiles(
  relayerUrl: string,
  chainId: number,
  onProgress: OnProgress,
): Promise<EncryptionFiles> {
  const answer = await fetch(`${relayerUrl}/v2/keyurl`, { signal: AbortSignal.timeout(LONGEST_SILENCE) });
  if (!answer.ok) throw new Error(`Zama’s service answered ${String(answer.status)}.`);
  const { response } = (await answer.json()) as KeyList;
  const crs = response.crs[String(CRS_CAPACITY)];
  if (!crs) throw new Error('Zama’s service did not list the encryption file.');
  const [publicKeyBytes, crsBytes] = await Promise.all([
    getFile(response.fheKeyInfo[0].fhePublicKey),
    // Almost everything is in this file, so it alone decides the progress.
    getFile(crs, onProgress),
  ]);
  return { publicKeyBytes, crsBytes: { ...crsBytes, capacity: CRS_CAPACITY }, metadata: { relayerUrl, chainId } };
}
