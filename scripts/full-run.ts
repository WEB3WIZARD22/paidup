// Runs one whole pay period with test dollars: hidden pay, the public badge, proof, a dispute, collecting and closing.
// Rehearse on this computer with `npm run full:local`, then run it for real with `npm run full:testnet`.
// If a run stops halfway, run it again: it looks at the contract and carries on from there. On the testnet it always
// pauses until payday, which is a little over 3 days later.
//
// One person plays every role. The three workers get throwaway wallets, made from a signature by the employer's wallet. Their keys are never printed or saved, because the same signature makes the same wallets again.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

import { bscTestnet as zamaBscTestnet, sepolia as zamaSepolia } from '@fhevm/sdk/chains';
import { createFhevmClient, setFhevmRuntimeConfig } from '@fhevm/sdk/viem';
import { network } from 'hardhat';
import {
  type Address,
  type Hash,
  type Hex,
  type TypedDataDefinition,
  createPublicClient,
  createWalletClient,
  custom,
  formatEther,
  getContractAddress,
  http,
  isAddress,
  isAddressEqual,
  keccak256,
  parseAbi,
  toHex,
  zeroHash,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';

import { PAIDUP_FACTORY } from '../web/src/factory.js';
import { getEncryptionFiles } from './encryption-files.js';

const BNB_TESTNET = 97;
const THIS_COMPUTER = 31337;
const EXPLORER = 'https://testnet.bscscan.com';

// The hackathon's test dollars on BNB testnet: the normal one is free to create, and wrapping it makes it private.
const NORMAL_DOLLAR = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const PRIVATE_DOLLAR = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const DOLLAR_ABI = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function wrap(address to, uint256 amount) returns (bytes32)',
]);

const MINUTE = 60n;
const DAY = 24n * 60n * MINUTE;
// The contract wants at least 3 days between Fully funded and payday, so a testnet run needs two sittings.
const TIME_TO_WORK = 3n * DAY;
const TIME_TO_PAYDAY = TIME_TO_WORK + 60n * MINUTE;
const TIME_NEEDED_TO_START = TIME_TO_WORK + 8n * MINUTE;
const LONGEST_WAIT = 30n * MINUTE;
const TIME_TO_COLLECT = 7n * DAY;

// Gas needed, with some extra to spare: for your own wallet, depending on how far the run is, and for the others.
const GAS_FOR_YOU = { new: 11_000_000n, offers: 7_500_000n, tasks: 2_500_000n };
const GAS_FOR = { Ada: 3_000_000n, Tunde: 2_600_000n, Sam: 2_800_000n };

const usd = (dollars: number) => BigInt(dollars) * 1_000_000n;
const dollars = (units: bigint) => `$${String(Number(units) / 1_000_000)}`;

// Task statuses in the contract.
const OPEN = 0;
const SUBMITTED = 1;
const OBJECTED = 2;

type Plan = 'approve' | 'dispute' | 'never done';
const TEAM = [
  { name: 'Ada', pay: usd(200), shares: [40, 40, 20], plans: ['approve', 'dispute', 'never done'] as Plan[] },
  { name: 'Tunde', pay: usd(300), shares: [100], plans: ['approve'] as Plan[] },
  { name: 'Sam', pay: usd(150), shares: [50, 50], plans: ['approve', 'approve'] as Plan[] },
] as const;
const TOTAL = usd(650);

function stop(reason: string): never {
  console.error(`\nSTOPPED: ${reason}`);
  process.exit(1);
}

const { fhevm, networkHelpers, viem } = await network.create();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();
if (chainId !== BNB_TESTNET && chainId !== THIS_COMPUTER) {
  stop(`network ${String(chainId)} is not BNB testnet or this computer. Test networks only.`);
}
const isTestnet = chainId === BNB_TESTNET;
const confirmations = isTestnet ? 3 : 1;
const gasPrice = isTestnet ? 100_000_000n : (await publicClient.getGasPrice()) * 2n;
const link = (address: Address) => (isTestnet ? `${EXPLORER}/address/${address}` : address);
const chainTime = async () => (await publicClient.getBlock()).timestamp;

async function getFactory() {
  if (!isTestnet) return viem.deployContract('PaidUpFactory');
  return viem.getContractAt('PaidUpFactory', PAIDUP_FACTORY);
}
const factory = await getFactory();

async function createTestnetEncryption() {
  console.log('Getting the encryption files. The first time is a 4.6 MB download, which can take several minutes.');
  const fheEncryptionKey = await getEncryptionFiles(zamaBscTestnet.fhevm.relayerUrl, BNB_TESTNET);
  // Without background workers, because they keep the window busy after the run has ended.
  setFhevmRuntimeConfig({ singleThread: true });
  return createFhevmClient({
    publicClient,
    chain: zamaBscTestnet,
    // Zama's kit checks its encryption key against Ethereum's test network. This only reads from it.
    options: {
      fheEncryptionKey,
      keyVerification: {
        chain: zamaSepolia,
        client: createPublicClient({ chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') }),
      },
    },
  });
}
const encryption = isTestnet ? await createTestnetEncryption() : fhevm.client;

const [employer] = await viem.getWalletClients();
const employerAddress = employer.account.address;
const startBalance = await publicClient.getBalance({ address: employerAddress });

async function finish(label: string, sending: Promise<Hash>) {
  const hash = await sending;
  const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations });
  if (receipt.status !== 'success') stop(`"${label}" failed. Transaction: ${hash}`);
  console.log(`   ${label}`);
  return receipt;
}

// Remembers the contract of an unfinished run. The tmp folder never goes to GitHub.
const progressFile = `tmp/full-run-${String(chainId)}.txt`;

async function findUnfinishedContract() {
  let address: string;
  try {
    address = readFileSync(progressFile, 'utf8').trim();
  } catch {
    return undefined;
  }
  if (!isAddress(address) || (await publicClient.getCode({ address })) === undefined) return undefined;
  const contract = await viem.getContractAt('PaidUp', address);
  if (!isAddressEqual(await contract.read.employer(), employerAddress)) return undefined;

  const started = await contract.read.started();
  if (started || (await contract.read.payday()) > (await chainTime()) + TIME_NEEDED_TO_START) return contract;

  console.log('An earlier run did not start before its payday, so this run begins again.');
  if ((await contract.read.lockedAmount()) !== zeroHash) {
    await finish('The earlier test dollars are back in your wallet', contract.write.unlockFunds());
  }
  return undefined;
}
const unfinished = await findUnfinishedContract();

async function getToken() {
  if (isTestnet) return viem.getContractAt('TestDollar', PRIVATE_DOLLAR);
  if (unfinished) return viem.getContractAt('TestDollar', await unfinished.read.token());
  return viem.deployContract('TestDollar');
}
const token = await getToken();

// The factory's next pay period always gets this address, so the pay can be hidden for it in advance.
const nonce = await publicClient.getTransactionCount({ address: factory.address });
const paidUpAddress = unfinished?.address ?? getContractAddress({ from: factory.address, nonce: BigInt(nonce) });

async function throwawayWallet(role: string) {
  const message = `PaidUp test run: make the throwaway wallet for ${role}.\nContract: ${paidUpAddress}`;
  const account = privateKeyToAccount(keccak256(await employer.signMessage({ message })));
  return createWalletClient({ account, chain: publicClient.chain, transport: custom(publicClient) });
}
const ada = await throwawayWallet('Ada');
const tunde = await throwawayWallet('Tunde');
const sam = await throwawayWallet('Sam');
type Helper = typeof ada;
const team = [
  { ...TEAM[0], wallet: ada },
  { ...TEAM[1], wallet: tunde },
  { ...TEAM[2], wallet: sam },
];

const fees = [
  { name: 'Ada', wallet: ada, gas: GAS_FOR.Ada },
  { name: 'Tunde', wallet: tunde, gas: GAS_FOR.Tunde },
  { name: 'Sam', wallet: sam, gas: GAS_FOR.Sam },
];
const missingFee = async ({ wallet, gas }: (typeof fees)[number]) =>
  gas * gasPrice - (await publicClient.getBalance({ address: wallet.account.address }));

const alreadyStarted = unfinished !== undefined && (await unfinished.read.started());
const stage = unfinished ? (alreadyStarted ? 'tasks' : 'offers') : 'new';
let needed = GAS_FOR_YOU[stage] * gasPrice;
if (!(await unfinished?.read.closed())) {
  for (const fee of fees) {
    const missing = await missingFee(fee);
    if (missing > 0n) needed += missing;
  }
}
console.log(`Network: ${isTestnet ? 'BNB testnet' : 'this computer (rehearsal)'}`);
console.log(`Wallet:  ${employerAddress}`);
console.log(`Balance: ${formatEther(startBalance)} test BNB (this run needs about ${formatEther(needed)})`);
if (startBalance < needed) stop('Not enough test BNB. Nothing was spent.');

// Everything is encrypted before the contract goes online, so a problem with Zama's service costs almost nothing.
console.log('\n1. Hiding the pay amounts');
const hide = (value: bigint, contractAddress: Address) =>
  encryption.encryptValue({ value: { type: 'uint64', value }, contractAddress, userAddress: employerAddress });

const offers = [];
for (const member of team) {
  const offered = unfinished && (await unfinished.read.offerOf([member.wallet.account.address])).status !== 0;
  if (!offered) offers.push({ ...member, ...(await hide(member.pay, paidUpAddress)) });
}
const isLocked = async () => unfinished !== undefined && (await unfinished.read.lockedAmount()) !== zeroHash;
const hiddenLock = alreadyStarted || (await isLocked()) ? undefined : await hide(TOTAL, token.address);
console.log('   Done');

console.log(`\n2. ${unfinished ? 'Carrying on with the earlier contract' : 'Putting the contract online'}`);
// Saved first, so even a run that stops while the contract is going online can carry on.
mkdirSync('tmp', { recursive: true });
writeFileSync(progressFile, paidUpAddress);
if (!unfinished) {
  await finish(
    'The factory created the pay period',
    factory.write.createPayPeriod([token.address, (await chainTime()) + TIME_TO_PAYDAY, TIME_TO_COLLECT]),
  );
  // Someone else could have used the factory in between, and then this address is theirs.
  const made = await factory.read.payPeriodsOf([employerAddress]);
  if (!made.some((address) => isAddressEqual(address, paidUpAddress))) {
    stop('someone else used the factory at the same moment. Please run this again.');
  }
}
const paidUp = await viem.getContractAt('PaidUp', paidUpAddress);
console.log(`   Contract: ${link(paidUp.address)}`);
const payday = await paidUp.read.payday();

const as = (wallet: Helper) => viem.getContractAt('PaidUp', paidUp.address, { client: { wallet } });

/** Lets a wallet open one of its own hidden numbers. */
async function open(hidden: Hex, contractAddress: Address, user: Helper | typeof employer) {
  if (hidden === zeroHash) return 0n;
  const { account } = user;
  // A throwaway wallet signs by itself. The network does not know its key.
  const signer =
    account.type === 'local' ? { signTypedData: (data: TypedDataDefinition) => account.signTypedData(data) } : user;
  const transportKeyPair = await encryption.generateTransportKeyPair();
  const signedPermit = await encryption.signLegacyDecryptionPermit({
    contractAddresses: [contractAddress],
    startTimestamp: Math.floor(Date.now() / 1000) - 300,
    // A rehearsal jumps days ahead, but the clock of this computer does not, so its permission has to last longer.
    durationSeconds: Number(isTestnet ? DAY : 30n * DAY),
    signerAddress: account.address,
    signer,
    transportKeyPair,
  });
  const [opened] = await encryption.decryptValues({
    encryptedValues: [hidden],
    contractAddress,
    transportKeyPair,
    signedPermit,
  });
  return BigInt(opened.value);
}

const results: boolean[] = [];
function check(label: string, correct: boolean) {
  results.push(correct);
  console.log(`   ${correct ? 'PASSED' : 'FAILED'}: ${label}`);
}
if (isTestnet || !unfinished) {
  check('The factory recognises this pay period', await factory.read.isPayPeriod([paidUp.address]));
}
async function checkCannotOpen(who: string, hidden: Hex, user: Helper) {
  let refused = false;
  try {
    await open(hidden, paidUp.address, user);
  } catch (error) {
    // Any other problem, such as lost internet, must not count as a refusal.
    if (!(error instanceof Error) || error.name !== 'AclUserDecryptionError') throw error;
    refused = true;
  }
  check(`${who} cannot open Ada's pay`, refused);
}

if (!(await paidUp.read.closed())) {
  console.log('\n3. Giving the throwaway wallets a little test BNB for fees');
  for (const fee of fees) {
    const value = await missingFee(fee);
    if (value <= 0n) continue;
    await finish(`${fee.name} is ready`, employer.sendTransaction({ to: fee.wallet.account.address, value }));
  }
}

if (!(await paidUp.read.started())) {
  console.log('\n4. Offering hidden pay');
  for (const { name, shares, wallet, encryptedValue, inputProof } of offers) {
    const agreement = keccak256(toHex(`Test agreement for ${name} ${generatePrivateKey()}`));
    const args = [wallet.account.address, agreement, shares, encryptedValue, inputProof] as const;
    await finish(`${name} has an offer`, paidUp.write.offerPay(args));
  }
  for (const { name, pay, shares, wallet } of team) {
    const offer = await paidUp.read.offerOf([wallet.account.address]);
    if (offer.status !== 1) continue;
    const seen = await open(offer.pay, paidUp.address, wallet);
    if (seen !== pay) stop(`${name} was offered ${dollars(seen)} instead of ${dollars(pay)}.`);
    const contract = await as(wallet);
    await finish(
      `${name} opened their own pay and accepted it`,
      contract.write.accept([offer.pay, offer.agreement, shares], { gasPrice }),
    );
  }

  console.log('\n5. Locking private test dollars');
  if (hiddenLock) {
    const have = await open(await token.read.confidentialBalanceOf([employerAddress]), token.address, employer);
    if (have < TOTAL) {
      const amount = TOTAL - have;
      if (isTestnet) {
        const normal = { address: NORMAL_DOLLAR, abi: DOLLAR_ABI } as const;
        const args = [employerAddress, amount] as const;
        await finish('Free test dollars created', employer.writeContract({ ...normal, functionName: 'mint', args }));
        await finish(
          'Private version allowed to take them',
          employer.writeContract({ ...normal, functionName: 'approve', args: [PRIVATE_DOLLAR, amount] }),
        );
        await finish(
          'Test dollars made private',
          employer.writeContract({ address: PRIVATE_DOLLAR, abi: DOLLAR_ABI, functionName: 'wrap', args }),
        );
      } else {
        await finish('Pretend dollars created', token.write.mint([employerAddress, amount]));
      }
    }
    await finish(
      'Private test dollars sent to the contract',
      token.write.confidentialTransferAndCall([paidUp.address, hiddenLock.encryptedValue, hiddenLock.inputProof, '0x']),
    );
  }
  const arrived = await open(await paidUp.read.lockedAmount(), paidUp.address, employer);
  check(`${dollars(TOTAL)} really arrived`, arrived === TOTAL);

  console.log('\n6. Checking the public badge');
  if ((await paidUp.read.funded()) === zeroHash) {
    await finish('Hidden numbers are compared', paidUp.write.checkFunding());
  }
  const answer = await encryption.decryptPublicValuesWithSignatures({ encryptedValues: [await paidUp.read.funded()] });
  await finish(
    'Signed answer is published',
    paidUp.write.publishBadge([answer.clearValues[0].value === true, answer.checkSignaturesArgs.decryptionProof]),
  );
}
const [badge] = await paidUp.read.badge();
check('The badge says Fully funded', badge === 2);
if (badge !== 2) stop('the pay is not fully funded, so the work cannot start.');

const { pay: adaPay } = await paidUp.read.offerOf([ada.account.address]);
check('The employer can open Ada’s pay', (await open(adaPay, paidUp.address, employer)) === usd(200));
await checkCannotOpen('Tunde', adaPay, tunde);
await checkCannotOpen('Sam', adaPay, sam);

console.log('\n7. Doing the tasks');
const fingerprint = (text: string) => keccak256(toHex(`${text} ${generatePrivateKey()}`));
for (const { name, plans, wallet } of team) {
  const { address } = wallet.account;
  const worker = await as(wallet);
  for (const [index, plan] of plans.entries()) {
    const task = `${name}'s task ${String(index + 1)}`;
    const id = BigInt(index);
    // Each time around does the next step for this task, until there is nothing left to do.
    for (;;) {
      const { status } = (await paidUp.read.tasksOf([address]))[index];
      if (status === OPEN && plan !== 'never done') {
        await finish(`${task}: proof sent`, worker.write.submitProof([id, fingerprint('Proof')], { gasPrice }));
      } else if (status === SUBMITTED && plan === 'approve') {
        await finish(`${task}: approved by the employer`, paidUp.write.approveTask([address, id]));
      } else if (status === SUBMITTED) {
        await finish(`${task}: employer objects`, paidUp.write.objectToTask([address, id, fingerprint('Reason')]));
      } else if (status === OBJECTED) {
        await finish(`${task}: worker disagrees, so it is split in half`, worker.write.disputeTask([id], { gasPrice }));
      } else {
        break;
      }
    }
  }
}

console.log('\n8. Collecting pay, without waiting for payday');
let paidOut = 0n;
for (const { name, pay, wallet } of team) {
  const { address } = wallet.account;
  const earned = await paidUp.read.earnedBasisPoints([address]);
  if ((await paidUp.read.collectedBasisPoints([address])) !== earned) {
    const worker = await as(wallet);
    await finish(`${name} collected`, worker.write.collect({ gasPrice }));
  }
  const expected = (pay * earned) / 10_000n;
  paidOut += expected;
  const received = await open(await token.read.confidentialBalanceOf([address]), token.address, wallet);
  check(
    `${name} earned ${String(Number(earned) / 100)}% of ${dollars(pay)} and received ${dollars(received)}`,
    received === expected,
  );
}

console.log('\n9. Waiting for payday, because one task was never done');
if (isTestnet) {
  if (payday - (await chainTime()) > LONGEST_WAIT) {
    const passed = results.filter(Boolean).length;
    console.log(`   Payday is ${new Date(Number(payday) * 1000).toUTCString()}.`);
    console.log(`   So far ${String(passed)} of ${String(results.length)} checks passed.`);
    console.log('\nPAUSED: run the same command again after payday, and it carries on from here.');
    process.exit(passed === results.length ? 0 : 1);
  }
  for (let now = await chainTime(); now <= payday; now = await chainTime()) {
    console.log(`   About ${String((payday - now) / MINUTE + 1n)} minutes left. Keep this window open.`);
    await sleep(Number(payday - now < MINUTE ? payday - now + 2n : MINUTE) * 1000);
  }
} else if ((await chainTime()) <= payday) {
  await networkHelpers.time.increaseTo(payday + 1n);
}
console.log('   It is payday');

console.log('\n10. Closing the pay period');
if (!(await paidUp.read.closed())) {
  const left = await open(await paidUp.read.lockedAmount(), paidUp.address, employer);
  check(`${dollars(left)} is left for the employer`, left === TOTAL - paidOut);
  await finish('Leftovers returned to the employer', paidUp.write.close());
}
check('The pay period is closed', (await paidUp.read.closed()) && (await paidUp.read.lockedAmount()) === zeroHash);

const sendingFee = 21_000n * gasPrice;
for (const wallet of [ada, tunde, sam]) {
  const left = (await publicClient.getBalance({ address: wallet.account.address })) - sendingFee;
  if (left <= 0n) continue;
  const hash = await wallet.sendTransaction({ to: employerAddress, value: left, gas: 21_000n, gasPrice });
  await publicClient.waitForTransactionReceipt({ hash, confirmations });
}
console.log('   Unused test BNB returned to your wallet');

rmSync(progressFile, { force: true });
const endBalance = await publicClient.getBalance({ address: employerAddress });
console.log(`\nYour balance now: ${formatEther(endBalance)} test BNB`);
const passed = results.filter(Boolean).length;
console.log(`RESULT: ${String(passed)} of ${String(results.length)} checks passed.`);
if (passed !== results.length) process.exitCode = 1;
