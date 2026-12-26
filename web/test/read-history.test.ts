import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  type Address,
  type Hex,
  decodeFunctionData,
  encodeFunctionResult,
  isAddressEqual,
  multicall3Abi,
  pad,
  toHex,
  zeroHash,
} from 'viem';

import { readHistory } from '../src/chain.ts';
import { FACTORY_ABI, PAIDUP_ABI } from '../src/contract.ts';
import { historyOf } from '../src/employer-history.ts';
import { PAIDUP_FACTORY } from '../src/factory.ts';
import { TaskStatus } from '../src/pay-period.ts';

const EMPLOYER: Address = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const WORKER: Address = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const SECOND_WORKER: Address = '0x90F79bf6EB2c4f870365E785982E1f101E93b906';
const WORDS: Hex = `0x${'11'.repeat(32)}`;
const addressOf = (number: number) => pad(toHex(number), { size: 20 });

/** How many pay periods the employer made. */
let made: number;
/** The ones that were fully funded, with how their only task ended. */
let funded: Map<number, number>;
/** Whether a second worker is in every pay period. That worker's only task was approved. */
let twoWorkers: boolean;
/** The ones that the pretend blockchain never tells anything about. */
let broken: Set<number>;
/** Whether it only tells which ones were funded, and nothing more. */
let onlyStarted: boolean;
/** How often the website asked. */
let requests: number;

function answer(target: Address, data: Hex): Hex {
  if (isAddressEqual(target, PAIDUP_FACTORY)) {
    const result = Array.from({ length: made }, (_, number) => addressOf(number + 1));
    return encodeFunctionResult({ abi: FACTORY_ABI, functionName: 'payPeriodsOf', result });
  }
  const number = Number(BigInt(target));
  if (broken.has(number)) throw new Error('No answer about this one.');
  let status = funded.get(number);
  const { functionName, args } = decodeFunctionData({ abi: PAIDUP_ABI, data });
  if (functionName === 'started') {
    return encodeFunctionResult({ abi: PAIDUP_ABI, functionName, result: status !== undefined });
  }
  if (onlyStarted) throw new Error('No more answers.');
  if (functionName === 'workers') {
    const result = twoWorkers ? [SECOND_WORKER, WORKER] : [WORKER];
    return encodeFunctionResult({ abi: PAIDUP_ABI, functionName, result });
  }
  assert.equal(functionName, 'tasksOf');
  if (isAddressEqual(args[0], SECOND_WORKER)) status = TaskStatus.Approved;
  const reply = status === TaskStatus.Disputed ? WORDS : zeroHash;
  const task = { share: 100, status: status ?? 0, deadline: 0n, proof: WORDS, reason: zeroHash, reply };
  return encodeFunctionResult({ abi: PAIDUP_ABI, functionName: 'tasksOf', result: [task] });
}

function reply({ id, method, params }: { id: number; method: string; params: [{ data: Hex }] }) {
  assert.equal(method, 'eth_call');
  try {
    const { args } = decodeFunctionData({ abi: multicall3Abi, data: params[0].data });
    const questions = args[0] as readonly { target: Address; callData: Hex }[];
    const result = questions.map(({ target, callData }) => ({ success: true, returnData: answer(target, callData) }));
    return {
      jsonrpc: '2.0',
      id,
      result: encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result }),
    };
  } catch (error) {
    return { jsonrpc: '2.0', id, error: { code: -32005, message: String(error) } };
  }
}

void describe('The history of an employer', { timeout: 60_000 }, () => {
  const { fetch: realFetch, setTimeout: realSetTimeout } = globalThis;
  beforeEach(() => {
    made = 1;
    funded = new Map([[1, TaskStatus.Disputed]]);
    twoWorkers = false;
    broken = new Set();
    onlyStarted = false;
    requests = 0;
    // The website waits a moment before it asks again. Here nobody has to wait.
    const hurry = (run: () => void, wait = 0) => realSetTimeout(run, wait > 5_000 ? wait : wait / 100);
    globalThis.setTimeout = hurry as typeof setTimeout;
    globalThis.fetch = (_url, options) => {
      requests += 1;
      return Promise.resolve(Response.json(reply(JSON.parse(options?.body as string) as Parameters<typeof reply>[0])));
    };
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realSetTimeout;
  });
  const read = async () => {
    const { periods, unread } = await readHistory(EMPLOYER);
    return { ...historyOf([...periods.values()]), unread: unread.length };
  };

  void it('shows a dispute behind a thousand empty pay periods, with only a few questions', async () => {
    made = 1001;
    assert.deepEqual(await read(), { funded: 1, approved: 0, refused: 0, disputed: 1, unread: 0 });
    assert.ok(requests < 20, `it asked ${String(requests)} times`);
  });

  void it('adds up every funded pay period', async () => {
    made = 100;
    funded = new Map(Array.from({ length: 60 }, (_, number) => [number + 1, TaskStatus.Approved]));
    funded.set(100, TaskStatus.Rejected);
    assert.deepEqual(await read(), { funded: 61, approved: 60, refused: 1, disputed: 0, unread: 0 });
  });

  void it('counts the tasks of every worker', async () => {
    twoWorkers = true;
    assert.deepEqual(await read(), { funded: 1, approved: 1, refused: 0, disputed: 1, unread: 0 });
  });

  void it('still shows the others when some cannot be read, and says how many are missing', async () => {
    made = 1001;
    broken = new Set([1000]);
    const { disputed, unread } = await read();
    assert.equal(disputed, 1);
    assert.ok(unread > 0 && unread < 500, `${String(unread)} are missing`);
  });

  void it('also counts a funded one that cannot be read completely', async () => {
    funded = new Map([[1, TaskStatus.Disputed]]);
    onlyStarted = true;
    assert.deepEqual(await read(), { funded: 0, approved: 0, refused: 0, disputed: 0, unread: 1 });
  });

  void it('fails when the blockchain does not even say which pay periods there are', async () => {
    globalThis.fetch = () => Promise.reject(new Error('offline'));
    await assert.rejects(read());
  });
});
