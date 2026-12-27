import assert from 'node:assert/strict';
import { afterEach, it, mock } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { type FunctionComponent, act, createElement } from 'react';
import {
  type Hex,
  decodeFunctionData,
  encodeFunctionResult,
  multicall3Abi,
  numberToHex,
  pad,
  parseEther,
  toFunctionSelector,
} from 'viem';

import type * as Employers from '../src/EmployerPage.tsx';
import type * as Workers from '../src/WorkerPage.tsx';
import type * as Gates from '../src/gates.tsx';
import { load, openPage } from './page.ts';

const { WithWallet } = (await load('gates.tsx')) as typeof Gates;
const { EmployerPage } = (await load('EmployerPage.tsx')) as typeof Employers;
const { WorkerPage } = (await load('WorkerPage.tsx')) as typeof Workers;

// The page looks for wallets with an event, and the pretend browser only takes its own kind.
Object.assign(globalThis, { Event: window.Event });

const ACCOUNT = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const PAY_PERIOD = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

/** The test BNB in the wallet, or `undefined` while the blockchain does not answer. */
let money: bigint | undefined;
/** Only knows how much test BNB there is, so the rest of the page says that the blockchain did not answer. */
mock.method(globalThis, 'fetch', (_url: string, { body }: { body: string }) => {
  if (money === undefined) return Promise.reject(new Error('No internet.'));
  const returnData = pad(numberToHex(money));
  // The website asks everything it wants to know at one moment in one question.
  const { id, params } = JSON.parse(body) as { id: number; params: [{ data: Hex }] };
  const { args } = decodeFunctionData({ abi: multicall3Abi, data: params[0].data });
  const isBalance = toFunctionSelector('getEthBalance(address)');
  const result = (args as readonly [readonly { callData: Hex }[]])[0].map(({ callData }) =>
    callData.startsWith(isBalance) ? { success: true, returnData } : { success: false, returnData: '0x' as const },
  );
  const answer = encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result });
  return Promise.resolve(Response.json({ jsonrpc: '2.0', id, result: answer }));
});
mock.method(console, 'warn', () => undefined);
// The website looks again every few seconds. The tests do not have to wait for that.
const { setInterval: realSetInterval } = globalThis;
mock.method(globalThis, 'setInterval', (run: () => void, time: number) => realSetInterval(run, time / 100).unref());

/** An open page keeps looking at the blockchain, so every test empties its pages again. */
const opened: ReturnType<typeof openPage>[] = [];
afterEach(async () => {
  for (const { show } of opened.splice(0)) await show(null);
});

type Wallet = { connected: boolean; onConnect: () => Promise<string[]> };

/** Opens a page with this wallet in the browser, or without any wallet. */
async function openWith(page: ReturnType<typeof createElement>, wallet?: Wallet) {
  const request = ({ method }: { method: string }) => {
    if (method === 'eth_chainId') return Promise.resolve('0x61');
    if (method === 'eth_accounts') return Promise.resolve(wallet?.connected ? [ACCOUNT] : []);
    assert.equal(method, 'eth_requestAccounts');
    return wallet?.onConnect();
  };
  Object.assign(window, { ethereum: wallet && { request } });
  const { main, show } = openPage();
  opened.push({ main, show });
  await show(page);
  const pause = () => act(() => wait(60));
  const until = async (words: RegExp) => {
    for (let tries = 0; tries < 40 && !words.test(main.textContent); tries++) await pause();
    assert.match(main.textContent, words);
  };
  const connect = () =>
    act(async () => {
      const button = [...main.querySelectorAll('button')].find(({ textContent }) => textContent.startsWith('Connect'));
      assert.ok(button);
      button.click();
      await wait(20);
    });
  return { main, pause, until, connect };
}

const ready = { connected: true, onConnect: () => Promise.resolve([ACCOUNT]) };
const inside = () =>
  createElement(WithWallet, {
    title: 'Your pay',
    text: 'Connect first.',
    fees: 1n,
    children: () => 'You are in.',
  });

/** What the most expensive step costs at 0.1 gwei. Measured with `npx hardhat test --gas-stats`. */
const PAGES: { name: string; page: () => ReturnType<typeof createElement>; dearest: bigint }[] = [
  // Creating a pay period: 2.8 million gas.
  { name: 'the list of an employer', page: () => createElement(EmployerPage), dearest: parseEther('0.00028') },
  // Offering pay with 50 tasks: 2.3 million gas.
  {
    name: 'the team of an employer',
    page: () => createElement(EmployerPage, { address: PAY_PERIOD }),
    dearest: parseEther('0.00023'),
  },
  // Collecting: up to 1.5 million gas.
  {
    name: 'the page of a worker',
    page: () => createElement(WorkerPage as FunctionComponent<{ address: string }>, { address: PAY_PERIOD }),
    dearest: parseEther('0.00015'),
  },
];

for (const { name, page, dearest } of PAGES) {
  void it(`helps someone who cannot pay for a step on ${name}, until the money is there`, async () => {
    const { main, connect, until, pause } = await openWith(page(), ready);
    const help = /You need a little free test BNB first/;
    // Wallets add up to half to the gas, to be safe, and want to see that much money.
    for (const little of [0n, dearest, (dearest * 3n) / 2n]) {
      money = little;
      if (little === 0n) await connect();
      await pause();
      await pause();
      await pause();
      await until(help);
    }
    // Whoever sends the test BNB pastes this, so it has to be the address of this wallet.
    const copied: string[] = [];
    const writeText = (text: string) => Promise.resolve(void copied.push(text));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await act(async () => {
      const button = [...main.querySelectorAll('button')].find(({ textContent }) => textContent === 'Copy my address');
      assert.ok(button);
      button.click();
      await wait(20);
    });
    assert.deepEqual(copied, [ACCOUNT]);
    assert.match(main.textContent, /Address copied/);
    assert.ok(main.querySelector('.fee-help a[href^="https://docs.bnbchain.org/"]'));
    // This is what the help tells people to ask for.
    money = parseEther('0.001');
    for (let tries = 0; tries < 40 && main.textContent.includes('You need a little free test BNB first'); tries++)
      await pause();
    assert.doesNotMatch(main.textContent, help);
  });
}

void it('gives no false alarm when the blockchain does not answer', async () => {
  money = undefined;
  const { main, connect, until, pause } = await openWith(inside(), ready);
  await connect();
  await until(/You are in/);
  await pause();
  assert.doesNotMatch(main.textContent, /test BNB/);
});

void it('goes on by itself when a wallet never answered, but is connected by now', async () => {
  const wallet = { connected: false, onConnect: () => new Promise<string[]>(() => undefined) };
  const { main, connect, until, pause } = await openWith(inside(), wallet);
  await connect();
  await until(/Answer in your wallet/);
  await pause();
  assert.doesNotMatch(main.textContent, /You are in/);
  wallet.connected = true;
  await until(/You are in/);
});

void it('says what to do when a wallet shares no address, or is not connected any more', async () => {
  const none = await openWith(inside(), { connected: false, onConnect: () => Promise.resolve([]) });
  await none.connect();
  await none.until(/Your wallet did not share an address\. Choose one in your wallet, then try again/);
  const refuse = () => Promise.reject(Object.assign(new Error('Unauthorized'), { code: 4100 }));
  const lost = await openWith(inside(), { connected: false, onConnect: refuse });
  await lost.connect();
  await lost.until(/Your wallet is not connected any more\. Refresh this page and connect it again/);
});

void it('gives a phone and an iPad the button for MetaMask, and a computer the other words', async () => {
  const mac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
  const phone = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile';
  for (const [userAgent, maxTouchPoints, mobile] of [
    [phone, 5, true],
    [mac, 5, true],
    [mac, 0, false],
  ] as const) {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent, maxTouchPoints } });
    const { main } = await openWith(inside());
    const link = main.querySelector('a.button');
    assert.equal(link?.getAttribute('href'), mobile ? 'dapp://localhost/' : undefined);
    assert.match(main.textContent, mobile ? /works inside your wallet app/ : /then refresh this page/);
  }
});
