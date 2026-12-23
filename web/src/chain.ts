// Reads one pay period from BNB testnet. It only reads: no wallet, no account and no fee.
import { type Address, createPublicClient, fallback, http } from 'viem';
import { bscTestnet } from 'viem/chains';

import { PAIDUP_ABI, PAIDUP_FINGERPRINT, SETTING_SLOTS } from './contract.ts';
import { fingerprint } from './fingerprint.ts';
import type { PayPeriod } from './pay-period.ts';

const client = createPublicClient({
  chain: bscTestnet,
  transport: fallback([
    http('https://bsc-testnet-dataseed.bnbchain.org', { timeout: 10_000 }),
    http('https://bsc-testnet-rpc.publicnode.com', { timeout: 10_000 }),
  ]),
  // Questions asked together are answered from the same moment on the blockchain.
  batch: { multicall: true },
});

export const explorerLink = (address: string) => `https://testnet.bscscan.com/address/${address}`;

/** Whether this address holds PaidUp's own code. A copy that was changed could show any badge it likes. */
export async function isPaidUp(address: Address) {
  const code = await client.getCode({ address });
  return code !== undefined && fingerprint(code, SETTING_SLOTS) === PAIDUP_FINGERPRINT;
}

export async function readPayPeriod(address: Address): Promise<PayPeriod> {
  const contract = { address, abi: PAIDUP_ABI } as const;
  const [block, employer, neutralPerson, payday, collectionTime] = await Promise.all([
    client.getBlock(),
    client.readContract({ ...contract, functionName: 'employer' }),
    client.readContract({ ...contract, functionName: 'neutralPerson' }),
    client.readContract({ ...contract, functionName: 'payday' }),
    client.readContract({ ...contract, functionName: 'collectionTime' }),
  ]);
  const wallets = await client.readContract({ ...contract, functionName: 'workers' });
  const [started, closed, acceptedCount, [badge, checkedAt], workers] = await Promise.all([
    client.readContract({ ...contract, functionName: 'started' }),
    client.readContract({ ...contract, functionName: 'closed' }),
    client.readContract({ ...contract, functionName: 'acceptedCount' }),
    client.readContract({ ...contract, functionName: 'badge' }),
    Promise.all(
      wallets.map(async (wallet) => {
        const args = [wallet] as const;
        const [offer, tasks, earned, collected, collectBy] = await Promise.all([
          client.readContract({ ...contract, functionName: 'offerOf', args }),
          client.readContract({ ...contract, functionName: 'tasksOf', args }),
          client.readContract({ ...contract, functionName: 'earnedBasisPoints', args }),
          client.readContract({ ...contract, functionName: 'collectedBasisPoints', args }),
          client.readContract({ ...contract, functionName: 'collectBy', args }),
        ]);
        return {
          address: wallet,
          offerStatus: offer.status,
          tasks: tasks.map(({ share, status }) => ({ share, status })),
          earned: Number(earned),
          collected: Number(collected),
          collectBy: Number(collectBy),
        };
      }),
    ),
  ]);
  return {
    address,
    employer,
    neutralPerson,
    payday: Number(payday),
    collectionTime: Number(collectionTime),
    started,
    closed,
    acceptedCount: Number(acceptedCount),
    badge,
    checkedAt: Number(checkedAt),
    workers,
    now: Number(block.timestamp),
  };
}
