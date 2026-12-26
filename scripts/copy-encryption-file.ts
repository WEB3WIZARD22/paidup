// Puts our own copy of Zama's biggest file into the finished website, so people do not wait for Zama's slow server.
// Without this step the website still works. It then gets the file from Zama.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { bscTestnet } from '@fhevm/sdk/chains';

import { OUR_COPY } from '../web/src/our-copy.js';
import { getEncryptionFiles } from './encryption-files.js';

const { crsBytes } = await getEncryptionFiles(bscTestnet.fhevm.relayerUrl, bscTestnet.id);
const sha256 = createHash('sha256').update(crsBytes.bytes).digest('hex');
if (crsBytes.id !== OUR_COPY.id || crsBytes.bytes.length !== OUR_COPY.size || sha256 !== OUR_COPY.sha256) {
  throw new Error(
    `This is not the file that web/src/our-copy.ts describes. Zama may have a new one: id ${crsBytes.id}, size ${String(crsBytes.bytes.length)}, sha256 ${sha256}.`,
  );
}
const file = `web/dist${OUR_COPY.path}`;
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, crsBytes.bytes);
console.log(`Copied the encryption file to ${file}.`);
