import assert from 'node:assert/strict';
import { it } from 'node:test';

import { decodeFunctionData, encodeFunctionResult, multicall3Abi, numberToHex } from 'viem';

import { isPaidUp } from '../src/chain.ts';
import { PAIDUP_FACTORY } from '../src/factory.ts';

type Question = { id: number; method: string; params: [{ data: `0x${string}` }] };

void it('believes a pay period only if our factory made it', async (context) => {
  let factorySays = false;
  const asked: string[] = [];
  const answer = ({ id, params: [{ data }] }: Question) => {
    // viem puts its questions together in one call to a helper contract.
    const { args } = decodeFunctionData({ abi: multicall3Abi, data });
    const calls = args[0] as readonly { target: string }[];
    asked.push(...calls.map(({ target }) => target.toLowerCase()));
    const returnData = numberToHex(factorySays ? 1 : 0, { size: 32 });
    const result = calls.map(() => ({ success: true, returnData }));
    return {
      jsonrpc: '2.0',
      id,
      result: encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result }),
    };
  };
  context.mock.method(globalThis, 'fetch', (_url: string, { body }: { body: string }) => {
    const questions = JSON.parse(body) as Question | Question[];
    return Promise.resolve(Response.json(Array.isArray(questions) ? questions.map(answer) : answer(questions)));
  });

  const address = '0x00000000000000000000000000000000000fa4e1';
  assert.equal(await isPaidUp(address), false);
  factorySays = true;
  assert.equal(await isPaidUp(address), true);
  assert.deepEqual(new Set(asked), new Set([PAIDUP_FACTORY.toLowerCase()]));
});
