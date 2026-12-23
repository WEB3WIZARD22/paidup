// Everything the website asks the blockchain. Reading needs no wallet and costs nothing.
import {
  type Address,
  type Hex,
  createPublicClient,
  createWalletClient,
  custom,
  encodeFunctionData,
  fallback,
  http,
  parseEventLogs,
} from 'viem';
import { bscTestnet } from 'viem/chains';

import { FACTORY_ABI, PAIDUP_ABI } from './contract.ts';
import { PAIDUP_FACTORY } from './factory.ts';
import type { Hidden } from './hide-pay.ts';
import type { Settings } from './new-pay-period.ts';
import type { PayPeriod } from './pay-period.ts';
import type { Connection } from './use-wallet.ts';

/** The hackathon's private test dollar. The contract accepts no other. */
const PRIVATE_DOLLAR = '0xbD875FBC6048461f703691793049Da082CeF9e78';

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

/** Whether PaidUp's own factory made this pay period. Anything else could show a made-up badge. */
export async function isPaidUp(address: Address) {
  return client.readContract({
    address: PAIDUP_FACTORY,
    abi: FACTORY_ABI,
    functionName: 'isPayPeriod',
    args: [address],
  });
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
          agreement: offer.agreement,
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

/** An employer's pay periods, newest first. */
export async function readPayPeriodsOf(employer: Address): Promise<PayPeriod[]> {
  const addresses = await client.readContract({
    address: PAIDUP_FACTORY,
    abi: FACTORY_ABI,
    functionName: 'payPeriodsOf',
    args: [employer],
  });
  return Promise.all(addresses.toReversed().map(readPayPeriod));
}

/** Asks the wallet to send something, and waits until it is on the blockchain. */
async function send({ app, account }: Connection, to: Address, data: Hex, onSent: () => void = () => undefined) {
  // A free trial run first, so a refusal never costs a fee.
  await client.call({ account, to, data });
  // This refuses to send anything if the wallet is not on BNB testnet.
  const wallet = createWalletClient({ account, chain: bscTestnet, transport: custom(app.provider) });
  const hash = await wallet.sendTransaction({ to, data });
  onSent();
  const receipt = await client.waitForTransactionReceipt({ hash, confirmations: 2 });
  if (receipt.status !== 'success') throw new Error('The blockchain refused this.');
  return receipt;
}

/** Creates a pay period and returns its address. */
export async function createPayPeriod(connection: Connection, settings: Settings, onSent: () => void) {
  const { payday, collectionTime, neutralPerson } = settings;
  const data = encodeFunctionData({
    abi: FACTORY_ABI,
    functionName: 'createPayPeriod',
    args: [PRIVATE_DOLLAR, BigInt(payday), BigInt(collectionTime), neutralPerson],
  });
  const { logs } = await send(connection, PAIDUP_FACTORY, data, onSent);
  const [created] = parseEventLogs({ abi: FACTORY_ABI, eventName: 'PayPeriodCreated', logs });
  return created.args.payPeriod;
}

type Offer = Hidden & { worker: Address; agreement: Hex; shares: number[] };

/** Puts a worker on the team, with pay that is already hidden. */
export async function offerPay(connection: Connection, payPeriod: Address, offer: Offer, onSent: () => void) {
  const { worker, agreement, shares, encryptedPay, inputProof } = offer;
  const args = [worker, agreement, shares, encryptedPay, inputProof] as const;
  await send(connection, payPeriod, encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'offerPay', args }), onSent);
}

export async function removeWorker(connection: Connection, payPeriod: Address, worker: Address) {
  const data = encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'removeWorker', args: [worker] });
  await send(connection, payPeriod, data);
}
