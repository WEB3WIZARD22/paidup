// Puts the PaidUp factory online. It creates every pay period, so this is only needed once for each version of it.
// Rehearse on this computer with `npm run factory:local`, then do it for real with `npm run factory:testnet`.
// On the testnet, it saves the factory's address in `web/src/factory.ts` for the website and the full run.
import { readFileSync, writeFileSync } from 'node:fs';

import { artifacts, network } from 'hardhat';
import { encodeDeployData, formatEther } from 'viem';

import { PAIDUP_FACTORY } from '../web/src/factory.js';
import { isSameCode } from './same-code.js';

const BNB_TESTNET = 97;
const THIS_COMPUTER = 31337;
const ADDRESS_FILE = 'web/src/factory.ts';

// The biggest contract these networks accept, in bytes.
const MAX_CONTRACT_SIZE = 24_576;

function stop(reason: string): never {
  console.error(`\nSTOPPED: ${reason}`);
  process.exit(1);
}

// Read once, so another command that rebuilds the contracts cannot change what goes online.
const { abi, bytecode, deployedBytecode } = await artifacts.readArtifact('PaidUpFactory');
const size = deployedBytecode.length / 2 - 1;
if (size > MAX_CONTRACT_SIZE) {
  stop(
    `this build of the factory is ${String(size)} bytes, but the limit is ${String(MAX_CONTRACT_SIZE)}. ` +
      'The coverage check makes builds like this. Wait until it finishes, then run this again. Nothing was spent.',
  );
}

const { viem } = await network.create();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();
if (chainId !== BNB_TESTNET && chainId !== THIS_COMPUTER) {
  stop(`network ${String(chainId)} is not BNB testnet or this computer. Test networks only.`);
}
const isTestnet = chainId === BNB_TESTNET;
const onlineCode = isTestnet ? await publicClient.getCode({ address: PAIDUP_FACTORY }) : undefined;
if (onlineCode && isSameCode(onlineCode, deployedBytecode)) {
  stop(`this factory is already online at ${PAIDUP_FACTORY}. Nothing was spent.`);
}

const [wallet] = await viem.getWalletClients();
const { address: walletAddress } = wallet.account;
const balance = await publicClient.getBalance({ address: walletAddress });
const estimate = await publicClient.estimateGas({
  account: walletAddress,
  data: encodeDeployData({ abi, bytecode }),
});
const gas = (estimate * 105n) / 100n;
const gasPrice = isTestnet ? 100_000_000n : (await publicClient.getGasPrice()) * 2n;
const fee = gas * gasPrice;
console.log(`Network: ${isTestnet ? 'BNB testnet' : 'this computer (rehearsal)'}`);
console.log(`Wallet:  ${walletAddress}`);
console.log(`Balance: ${formatEther(balance)} test BNB (this needs about ${formatEther(fee)})`);
if (balance < fee) stop('not enough test BNB. Nothing was spent.');

console.log('\nPutting the factory online');
const hash = await wallet.deployContract({ abi, bytecode, gas, gasPrice });
console.log(`   Transaction: ${hash}`);
const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations: isTestnet ? 3 : 1 });
const { contractAddress } = receipt;
if (receipt.status !== 'success' || !contractAddress) stop('the network refused the factory.');

if (isTestnet) {
  const text = readFileSync(ADDRESS_FILE, 'utf8');
  writeFileSync(ADDRESS_FILE, text.replace(PAIDUP_FACTORY, contractAddress));
  console.log(`   Factory: https://testnet.bscscan.com/address/${contractAddress}`);
  console.log(`   Its address is saved in ${ADDRESS_FILE}`);
} else {
  console.log(`   Factory: ${contractAddress}`);
}
console.log('\nDONE: the factory is online.');
