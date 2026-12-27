// Runs Zama's kit in the background. The keys that open amounts are made here, stay here and are never saved.
import { bscTestnet as zamaBscTestnet, sepolia as zamaSepolia } from '@fhevm/sdk/chains';
import { createFhevmDecryptClient, createFhevmEncryptClient, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { type Address, type Hex, type TypedDataDefinition, createPublicClient, http } from 'viem';
import { bscTestnet, sepolia } from 'viem/chains';

// The kit has no official way to load its programs early. These are the same files that it loads by itself later.
import {
  DEFAULT_TFHE_VERSION,
  loadTfheLib,
  loadTfheWasmBase64,
} from '../node_modules/@fhevm/sdk/_esm/wasm/tfhe/loadTfheLib.js';
import {
  DEFAULT_TKMS_VERSION,
  loadKmsLib,
  loadKmsWasmBase64,
} from '../node_modules/@fhevm/sdk/_esm/wasm/tkms/loadKmsLib.js';
import { forgetRefusedFiles, getEncryptionFiles, persistently } from './encryption-files.ts';
import type { FromWorker, Job, ToWorker } from './encryption.ts';
import { inGroups } from './groups.ts';
import { PERMISSION_LASTS, WRONG_CLOCK, permissionTime } from './permission-time.ts';

const TRIES = 4;
/** Each try can already wait long at Zama's service. After this many milliseconds, it is better to say so. */
const PATIENCE = 30_000;

const answer = (message: FromWorker) => {
  self.postMessage(message);
};

setFhevmRuntimeConfig({ singleThread: true });
const publicClient = createPublicClient({
  chain: bscTestnet,
  transport: http('https://bsc-testnet-dataseed.bnbchain.org'),
});

/** Over 1 MB. The kit only asks for it after the other files, and after one failure it never tries again. */
const loadProgram = () =>
  persistently(() => Promise.all([loadTfheLib(DEFAULT_TFHE_VERSION), loadTfheWasmBase64(DEFAULT_TFHE_VERSION)]));

async function startHiding() {
  const [fheEncryptionKey] = await Promise.all([
    getEncryptionFiles(zamaBscTestnet.fhevm.relayerUrl, bscTestnet.id, (percent) => {
      // The kit still has to start after the last byte, so 100 waits for that.
      answer({ downloaded: Math.min(percent, 99) });
    }),
    loadProgram(),
  ]);
  const client = createFhevmEncryptClient({
    publicClient,
    chain: zamaBscTestnet,
    options: {
      fheEncryptionKey,
      // Zama's kit checks its files against Ethereum's test network. This only reads from it.
      keyVerification: {
        chain: zamaSepolia,
        client: createPublicClient({ chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') }),
      },
    },
  });
  await client.ready;
  answer({ downloaded: 100 });
  return client;
}

/** The kit remembers a failed start, so the next try needs a new worker. */
function failedStart(error: unknown): never {
  answer({ broken: true });
  throw error;
}

let hiding: ReturnType<typeof startHiding> | undefined;
const getReadyToHide = () =>
  (hiding ??= startHiding().catch(async (error: unknown) => {
    await forgetRefusedFiles(error);
    return failedStart(error);
  }));

/** Opening only needs a small program. */
async function startOpening() {
  await persistently(() => Promise.all([loadKmsLib(DEFAULT_TKMS_VERSION), loadKmsWasmBase64(DEFAULT_TKMS_VERSION)]));
  const client = createFhevmDecryptClient({ publicClient, chain: zamaBscTestnet });
  await client.ready;
  return client;
}

let opening: ReturnType<typeof startOpening> | undefined;
const getReadyToOpen = () => (opening ??= startOpening().catch(failedStart));
// Already now, so it is ready when somebody presses the button. A problem is only shown once it is needed.
getReadyToOpen().catch(() => undefined);

const signatures = new Map<number, { resolve: (signature: Hex) => void; reject: (reason: Error) => void }>();

/** The wallet lives in the page, so the page has to ask it. */
const askPageToSign = (id: number, data: TypedDataDefinition) =>
  new Promise<Hex>((resolve, reject) => {
    signatures.set(id, { resolve, reject });
    answer({ id, sign: data });
  });

async function makePermit(id: number, user: Address, contracts: Address[]) {
  const { timestamp } = await publicClient.getBlock();
  const time = permissionTime(Math.floor(Date.now() / 1000), Number(timestamp));
  if (!time) throw new Error(WRONG_CLOCK);
  const until = Date.now() + time.usableFor * 1000;
  const client = await getReadyToOpen();
  const transportKeyPair = await client.generateTransportKeyPair();
  const signedPermit = await client.signLegacyDecryptionPermit({
    contractAddresses: contracts,
    startTimestamp: time.start,
    durationSeconds: PERMISSION_LASTS,
    signerAddress: user,
    signer: { signTypedData: (data: TypedDataDefinition) => askPageToSign(id, data) },
    transportKeyPair,
  });
  return { transportKeyPair, signedPermit, until };
}

const permits = new Map<string, Awaited<ReturnType<typeof makePermit>>>();
async function getPermit(id: number, user: Address, contracts: Address[]) {
  const name = [user, ...contracts].join();
  const known = permits.get(name);
  if (known && known.until > Date.now()) return known;
  const permit = await makePermit(id, user, contracts);
  permits.set(name, permit);
  return permit;
}

/** Zama's service can need a few seconds before it knows a number that was just made. */
async function patiently<T>(work: () => Promise<T>) {
  const began = Date.now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt === TRIES || Date.now() - began > PATIENCE) throw error;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

async function run(id: number, job: Job) {
  if (job.kind === 'hide') {
    const { amount, contract, user } = job;
    const ready = await getReadyToHide();
    const { encryptedValue, inputProof } = await ready.encryptValue({
      value: { type: 'uint64', value: amount },
      contractAddress: contract,
      userAddress: user,
    });
    return { box: encryptedValue, proof: inputProof };
  }
  const client = await getReadyToOpen();
  if (job.kind === 'open') {
    const { transportKeyPair, signedPermit } = await getPermit(id, job.user, job.contracts);
    const pairs = job.boxes.map(({ box, contract }) => ({ encryptedValue: box, contractAddress: contract }));
    const opened = await inGroups(pairs, (group) =>
      patiently(() => client.decryptValuesFromPairs({ pairs: group, transportKeyPair, signedPermit })),
    );
    return opened.map(({ value }) => BigInt(value));
  }
  const { clearValues, checkSignaturesArgs } = await patiently(() =>
    client.decryptPublicValuesWithSignatures({ encryptedValues: [job.box] }),
  );
  return { yes: clearValues[0].value === true, proof: checkSignaturesArgs.decryptionProof };
}

self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if ('prepare' in data) {
    // A problem is only shown once the files are needed.
    getReadyToHide().catch(() => undefined);
    return;
  }
  const { id } = data;
  if ('signature' in data) signatures.get(id)?.resolve(data.signature);
  else if ('refused' in data) signatures.get(id)?.reject(new Error('The wallet did not sign.'));
  else {
    run(id, data.job)
      .then((result) => {
        answer({ id, result });
      })
      .catch((error: unknown) => {
        answer({ id, problem: String(error) });
      })
      .finally(() => signatures.delete(id));
  }
});
