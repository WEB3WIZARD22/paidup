import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';

import { Badge, TaskStatus } from '../src/pay-period.ts';
import { OfferStatus } from '../src/your-offer.ts';

const contract = readFileSync(new URL('../../contracts/PaidUp.sol', import.meta.url), 'utf8');

/** The names and numbers of a list in the contract, such as `enum Badge { NotChecked, FullyFunded }`. */
function numbersOf(list: string) {
  const [, body = ''] = new RegExp(`enum ${list} \\{([^}]*)\\}`).exec(contract) ?? [];
  const names = body.replace(/\/\/.*/g, '').match(/\w+/g) ?? [];
  return Object.fromEntries(names.map((name, number) => [name, number]));
}

// The blockchain only sends numbers. With two of them swapped, a worker whose task is approved would read that it is not paid.
void it('means the same as the contract with every number', () => {
  assert.deepEqual(numbersOf('TaskStatus'), TaskStatus);
  assert.deepEqual(numbersOf('OfferStatus'), OfferStatus);
  assert.deepEqual(numbersOf('Badge'), Badge);
});
