// Runs Zama's encryption in the background, because it would freeze the page for a while.
import { bscTestnet as zamaBscTestnet, sepolia as zamaSepolia } from '@fhevm/sdk/chains';
import { createFhevmEncryptClient, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { createPublicClient, http } from 'viem';
import { bscTestnet, sepolia } from 'viem/chains';

import { getEncryptionFiles } from './encryption-files.ts';
import type { FromWorker, ToWorker } from './hide-pay.ts';

const answer = (message: FromWorker) => {
  self.postMessage(message);
};

async function start() {
  const fheEncryptionKey = await getEncryptionFiles(zamaBscTestnet.fhevm.relayerUrl, bscTestnet.id, (percent) => {
    answer({ downloaded: percent });
  });
  setFhevmRuntimeConfig({ singleThread: true });
  return createFhevmEncryptClient({
    publicClient: createPublicClient({
      chain: bscTestnet,
      transport: http('https://bsc-testnet-dataseed.bnbchain.org'),
    }),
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
}

let encryption: ReturnType<typeof start> | undefined;
function getReady() {
  encryption ??= start().catch((error: unknown) => {
    // The next try starts again.
    encryption = undefined;
    throw error;
  });
  return encryption;
}

self.addEventListener('message', ({ data: { id, pay, contract, employer } }: MessageEvent<ToWorker>) => {
  getReady()
    .then((ready) =>
      ready.encryptValue({
        value: { type: 'uint64', value: pay },
        contractAddress: contract,
        userAddress: employer,
      }),
    )
    .then(({ encryptedValue, inputProof }) => {
      answer({ id, hidden: { encryptedPay: encryptedValue, inputProof } });
    })
    .catch((error: unknown) => {
      answer({ id, problem: String(error) });
    });
});

// The download starts now, while the employer is still typing. A problem is only shown once the files are needed.
getReady().catch(() => undefined);
