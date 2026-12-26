// Gets the two files needed to hide numbers on the test network, and keeps them in the tmp folder for the next run.
// They are public. Zama's kit checks them against the blockchain before using them, so a wrong copy is refused.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

import type { FetchFheEncryptionKeyBytesReturnType as EncryptionFiles } from '@fhevm/sdk/actions/chain';

const FOLDER = 'tmp/encryption-files';
const PIECE_SIZE = 100_000;
const PIECES_AT_ONCE = 12;
const TRIES = 6;
const PIECE_TIME_LIMIT = 90_000;
const CRS_CAPACITY = 2048 as EncryptionFiles['crsBytes']['capacity'];

type FileInfo = { dataId: string; urls: string[] };
type KeyList = { response: { fheKeyInfo: { fhePublicKey: FileInfo }[]; crs: Record<string, FileInfo | undefined> } };

async function getWithRetries<T>(url: string, headers: Record<string, string>, read: (r: Response) => Promise<T>) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(PIECE_TIME_LIMIT) });
      if (!response.ok) throw new Error(`the server answered ${String(response.status)}`);
      return await read(response);
    } catch (error) {
      if (attempt === TRIES) throw new Error(`Could not download ${url}. Please run this again.`, { cause: error });
    }
  }
}

async function download(url: string) {
  // Small pieces, so a slow or lost connection only repeats one piece instead of the whole file.
  const getPiece = (start: number) =>
    getWithRetries(url, { range: `bytes=${String(start)}-${String(start + PIECE_SIZE - 1)}` }, async (response) => {
      const total = Number(response.headers.get('content-range')?.split('/')[1]);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!total || bytes.length !== Math.min(PIECE_SIZE, total - start)) throw new Error('a piece is incomplete');
      return { total, bytes };
    });

  const first = await getPiece(0);
  const file = new Uint8Array(first.total);
  file.set(first.bytes);
  const starts: number[] = [];
  for (let start = PIECE_SIZE; start < file.length; start += PIECE_SIZE) starts.push(start);

  const pieces = starts.length + 1;
  let done = 1;
  const worker = async () => {
    for (let start = starts.shift(); start !== undefined; start = starts.shift()) {
      file.set((await getPiece(start)).bytes, start);
      done += 1;
      if (done % 10 === 0) console.log(`   Downloaded ${String(Math.floor((done / pieces) * 100))}%`);
    }
  };
  await Promise.all(Array.from({ length: PIECES_AT_ONCE }, worker));
  return file;
}

async function getFile({ dataId, urls }: FileInfo) {
  if (!/^\d+$/.test(dataId)) throw new Error('Zama’s service gave a file name that is not a number.');
  const path = `${FOLDER}/${dataId}.bin`;
  try {
    return { id: dataId, bytes: new Uint8Array(readFileSync(path)) };
  } catch {
    const bytes = await download(urls[0]);
    mkdirSync(FOLDER, { recursive: true });
    // Named only once it is complete, so half a file is never used.
    writeFileSync(`${path}.part`, bytes);
    renameSync(`${path}.part`, path);
    return { id: dataId, bytes };
  }
}

export async function getEncryptionFiles(relayerUrl: string, chainId: number): Promise<EncryptionFiles> {
  const list = await getWithRetries(`${relayerUrl}/v2/keyurl`, {}, async (r) => (await r.json()) as KeyList);
  const crs = list.response.crs[String(CRS_CAPACITY)];
  if (!crs) throw new Error('Zama’s service did not list the encryption file.');
  const [publicKeyBytes, crsBytes] = await Promise.all([
    getFile(list.response.fheKeyInfo[0].fhePublicKey),
    getFile(crs),
  ]);
  return { publicKeyBytes, crsBytes: { ...crsBytes, capacity: CRS_CAPACITY }, metadata: { relayerUrl, chainId } };
}
