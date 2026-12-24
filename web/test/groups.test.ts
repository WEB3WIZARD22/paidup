import assert from 'node:assert/strict';
import { it } from 'node:test';

import { inGroups } from '../src/groups.ts';

void it('opens the amounts of a team of 50 in groups that Zama accepts', async () => {
  // 50 workers, the locked amount and the balance.
  const boxes = Array.from({ length: 52 }, (_, index) => index);
  const sizes: number[] = [];
  const open = async (group: number[]) => {
    sizes.push(group.length);
    // Zama's kit refuses more than this in one request.
    if (group.length * 64 > 2048) throw new Error('Cannot decrypt more than 2048 encrypted bits in a single request');
    // The first group answers last, and the order must still be right.
    if (group.includes(0)) await new Promise((resolve) => setTimeout(resolve, 20));
    return group.map((box) => BigInt(box) * 100n);
  };
  assert.deepEqual(
    await inGroups(boxes, open),
    boxes.map((box) => BigInt(box) * 100n),
  );
  assert.deepEqual(sizes, [32, 20]);

  sizes.length = 0;
  await inGroups(boxes.slice(0, 32), open);
  assert.deepEqual(sizes, [32]);
  assert.deepEqual(await inGroups([], open), []);
});

void it('gives no amounts at all when one group fails', async () => {
  const boxes = Array.from({ length: 40 }, (_, index) => index);
  const work = (group: number[]) => (group.includes(39) ? Promise.reject(new Error('no')) : Promise.resolve(group));
  await assert.rejects(inGroups(boxes, work), /no/);
});
