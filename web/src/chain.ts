// Everything the website asks the blockchain. Reading needs no wallet and costs nothing.
import {
  type Address,
  BaseError,
  type Hex,
  type TypedDataDefinition,
  createPublicClient,
  createWalletClient,
  custom,
  encodeFunctionData,
  fallback,
  http,
  isAddressEqual,
  parseAbi,
  parseEventLogs,
  toFunctionSelector,
} from 'viem';
import { bscTestnet } from 'viem/chains';

import { FACTORY_ABI, PAIDUP_ABI } from './contract.ts';
import type { PastPeriod, Reading } from './employer-history.ts';
import { PAIDUP_FACTORY } from './factory.ts';
import type { Hidden, SignedAnswer } from './encryption.ts';
import type { Settings } from './new-pay-period.ts';
import { NOBODY, type PayPeriod } from './pay-period.ts';
import { type Connection, PlainProblem } from './use-wallet.ts';
import { fingerprintOf } from './words.ts';

/** The hackathon's private test dollar. The contract accepts no other. */
export const PRIVATE_DOLLAR = '0xbD875FBC6048461f703691793049Da082CeF9e78';
/** The normal version, which is free to create. */
const NORMAL_DOLLAR = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const DOLLAR_ABI = parseAbi([
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
  'function confidentialBalanceOf(address owner) view returns (bytes32)',
  'function confidentialTransferAndCall(address to, bytes32 amount, bytes proof, bytes data) returns (bytes32)',
  'function mint(address to, uint256 amount)',
  'function wrap(address to, uint256 amount) returns (bytes32)',
]);

/** Always the same, because making dollars private is public. Another amount could hint at the team's pay. */
export const DOLLARS_AT_ONCE = 100_000_000_000n;

const client = createPublicClient({
  chain: bscTestnet,
  transport: fallback([
    http('https://bsc-testnet-dataseed.bnbchain.org', { timeout: 10_000 }),
    http('https://bsc-testnet-rpc.publicnode.com', { timeout: 10_000 }),
  ]),
  // Questions asked together are answered from the same moment on the blockchain.
  batch: { multicall: true },
});

/** The free test BNB that a wallet has for fees. */
export const readFeeMoney = (account: Address) => client.getBalance({ address: account });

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
  const [started, closed, acceptedCount, [badge, checkedAt], lockedBox, workers] = await Promise.all([
    client.readContract({ ...contract, functionName: 'started' }),
    client.readContract({ ...contract, functionName: 'closed' }),
    client.readContract({ ...contract, functionName: 'acceptedCount' }),
    client.readContract({ ...contract, functionName: 'badge' }),
    client.readContract({ ...contract, functionName: 'lockedAmount' }),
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
          payBox: offer.pay,
          tasks: tasks.map(({ share, status, deadline, proof, reason, reply }) => ({
            share,
            status,
            deadline: Number(deadline),
            proof,
            reason,
            reply,
          })),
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
    lockedBox,
    workers,
    now: Number(block.timestamp),
  };
}

const addressesOf = (employer: Address) =>
  client.readContract({ address: PAIDUP_FACTORY, abi: FACTORY_ABI, functionName: 'payPeriodsOf', args: [employer] });

/** An employer's pay periods, newest first. */
export async function readPayPeriodsOf(employer: Address): Promise<PayPeriod[]> {
  return Promise.all((await addressesOf(employer)).toReversed().map(readPayPeriod));
}

/**
 * Only what the history needs from an employer's pay periods, and which of them could not be read.
 * Anyone can make a thousand empty ones to hide a bad one. So the empty ones cost one tiny question each, and the
 * funded ones are read after that, on their own. One that cannot be read never hides the others.
 */
export async function readHistory(employer: Address): Promise<Reading> {
  const addresses = await addressesOf(employer);
  const started = await Promise.allSettled(
    addresses.map((address) => client.readContract({ address, abi: PAIDUP_ABI, functionName: 'started' })),
  );
  const read = await Promise.allSettled(
    addresses.map(async (address, index): Promise<PastPeriod> => {
      const answer = started[index];
      if (answer.status === 'rejected') throw answer.reason;
      return answer.value ? await readFundedPeriod(address) : { started: false, workers: [] };
    }),
  );
  const periods = new Map<Address, PastPeriod>();
  const unread: Address[] = [];
  read.forEach((answer, index) => {
    if (answer.status === 'fulfilled') periods.set(addresses[index], answer.value);
    else unread.push(addresses[index]);
  });
  return { periods, unread };
}

async function readFundedPeriod(address: Address): Promise<PastPeriod> {
  const contract = { address, abi: PAIDUP_ABI } as const;
  const wallets = await client.readContract({ ...contract, functionName: 'workers' });
  const tasks = await Promise.all(
    wallets.map((wallet) => client.readContract({ ...contract, functionName: 'tasksOf', args: [wallet] })),
  );
  return { started: true, workers: tasks.map((list) => ({ tasks: [...list] })) };
}

const walletOf = ({ app, account }: Connection) =>
  createWalletClient({ account, chain: bscTestnet, transport: custom(app.provider) });

export const signWithWallet = (connection: Connection, data: TypedDataDefinition) =>
  walletOf(connection).signTypedData(data);

/** Asks the wallet to send something, and waits until it is on the blockchain. */
async function send(connection: Connection, to: Address, data: Hex, onSent: () => void = () => undefined) {
  // A free trial run first, so a refusal never costs a fee.
  await client.call({ account: connection.account, to, data });
  // Left alone, some wallets suggest ten times the testnet's price, which can be more than a tester has.
  const gasPrice = await client.getGasPrice();
  // This refuses to send anything if the wallet is not on BNB testnet.
  const hash = await walletOf(connection).sendTransaction({ to, data, gasPrice });
  onSent();
  const receipt = await client.waitForTransactionReceipt({ hash, confirmations: 2 }).catch((error: unknown) => {
    // It was sent, so it can still arrive. Nobody should send it a second time by mistake.
    console.warn('The blockchain did not confirm this in time', error);
    throw new PlainProblem(
      'This was sent but has not arrived yet. It can still go through, so look in your wallet before you try again.',
    );
  });
  // Wallets can cancel or change something that is still waiting. What arrives then is not what we asked for.
  // We compare it ourselves, because viem's onReplaced stays silent when it waits for more than one confirmation.
  if (receipt.transactionHash !== hash) {
    const arrived = await client.getTransaction({ hash: receipt.transactionHash });
    const same = arrived.to && isAddressEqual(arrived.to, to) && arrived.input === data;
    if (!same) throw new PlainProblem('You cancelled or changed this in your wallet, so it was not sent.');
  }
  if (receipt.status !== 'success') throw new Error('The blockchain refused this.');
  return receipt;
}

/** Creates a pay period and returns its address. */
export async function createPayPeriod(connection: Connection, settings: Settings, onSent: () => void) {
  const { payday, collectionTime } = settings;
  const data = encodeFunctionData({
    abi: FACTORY_ABI,
    functionName: 'createPayPeriod',
    args: [PRIVATE_DOLLAR, BigInt(payday), BigInt(collectionTime), NOBODY],
  });
  const { logs } = await send(connection, PAIDUP_FACTORY, data, onSent);
  const [created] = parseEventLogs({ abi: FACTORY_ABI, eventName: 'PayPeriodCreated', logs });
  return created.args.payPeriod;
}

type Offer = Hidden & { worker: Address; agreement: Hex; shares: number[] };

/** Puts a worker on the team, with pay that is already hidden. */
export async function offerPay(connection: Connection, payPeriod: Address, offer: Offer, onSent: () => void) {
  const { worker, agreement, shares, box, proof } = offer;
  const args = [worker, agreement, shares, box, proof] as const;
  await send(connection, payPeriod, encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'offerPay', args }), onSent);
}

/** What the worker looked at. The contract refuses if the offer is different by now. */
type SeenOffer = { payBox: Hex; agreement: Hex; shares: number[] };

export async function acceptOffer(connection: Connection, payPeriod: Address, seen: SeenOffer, onSent: () => void) {
  const args = [seen.payBox, seen.agreement, seen.shares] as const;
  await answerOffer(
    connection,
    payPeriod,
    encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'accept', args }),
    onSent,
  );
}

export async function declineOffer(connection: Connection, payPeriod: Address, onSent: () => void) {
  await answerOffer(connection, payPeriod, encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'decline' }), onSent);
}

const answerOffer = (connection: Connection, payPeriod: Address, data: Hex, onSent: () => void) =>
  explain(
    send(connection, payPeriod, data, onSent),
    ['OfferChanged()', 'NoOpenOffer()'],
    'The employer just changed or removed this offer. Look at it again before you answer.',
  );

/** Uses these simple words when the contract refuses for one of these reasons. */
async function explain(sending: Promise<unknown>, refusals: string[], words: string) {
  try {
    await sending;
  } catch (error) {
    const reason = error instanceof BaseError ? error.walk((cause) => cause instanceof Error && 'data' in cause) : null;
    if (reason && 'data' in reason && refusals.some((name) => toFunctionSelector(name) === reason.data)) {
      throw new PlainProblem(words);
    }
    throw error;
  }
}

/** Puts the fingerprint of a worker's proof on the blockchain, which starts the employer's 3 days. */
export async function submitProof(
  connection: Connection,
  payPeriod: Address,
  task: number,
  proof: Hex,
  onSent: () => void,
) {
  const data = encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'submitProof', args: [BigInt(task), proof] });
  await explain(
    send(connection, payPeriod, data, onSent),
    ['CannotSubmit()'],
    'This proof was not sent. The time ran out, or you already sent proof in another tab.',
  );
}

/** The contract wants a fingerprint of a reply. Nobody has to judge it, so it is always the same. */
const DISAGREE = fingerprintOf('The worker disagrees.');

/** Ends the discussion about a task that was sent back. After 3 days the contract splits its pay in half. */
export async function disputeTask(connection: Connection, payPeriod: Address, task: number, onSent: () => void) {
  const data = encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'disputeTask', args: [BigInt(task), DISAGREE] });
  await explain(
    send(connection, payPeriod, data, onSent),
    ['CannotDispute()'],
    'Your answer was not sent. The time ran out, or you already answered in another tab.',
  );
}

type TaskOf = { payPeriod: Address; worker: Address; task: number };

const review = (sending: Promise<unknown>) =>
  explain(
    sending,
    ['NotUnderReview()'],
    'Your answer was not sent. The time to answer ran out, or this task was already answered in another tab.',
  );

export async function approveTask(connection: Connection, { payPeriod, worker, task }: TaskOf, onSent: () => void) {
  const data = encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'approveTask', args: [worker, BigInt(task)] });
  await review(send(connection, payPeriod, data, onSent));
}

export async function sendBack(connection: Connection, taskOf: TaskOf, reason: Hex, onSent: () => void) {
  const args = [taskOf.worker, BigInt(taskOf.task), reason] as const;
  const data = encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'objectToTask', args });
  await review(send(connection, taskOf.payPeriod, data, onSent));
}

export async function removeWorker(connection: Connection, payPeriod: Address, worker: Address) {
  const data = encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'removeWorker', args: [worker] });
  await send(connection, payPeriod, data);
}

/** The box with the private test dollars in someone's wallet. */
export const readBalanceBox = (owner: Address) =>
  client.readContract({
    address: PRIVATE_DOLLAR,
    abi: DOLLAR_ABI,
    functionName: 'confidentialBalanceOf',
    args: [owner],
  });

/** Creates free test dollars and makes them private. If it stops halfway, the next try carries on from there. */
export async function getTestDollars(connection: Connection, onStep: (step: number, words: string) => void) {
  const { account } = connection;
  const normal = { address: NORMAL_DOLLAR, abi: DOLLAR_ABI } as const;
  const [have, allowed] = await Promise.all([
    client.readContract({ ...normal, functionName: 'balanceOf', args: [account] }),
    client.readContract({ ...normal, functionName: 'allowance', args: [account, PRIVATE_DOLLAR] }),
  ]);
  const mine = [account, DOLLARS_AT_ONCE] as const;
  if (have < DOLLARS_AT_ONCE) {
    onStep(1, 'creating free test dollars');
    await send(connection, NORMAL_DOLLAR, encodeFunctionData({ abi: DOLLAR_ABI, functionName: 'mint', args: mine }));
  }
  if (allowed < DOLLARS_AT_ONCE) {
    onStep(2, 'allowing them to become private');
    const args = [PRIVATE_DOLLAR, DOLLARS_AT_ONCE] as const;
    await send(connection, NORMAL_DOLLAR, encodeFunctionData({ abi: DOLLAR_ABI, functionName: 'approve', args }));
  }
  onStep(3, 'making them private');
  await send(connection, PRIVATE_DOLLAR, encodeFunctionData({ abi: DOLLAR_ABI, functionName: 'wrap', args: mine }));
}

/** Sends hidden test dollars into the pay period, and returns the block in which they arrived. */
export async function lockPay(connection: Connection, payPeriod: Address, { box, proof }: Hidden, onSent: () => void) {
  const args = [payPeriod, box, proof, '0x'] as const;
  const data = encodeFunctionData({ abi: DOLLAR_ABI, functionName: 'confidentialTransferAndCall', args });
  return (await send(connection, PRIVATE_DOLLAR, data, onSent)).blockNumber;
}

/** Reads from one exact block, so a server that is a little behind cannot give an older answer. */
export const readLockedBox = (address: Address, blockNumber: bigint) =>
  client.readContract({ address, abi: PAIDUP_ABI, functionName: 'lockedAmount', blockNumber });

export async function unlockPay(connection: Connection, payPeriod: Address, onSent: () => void) {
  await send(connection, payPeriod, encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'unlockFunds' }), onSent);
}

/** Pays the worker everything they earned and did not collect yet. The amount stays hidden. */
export async function collectPay(connection: Connection, payPeriod: Address, onSent: () => void) {
  await explain(
    send(connection, payPeriod, encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'collect' }), onSent),
    ['NothingToCollect()', 'AlreadyClosed()'],
    'There is nothing to collect now. You already collected it, or the pay period is closed.',
  );
}

/** Ends the pay period, and sends what is left back to the employer. */
export async function closePayPeriod(connection: Connection, payPeriod: Address, onSent: () => void) {
  await explain(
    send(connection, payPeriod, encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'close' }), onSent),
    ['AlreadyClosed()'],
    'You already closed this pay period. Open the page again to see it.',
  );
}

/** Compares the hidden numbers, and returns the box with the answer. */
export async function checkFunding(connection: Connection, payPeriod: Address) {
  const data = encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'checkFunding' });
  const { blockNumber } = await send(connection, payPeriod, data);
  return readAnswerBox(payPeriod, blockNumber);
}

export const readAnswerBox = (address: Address, blockNumber?: bigint) =>
  client.readContract({ address, abi: PAIDUP_ABI, functionName: 'funded', blockNumber });

export async function publishBadge(connection: Connection, payPeriod: Address, { yes, proof }: SignedAnswer) {
  await send(
    connection,
    payPeriod,
    encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'publishBadge', args: [yes, proof] }),
  );
}
