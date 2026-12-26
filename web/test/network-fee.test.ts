import assert from 'node:assert/strict';
import { it } from 'node:test';

import type { EIP1193Provider } from 'viem';

import { createPayPeriod } from '../src/chain.ts';

type Question = { id: number; method: string };

void it('suggests the current testnet price to the wallet', async (context) => {
  const answers: Record<string, string> = { eth_call: '0x', eth_gasPrice: '0x5f5e100', eth_chainId: '0x61' };
  const answer = ({ id, method }: Question) => ({ jsonrpc: '2.0', id, result: answers[method] });
  context.mock.method(globalThis, 'fetch', (_url: string, { body }: { body: string }) => {
    const asked = JSON.parse(body) as Question | Question[];
    return Promise.resolve(Response.json(Array.isArray(asked) ? asked.map(answer) : answer(asked)));
  });

  // This wallet writes down what it was asked, and then says no.
  const asked: unknown[] = [];
  const request = ({ method, params }: { method: string; params?: unknown[] }) => {
    if (method === 'eth_chainId') return Promise.resolve('0x61');
    asked.push(method, params?.[0]);
    return Promise.reject(Object.assign(new Error('no'), { code: 4001 }));
  };
  const app = { id: 'test', name: 'test', provider: { request } as unknown as EIP1193Provider };
  const connection = { app, account: '0x7fB1e8F7221755d10AbB0404d6F0Eb13af939742', onTestnet: true } as const;

  await assert.rejects(createPayPeriod(connection, { payday: 1, collectionTime: 1 }, () => undefined));
  assert.equal(asked[0], 'eth_sendTransaction');
  assert.equal((asked[1] as { gasPrice: string }).gasPrice, '0x5f5e100');
});
