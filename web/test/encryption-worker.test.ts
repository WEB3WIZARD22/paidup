// Starts the real encryption worker with Zama's real kit. Only the blockchain and the browser are pretend ones.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it, mock } from 'node:test';

import { bscTestnet, sepolia } from '@fhevm/sdk/chains';
import { type Hex, decodeFunctionData, encodeFunctionResult, numberToHex, parseAbi, toHex } from 'viem';

import type { FromWorker, ToWorker } from '../src/encryption.ts';

const STORE = 'paidup-encryption-files';
const WALLET = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const KEY = Uint8Array.from({ length: 100 }, (_, index) => index);
const CRS = Uint8Array.from({ length: 5_000 }, (_, index) => index % 251);
const DAMAGED = CRS.with(2_000, 0);
const LIST = {
  response: {
    fheKeyInfo: [{ fhePublicKey: { dataId: 'key', urls: ['https://files/key'] } }],
    crs: { 2048: { dataId: 'crs', urls: ['https://files/crs'] } },
  },
};

/** The kit asks every contract for its name and version before it trusts it. */
const VERSIONS: Record<string, string> = {
  acl: 'ACL v0.5.0',
  inputVerifier: 'InputVerifier v0.2.0',
  kmsVerifier: 'KMSVerifier v0.4.0',
  protocolConfig: 'ProtocolConfig v0.2.0',
  kmsGeneration: 'KMSGeneration v0.2.0',
};
const CONTRACTS = [bscTestnet, sepolia].flatMap(({ fhevm }) => Object.entries(fhevm.contracts));
const abi = parseAbi([
  'function getVersion() view returns (string)',
  'function getActiveKeyId() view returns (uint256)',
  'function getActiveCrsId() view returns (uint256)',
  'function getKeyMaterials(uint256) view returns (string[], (uint8 keyType, bytes digest)[])',
  'function getCrsMaterials(uint256) view returns (string[], bytes)',
]);
/** The fingerprint of a good file, as Zama writes it on Ethereum's test network. */
const fingerprint = (name: string, file: Uint8Array) =>
  toHex(createHash('shake256', { outputLength: 32 }).update(name).update(file).digest());

function askContract({ to, data }: { to: Hex; data: Hex }) {
  const { functionName } = decodeFunctionData({ abi, data });
  if (functionName === 'getVersion') {
    const [name] = CONTRACTS.find(([, { address }]) => address.toLowerCase() === to.toLowerCase()) ?? assert.fail(to);
    return encodeFunctionResult({ abi, functionName, result: VERSIONS[name] });
  }
  if (functionName === 'getKeyMaterials') {
    const result = [[], [{ keyType: 1, digest: fingerprint('PDAT_KEY', KEY) }]] as const;
    return encodeFunctionResult({ abi, functionName, result });
  }
  if (functionName === 'getCrsMaterials')
    return encodeFunctionResult({ abi, functionName, result: [[], fingerprint('PDAT_CRS', CRS)] });
  return encodeFunctionResult({ abi, functionName, result: 1n });
}

let ethereumAnswers: boolean;
mock.method(globalThis, 'fetch', (url: string, { body }: { body?: string } = {}) => {
  if (url.endsWith('keyurl')) return Promise.resolve(Response.json(LIST));
  const isEthereum = url.includes('sepolia');
  if (isEthereum && !ethereumAnswers) return Promise.reject(new TypeError('no internet'));
  const { id, method, params } = JSON.parse(body ?? assert.fail(url)) as {
    id: number;
    method: string;
    params: [never];
  };
  const result =
    method === 'eth_chainId' ? numberToHex(isEthereum ? sepolia.id : bscTestnet.id) : askContract(params[0]);
  return Promise.resolve(Response.json({ jsonrpc: '2.0', id, result }));
});
mock.method(console, 'warn', () => undefined);

/** The files that the browser saved before. */
const saved = new Map<string, Uint8Array<ArrayBuffer>>();
const caches = {
  open: (name: string) => {
    assert.equal(name, STORE);
    const match = (url: string) => Promise.resolve(saved.has(url) ? new Response(saved.get(url)) : undefined);
    return Promise.resolve({ match });
  },
  delete: async (name: string) => {
    assert.equal(name, STORE);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return saved.delete('https://files/key') && saved.delete('https://files/crs');
  },
};
Object.assign(globalThis, { caches });

let workers = 0;
/** Lets a new worker hide an amount with a damaged file. Gives its problem, and what was saved when it gave up. */
async function hideWithDamagedFile() {
  saved.set('https://files/key', KEY).set('https://files/crs', DAMAGED);
  let savedWhenBroken: string[] | undefined;
  const problem = new Promise<string>((resolve) => {
    const postMessage = (message: FromWorker) => {
      // The page starts a new worker as soon as it hears this, so the damaged file has to be gone by then.
      if ('broken' in message) savedWhenBroken = [...saved.keys()];
      if ('problem' in message) resolve(message.problem);
    };
    Object.assign(globalThis, { self: Object.assign(new EventTarget(), { postMessage }) });
  });
  // With another name, the file runs again, like in a new worker.
  await import(`../src/encryption.worker.ts?${String((workers += 1))}`);
  const data: ToWorker = { id: 1, job: { kind: 'hide', amount: 1n, contract: WALLET, user: WALLET } };
  self.dispatchEvent(new MessageEvent('message', { data }));
  return { problem: await problem, savedWhenBroken };
}

void it('throws the saved files away when Zama’s kit refuses one of them', async () => {
  ethereumAnswers = true;
  const { problem, savedWhenBroken } = await hideWithDamagedFile();
  assert.match(problem, /CRS digest mismatch/);
  assert.deepEqual(savedWhenBroken, []);
});

void it('keeps the saved files when the kit could not check them', async () => {
  ethereumAnswers = false;
  const { problem, savedWhenBroken } = await hideWithDamagedFile();
  assert.doesNotMatch(problem, /mismatch/);
  assert.deepEqual(savedWhenBroken, ['https://files/key', 'https://files/crs']);
});
