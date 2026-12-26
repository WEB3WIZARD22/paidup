import assert from 'node:assert/strict';
import { it, mock } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { act, createElement } from 'react';
import {
  type Hex,
  decodeFunctionData,
  encodeFunctionData,
  encodeFunctionResult,
  isAddressEqual,
  multicall3Abi,
  zeroHash,
} from 'viem';
import { bscTestnet } from 'viem/chains';

import type * as Closing from '../src/Funding.tsx';
import { PAIDUP_ABI } from '../src/contract.ts';
import type { PayPeriod } from '../src/pay-period.ts';
import type { Connection } from '../src/use-wallet.ts';
import { load, openPage } from './page.ts';

const { Funding } = (await load('Funding.tsx')) as typeof Closing;

/** The page already starts the encryption in the background. Nothing in this test is encrypted. */
class PretendWorker extends EventTarget {
  postMessage = () => undefined;
  terminate = () => undefined;
}
Object.assign(globalThis, { Worker: PretendWorker });

const EMPLOYER = '0x7fB1e8F7221755d10AbB0404d6F0Eb13af939742';
const PAY_PERIOD = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const HASH: Hex = `0x${'aa'.repeat(32)}`;
const CLOSE = encodeFunctionData({ abi: PAIDUP_ABI, functionName: 'close' });
const payday = Date.UTC(2027, 0, 29, 12) / 1000;

/** Empty boxes hold zero, so the page knows every amount without opening anything. */
function readBoxes({ to, data }: { to: Hex; data: Hex }) {
  if (!isAddressEqual(to, bscTestnet.contracts.multicall3.address)) return '0x';
  const { args } = decodeFunctionData({ abi: multicall3Abi, data });
  const result = (args as [unknown[]])[0].map(() => ({ success: true, returnData: zeroHash }));
  return encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result });
}

type Question = { id: number; method: string; params: unknown[] };
let block = 0;
function answer({ id, method, params }: Question) {
  const landed = {
    transactionHash: HASH,
    hash: HASH,
    from: EMPLOYER,
    to: PAY_PERIOD,
    input: CLOSE,
    blockNumber: '0x1',
    blockHash: zeroHash,
    transactionIndex: '0x0',
    status: '0x1',
    logs: [],
  };
  const answers: Record<string, () => unknown> = {
    eth_call: () => readBoxes(params[0] as { to: Hex; data: Hex }),
    eth_gasPrice: () => '0x5f5e100',
    eth_blockNumber: () => `0x${(++block).toString(16)}`,
    eth_getTransactionByHash: () => landed,
    eth_getTransactionReceipt: () => landed,
  };
  return { jsonrpc: '2.0', id, result: answers[method]() };
}
mock.method(globalThis, 'fetch', (_url: string, { body }: { body: string }) => {
  const asked = JSON.parse(body) as Question | Question[];
  return Promise.resolve(Response.json(Array.isArray(asked) ? asked.map(answer) : answer(asked)));
});
// The website looks for a new block every few seconds. The test does not have to wait for that.
const { setTimeout: realSetTimeout } = globalThis;
mock.method(globalThis, 'setTimeout', (run: () => void, time = 0) =>
  realSetTimeout(run, time < 10_000 ? time / 100 : time).unref(),
);

void it('names no amount after closing, because a late worker can collect just before', async () => {
  const sent: { to: Hex; data: Hex }[] = [];
  const request = ({ method, params }: { method: string; params: { to: Hex; data: Hex }[] }) => {
    if (method === 'eth_chainId') return Promise.resolve('0x61');
    assert.equal(method, 'eth_sendTransaction');
    sent.push(params[0]);
    return Promise.resolve(HASH);
  };
  const period = {
    address: PAY_PERIOD,
    employer: EMPLOYER,
    payday,
    now: payday + 1,
    started: true,
    closed: false,
    badge: 2,
    lockedBox: zeroHash,
    workers: [],
  } as unknown as PayPeriod;
  const connection = { app: { provider: { request } }, account: EMPLOYER, onTestnet: true } as unknown as Connection;
  const { main, show } = openPage();
  await show(createElement(Funding, { period, connection, refresh: () => undefined }));
  const amounts = () => [...main.querySelectorAll('dd')].map(({ textContent }) => textContent);
  const status = () => main.querySelector('[role=status]')?.textContent ?? '';
  const until = async (done: () => boolean) => {
    for (let tries = 0; tries < 200 && !done(); tries++) await act(() => wait(20));
  };

  // The page knows the amounts from before the click, so it could have named one.
  await until(() => !amounts().includes('Hidden'));
  assert.deepEqual(amounts(), ['$0', '$0', '$0']);
  const button = [...main.querySelectorAll('button')].find((one) => one.textContent === 'Close the pay period');
  assert.equal(button?.disabled, false);
  await act(async () => {
    button.click();
    await wait(20);
  });
  await until(() => status().includes('closed'));
  assert.equal(status(), 'The pay period is closed. What was left is back in your wallet.');
  assert.deepEqual(
    sent.map(({ to, data }) => [to, data]),
    [[PAY_PERIOD, CLOSE]],
  );
});
