import assert from 'node:assert/strict';
import { type TestContext, it } from 'node:test';

import type { EIP1193Provider } from 'viem';

import { createPayPeriod } from '../src/chain.ts';

type Question = { id: number; method: string };

/** Tries to send something while this is the price, and returns what the wallet was asked. */
async function sendAt(price: string | undefined, context: TestContext) {
  const answers: Record<string, string | undefined> = { eth_call: '0x', eth_gasPrice: price, eth_chainId: '0x61' };
  const answer = ({ id, method }: Question) => {
    const result = answers[method];
    return { jsonrpc: '2.0', id, ...(result ? { result } : { error: { code: -32000, message: 'no price' } }) };
  };
  context.mock.method(globalThis, 'fetch', (_url: string, { body }: { body: string }) => {
    const asked = JSON.parse(body) as Question | Question[];
    return Promise.resolve(Response.json(Array.isArray(asked) ? asked.map(answer) : answer(asked)));
  });

  // This wallet writes down what it was asked, and then says no.
  const asked: { method: string; gasPrice: string | undefined }[] = [];
  const request = ({ method, params }: { method: string; params?: { gasPrice?: string }[] }) => {
    if (method === 'eth_chainId') return Promise.resolve('0x61');
    asked.push({ method, gasPrice: params?.[0]?.gasPrice });
    return Promise.reject(Object.assign(new Error('no'), { code: 4001 }));
  };
  const app = { id: 'test', name: 'test', provider: { request } as unknown as EIP1193Provider };
  const connection = { app, account: '0x7fB1e8F7221755d10AbB0404d6F0Eb13af939742', onTestnet: true } as const;
  await assert.rejects(createPayPeriod(connection, { payday: 1, collectionTime: 1 }, () => undefined));
  return asked;
}

void it('suggests the current testnet price to the wallet, whatever it is', async (context) => {
  for (const price of ['0x5f5e100', '0xb2d05e00']) {
    assert.deepEqual(await sendAt(price, context), [{ method: 'eth_sendTransaction', gasPrice: price }]);
    context.mock.reset();
  }
});

void it('sends nothing when nobody knows the price', async (context) => {
  assert.deepEqual(await sendAt(undefined, context), []);
});
