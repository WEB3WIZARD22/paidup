import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  type Address,
  type EIP1193Provider,
  type Hex,
  decodeFunctionData,
  encodeEventTopics,
  toFunctionSelector,
} from 'viem';

import {
  acceptOffer,
  approveTask,
  closePayPeriod,
  collectPay,
  createPayPeriod,
  declineOffer,
  disputeTask,
  removeWorker,
  sendBack,
  submitProof,
} from '../src/chain.ts';
import { FACTORY_ABI, PAIDUP_ABI } from '../src/contract.ts';
import { PAIDUP_FACTORY } from '../src/factory.ts';
import { type Connection, walletProblem } from '../src/use-wallet.ts';

const EMPLOYER: Address = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const PAY_PERIOD: Address = '0x4f2e00000000000000000000000000000000a91c';
const WORKER: Address = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
const OURS: Hex = `0x${'aa'.repeat(32)}`;
const OTHER: Hex = `0x${'bb'.repeat(32)}`;
const EMPTY: Hex = `0x${'00'.repeat(32)}`;

type Sent = { to: Address; data: Hex; gasPrice?: Hex };
type Question = { id: number; method: string; params: unknown[] };

/** A pretend blockchain that gets one block longer each time the website asks for the newest one. */
let block: number;
/** What the website asked the wallet to send. */
let asked: Sent | undefined;
/** What the wallet did with it. `replacement` is what went onto the blockchain in its place. */
let story: {
  logs?: unknown[];
  saysNo?: boolean;
  trialFails?: Hex;
  stuck?: boolean;
  status?: Hex;
  replacement?: (ours: Sent) => Sent;
};

const LANDS_IN = 3;
const FEE: Hex = '0x5f5e100';
const hex = (number: number): Hex => `0x${number.toString(16)}`;

function transaction(hash: Hex) {
  const replaced = story.replacement !== undefined;
  if (!asked || (hash === OTHER && !replaced)) return null;
  const { to, data } = hash === OTHER && story.replacement ? story.replacement(asked) : asked;
  const landed = !story.stuck && block >= LANDS_IN && (hash === OTHER || !replaced);
  const place = landed ? { blockNumber: hex(LANDS_IN), blockHash: EMPTY, transactionIndex: '0x0' } : {};
  const fee = { gas: '0x5208', gasPrice: '0x5f5e100', type: '0x0', v: '0x1b', r: '0x1', s: '0x1' };
  const none = { blockNumber: null, blockHash: null, transactionIndex: null };
  return {
    hash,
    from: EMPLOYER.toLowerCase(),
    to: to.toLowerCase(),
    input: data,
    value: '0x0',
    nonce: '0x7',
    ...fee,
    ...none,
    ...place,
  };
}

function receipt(hash: Hex) {
  const found = transaction(hash);
  if (!found?.blockNumber) return null;
  const { from, to, blockNumber, blockHash, transactionIndex } = found;
  const used = { gasUsed: '0x5208', cumulativeGasUsed: '0x5208', effectiveGasPrice: '0x5f5e100' };
  const more = {
    contractAddress: null,
    logs: story.logs ?? [],
    logsBloom: '0x',
    type: '0x0',
    status: story.status ?? '0x1',
  };
  return { transactionHash: hash, from, to, blockNumber, blockHash, transactionIndex, ...used, ...more };
}

function answer({ method, params }: Question): unknown {
  if (method === 'eth_blockNumber') return hex(++block);
  if (method === 'eth_call') return '0x';
  if (method === 'eth_gasPrice') return FEE;
  if (method === 'eth_getTransactionByHash') return transaction(params[0] as Hex);
  if (method === 'eth_getTransactionReceipt') return receipt(params[0] as Hex);
  if (method === 'eth_getBlockByNumber') {
    const landed = transaction(story.replacement ? OTHER : OURS);
    const transactions = landed?.blockNumber && Number(params[0]) === LANDS_IN ? [landed] : [];
    return { number: params[0], hash: EMPTY, timestamp: '0x1', gasLimit: '0x1', gasUsed: '0x1', transactions };
  }
  throw new Error(`The pretend blockchain does not know ${method}.`);
}

function reply(question: Question) {
  const { id, method } = question;
  if (method === 'eth_call' && story.trialFails) {
    return { jsonrpc: '2.0', id, error: { code: 3, message: 'execution reverted', data: story.trialFails } };
  }
  return { jsonrpc: '2.0', id, result: answer(question) };
}

const provider = {
  request: ({ method, params }: { method: string; params?: [Sent] }) => {
    if (method === 'eth_chainId') return Promise.resolve('0x61');
    if (method !== 'eth_sendTransaction' || !params) return Promise.reject(new Error(`No ${method} here.`));
    if (story.saysNo) return Promise.reject(Object.assign(new Error('User rejected the request.'), { code: 4001 }));
    [asked] = params;
    return Promise.resolve(OURS);
  },
} as unknown as EIP1193Provider;
const connection: Connection = {
  app: { id: 'pretend', name: 'Pretend wallet', provider },
  account: EMPLOYER,
  onTestnet: true,
};

const send = () => removeWorker(connection, PAY_PERIOD, WORKER);
const wordsAfter = (sending: Promise<void>) => sending.then(() => 'It worked.', walletProblem);

void describe('Sending something with the wallet', { timeout: 60_000 }, () => {
  const { fetch: realFetch, setTimeout: realSetTimeout } = globalThis;
  beforeEach(() => {
    block = 0;
    asked = undefined;
    story = {};
    // The website looks for a new block every few seconds. Here they come at once, so nobody has to wait.
    // It gives up after 3 minutes, and only a stuck transaction gets there.
    const hurry = (run: () => void, wait = 0) => realSetTimeout(run, wait > 5_000 && !story.stuck ? wait : wait / 100);
    globalThis.setTimeout = hurry as typeof setTimeout;
    globalThis.fetch = (_url, options) => {
      const questions = JSON.parse(options?.body as string) as Question | Question[];
      return Promise.resolve(Response.json(Array.isArray(questions) ? questions.map(reply) : reply(questions)));
    };
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realSetTimeout;
  });

  void it('works, and waits for 2 confirmations', async () => {
    await send();
    assert.equal(asked?.to.toLowerCase(), PAY_PERIOD);
    assert.equal(asked.gasPrice, FEE, 'the wallet did not get the current fee');
    assert.ok(block >= LANDS_IN + 1, `it stopped waiting at block ${String(block)}`);
  });

  void it('says so when it was cancelled in the wallet', async () => {
    story.replacement = () => ({ to: EMPLOYER, data: '0x' });
    assert.equal(await wordsAfter(send()), 'You cancelled or changed this in your wallet, so it was not sent.');
  });

  void it('says so when a different action went in its place', async () => {
    story.replacement = ({ to }) => ({ to, data: '0x12345678' });
    assert.equal(await wordsAfter(send()), 'You cancelled or changed this in your wallet, so it was not sent.');
  });

  void it('says so when it went to a different address', async () => {
    story.replacement = ({ data }) => ({ to: WORKER, data });
    assert.equal(await wordsAfter(send()), 'You cancelled or changed this in your wallet, so it was not sent.');
  });

  void it('still works when it was only sped up', async () => {
    story.replacement = (ours) => ours;
    assert.equal(await wordsAfter(send()), 'It worked.');
  });

  void it('does not say that it failed when it is only slow', async (context) => {
    const { mock } = context.mock.method(console, 'warn', () => undefined);
    story.stuck = true;
    assert.match(await wordsAfter(send()), /has not arrived yet.*can still go through.*before you try again/);
    assert.ok(asked);
    assert.match(String(mock.calls[0].arguments[1]), /Timed out/);
  });

  void it('fails when the blockchain refused it', async () => {
    story.status = '0x0';
    await assert.rejects(send(), /The blockchain refused this/);
  });

  void it('never opens the wallet for something that would fail', async () => {
    story.trialFails = '0x';
    await assert.rejects(send(), /reverted/);
    assert.equal(asked, undefined);
  });

  void it('creates a pay period in which nobody can decide a dispute', async () => {
    const topics = encodeEventTopics({
      abi: FACTORY_ABI,
      eventName: 'PayPeriodCreated',
      args: { employer: EMPLOYER, payPeriod: PAY_PERIOD },
    });
    story.logs = [{ address: PAIDUP_FACTORY, topics, data: '0x' }];
    const settings = { payday: 1_800_000_000, collectionTime: 604_800 };
    const created = await createPayPeriod(connection, settings, () => undefined);
    assert.equal(created.toLowerCase(), PAY_PERIOD);
    assert.equal(asked?.to.toLowerCase(), PAIDUP_FACTORY.toLowerCase());
    const { args } = decodeFunctionData({ abi: FACTORY_ABI, data: asked.data });
    // Written out here on purpose. Whoever has the wallet at another address would decide who gets the money.
    const nobody = '0x000000000000000000000000000000000000dEaD';
    assert.deepEqual(args, ['0xbD875FBC6048461f703691793049Da082CeF9e78', 1_800_000_000n, 604_800n, nobody]);
  });

  const seen = { payBox: OURS, agreement: OTHER, shares: [60, 40] };
  const accept = () => acceptOffer(connection, PAY_PERIOD, seen, () => undefined);
  const decline = () => declineOffer(connection, PAY_PERIOD, () => undefined);
  const whatWasSent = () => decodeFunctionData({ abi: PAIDUP_ABI, data: asked?.data ?? '0x' });

  void it('accepts exactly the pay, the words and the shares that the worker saw', async () => {
    await accept();
    assert.deepEqual(whatWasSent(), { functionName: 'accept', args: [OURS, OTHER, [60, 40]] });
    assert.equal(asked?.to.toLowerCase(), PAY_PERIOD);
  });

  void it('declines an offer', async () => {
    await decline();
    assert.equal(whatWasSent().functionName, 'decline');
    assert.equal(asked?.to.toLowerCase(), PAY_PERIOD);
  });

  void it('tells the worker when the offer changed just before the answer', async () => {
    for (const reason of ['OfferChanged()', 'NoOpenOffer()']) {
      story.trialFails = toFunctionSelector(reason);
      for (const answering of [accept, decline]) {
        assert.match(await wordsAfter(answering()), /just changed or removed this offer/, reason);
      }
    }
    story.trialFails = toFunctionSelector('PeriodStarted()');
    assert.doesNotMatch(await wordsAfter(accept()), /just changed or removed this offer/);
    assert.equal(asked, undefined);
  });

  const place = { payPeriod: PAY_PERIOD, worker: WORKER, task: 2 };
  const prove = () => submitProof(connection, PAY_PERIOD, 2, OURS, () => undefined);
  const approve = () => approveTask(connection, place, () => undefined);
  const disagree = () => disputeTask(connection, PAY_PERIOD, 2, () => undefined);
  const object = () => sendBack(connection, place, OTHER, () => undefined);

  void it('sends proof for exactly this task', async () => {
    await prove();
    assert.deepEqual(whatWasSent(), { functionName: 'submitProof', args: [2n, OURS] });
    assert.equal(asked?.to.toLowerCase(), PAY_PERIOD);
  });

  void it('approves exactly this task of this worker', async () => {
    await approve();
    assert.deepEqual(whatWasSent(), { functionName: 'approveTask', args: [WORKER, 2n] });
    assert.equal(asked?.to.toLowerCase(), PAY_PERIOD);
  });

  void it('sends exactly this task back, with the reason', async () => {
    await object();
    assert.deepEqual(whatWasSent(), { functionName: 'objectToTask', args: [WORKER, 2n, OTHER] });
    assert.equal(asked?.to.toLowerCase(), PAY_PERIOD);
  });

  void it('disagrees about exactly this task', async () => {
    await disagree();
    const { functionName, args } = whatWasSent();
    assert.equal(functionName, 'disputeTask');
    assert.equal(args[0], 2n);
    assert.notEqual(BigInt(args[1]), 0n);
    assert.equal(asked?.to.toLowerCase(), PAY_PERIOD);
  });

  void it('says so when the time ran out, or when another tab was faster', async () => {
    story.trialFails = toFunctionSelector('NotUnderReview()');
    for (const answering of [approve, object]) {
      assert.match(await wordsAfter(answering()), /answer was not sent.*time to answer ran out.*another tab/);
    }
    story.trialFails = toFunctionSelector('CannotSubmit()');
    assert.match(await wordsAfter(prove()), /proof was not sent.*time ran out.*another tab/);
    story.trialFails = toFunctionSelector('CannotDispute()');
    assert.match(await wordsAfter(disagree()), /answer was not sent.*time ran out.*another tab/);
    assert.equal(asked, undefined);
  });

  const collect = () => collectPay(connection, PAY_PERIOD, () => undefined);
  const close = () => closePayPeriod(connection, PAY_PERIOD, () => undefined);

  void it('collects and closes in exactly this pay period', async () => {
    await collect();
    assert.equal(whatWasSent().functionName, 'collect');
    assert.equal(asked?.to.toLowerCase(), PAY_PERIOD);
    await close();
    assert.equal(whatWasSent().functionName, 'close');
    assert.equal(asked.to.toLowerCase(), PAY_PERIOD);
  });

  void it('says so when another tab already collected or closed', async () => {
    story.trialFails = toFunctionSelector('NothingToCollect()');
    assert.match(await wordsAfter(collect()), /nothing to collect now/);
    story.trialFails = toFunctionSelector('AlreadyClosed()');
    assert.match(await wordsAfter(collect()), /nothing to collect now/);
    assert.match(await wordsAfter(close()), /already closed/);
    assert.equal(asked, undefined);
  });

  void it('never says that it was sent when the person says no in the wallet', async () => {
    story.saysNo = true;
    const buttons = { send, accept, decline, prove, approve, object, disagree, collect, close };
    for (const [name, press] of Object.entries(buttons)) {
      assert.equal(await wordsAfter(press()), 'You said no in your wallet, so nothing happened.', name);
    }
    assert.equal(asked, undefined);
  });
});
