/** Zama's service opens at most 2,048 bits in one request, and every amount has 64. */
export const MOST_AT_ONCE = 32;

/** Does this work in groups that Zama's service accepts, and gives all the results back in the same order. */
export async function inGroups<Item, Result>(items: Item[], work: (group: Item[]) => Promise<readonly Result[]>) {
  const groups: Promise<readonly Result[]>[] = [];
  for (let start = 0; start < items.length; start += MOST_AT_ONCE) {
    groups.push(work(items.slice(start, start + MOST_AT_ONCE)));
  }
  return (await Promise.all(groups)).flat();
}
