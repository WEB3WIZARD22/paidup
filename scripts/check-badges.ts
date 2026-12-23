// Go or stop check: puts the badge contract online and tests both badges with the PRD's example team.
// Rehearse on this computer with `npm run badge:local`, then run it for real with `npm run badge:testnet`.
// If a run stops halfway, run it again: it carries on with the same contract instead of paying for a new one.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { bscTestnet as zamaBscTestnet, sepolia as zamaSepolia } from '@fhevm/sdk/chains';
import { createFhevmClient, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { network } from 'hardhat';
import {
  type Address,
  type Hash,
  createPublicClient,
  formatEther,
  getContractAddress,
  http,
  isAddress,
  isAddressEqual,
  zeroHash,
} from 'viem';
import { sepolia } from 'viem/chains';

const BNB_TESTNET = 97;
const THIS_COMPUTER = 31337;
const EXPLORER = 'https://testnet.bscscan.com';

// Gas needed, with some extra to spare: for a whole check, or to carry on with an earlier contract.
const GAS_FOR_NEW = 8_000_000n;
const GAS_TO_CONTINUE = 3_000_000n;
const GAS_PER_MISSING_WORKER = 900_000n;

const BADGES = ['Not checked', 'Not enough money', 'Fully funded'];

// Placeholder wallets that nobody owns. Only their addresses are needed for this check.
const TEAM: { name: string; wallet: Address; dollars: bigint }[] = [
  { name: 'Ada', wallet: '0x0000000000000000000000000000000000ada001', dollars: 200n },
  { name: 'Tunde', wallet: '0x0000000000000000000000000000000000ada002', dollars: 300n },
  { name: 'Sam', wallet: '0x0000000000000000000000000000000000ada003', dollars: 500n },
];
const CASES = [
  { dollars: 700n, expected: 'Not enough money' },
  { dollars: 1000n, expected: 'Fully funded' },
];

function stop(reason: string): never {
  console.error(`\nSTOPPED: ${reason}`);
  process.exit(1);
}

const { fhevm, viem } = await network.create();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();
if (chainId !== BNB_TESTNET && chainId !== THIS_COMPUTER) {
  stop(`network ${String(chainId)} is not BNB testnet or this computer. Test networks only.`);
}
const isTestnet = chainId === BNB_TESTNET;
const confirmations = isTestnet ? 3 : 1;

function createTestnetEncryption() {
  setFhevmRuntimeConfig({});
  return createFhevmClient({
    publicClient,
    chain: zamaBscTestnet,
    // Zama's kit checks its encryption key against Ethereum's test network. This only reads from it.
    options: {
      keyVerification: {
        chain: zamaSepolia,
        client: createPublicClient({ chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') }),
      },
    },
  });
}
const encryption = isTestnet ? createTestnetEncryption() : fhevm.client;

const [employer] = await viem.getWalletClients();
const wallet = employer.account.address;
const balance = await publicClient.getBalance({ address: wallet });

// Remembers the contract of an unfinished run. The tmp folder never goes to GitHub.
const progressFile = `tmp/badge-check-${String(chainId)}.txt`;

async function findUnfinishedContract() {
  let address: string;
  try {
    address = readFileSync(progressFile, 'utf8').trim();
  } catch {
    return undefined;
  }
  if (!isAddress(address) || (await publicClient.getCode({ address })) === undefined) return undefined;
  const contract = await viem.getContractAt('PaidUpBadge', address);
  return isAddressEqual(await contract.read.employer(), wallet) ? contract : undefined;
}
const unfinished = await findUnfinishedContract();
const missing: typeof TEAM = [];
for (const worker of TEAM) {
  if (!unfinished || (await unfinished.read.payOf([worker.wallet])) === zeroHash) missing.push(worker);
}
const gas = unfinished ? GAS_TO_CONTINUE + GAS_PER_MISSING_WORKER * BigInt(missing.length) : GAS_FOR_NEW;
const needed = gas * (await publicClient.getGasPrice());

console.log(`Network: ${isTestnet ? 'BNB testnet' : 'this computer (rehearsal)'}`);
console.log(`Wallet:  ${wallet}`);
console.log(`Balance: ${formatEther(balance)} test BNB (this check needs about ${formatEther(needed)})`);
if (balance < needed) stop('Not enough test BNB. Nothing was spent.');

// Everything is encrypted before the first transaction, so a problem with Zama's service costs nothing.
const nonce = await publicClient.getTransactionCount({ address: wallet });
const badgeAddress = unfinished?.address ?? getContractAddress({ from: wallet, nonce: BigInt(nonce) });
const encryptDollars = (dollars: bigint) =>
  encryption.encryptValue({
    value: { type: 'uint64', value: dollars * 1_000_000n },
    contractAddress: badgeAddress,
    userAddress: wallet,
  });

console.log('\n1. Hiding the numbers');
if (isTestnet)
  console.log('   Downloading a 4.6 MB encryption file first. On slow internet this takes several minutes.');
const pays = [];
for (const worker of missing) pays.push({ ...worker, ...(await encryptDollars(worker.dollars)) });
const locks = [];
for (const lock of CASES) locks.push({ ...lock, ...(await encryptDollars(lock.dollars)) });
console.log('   Done. Nothing has been spent yet.');

console.log(`\n2. ${unfinished ? 'Carrying on with your earlier contract' : 'Putting the contract online'}`);
const badge = unfinished ?? (await viem.deployContract('PaidUpBadge', [], { confirmations }));
mkdirSync('tmp', { recursive: true });
writeFileSync(progressFile, badge.address);
if (!isAddressEqual(badge.address, badgeAddress)) {
  stop('the wallet was used by something else during this check. Please run it again.');
}
console.log(`   Contract: ${isTestnet ? `${EXPLORER}/address/` : ''}${badge.address}`);

async function finish(label: string, sending: Promise<Hash>) {
  const hash = await sending;
  const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations });
  if (receipt.status !== 'success') stop(`"${label}" failed. Transaction: ${hash}`);
  console.log(`   ${label}`);
}

console.log('\n3. Setting hidden pay');
if (pays.length < TEAM.length)
  console.log(`   Already set for ${String(TEAM.length - pays.length)} of ${String(TEAM.length)} workers`);
for (const { name, wallet: worker, encryptedValue, inputProof } of pays) {
  await finish(`${name}'s pay is set`, badge.write.setPay([worker, encryptedValue, inputProof]));
}

let allCorrect = true;
for (const [index, { dollars, expected, encryptedValue, inputProof }] of locks.entries()) {
  console.log(`\n${String(index + 4)}. Locking $${String(dollars)} against $1,000 of pay`);
  await finish('Hidden amount is set', badge.write.setLockedAmount([encryptedValue, inputProof]));
  await finish('Hidden numbers are compared', badge.write.checkFunding());

  const opened = await encryption.decryptPublicValuesWithSignatures({ encryptedValues: [await badge.read.funded()] });
  const answer = opened.clearValues[0].value === true;
  const proof = opened.checkSignaturesArgs.decryptionProof;
  await finish('Signed answer is published', badge.write.publishBadge([answer, proof]));

  const [status] = await badge.read.badge();
  const correct = BADGES[status] === expected;
  allCorrect &&= correct;
  console.log(`   Badge: ${BADGES[status]} (expected: ${expected}) ${correct ? 'PASSED' : 'FAILED'}`);
}

rmSync(progressFile, { force: true });
const spent = balance - (await publicClient.getBalance({ address: wallet }));
console.log(`\nSpent: ${formatEther(spent)} test BNB`);
console.log(allCorrect ? 'RESULT: both badges are right.' : 'RESULT: a badge was wrong.');
if (!allCorrect) process.exitCode = 1;
