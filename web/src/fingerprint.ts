import { type Hex, hexToBytes, keccak256 } from 'viem';

/** A place in the contract's code that holds a setting, such as the payday, so it differs in every pay period. */
export type Slot = { start: number; length: number };

/** A short code that is the same for every PaidUp contract, and different if anyone changes how the contract works. */
export function fingerprint(code: Hex, slots: readonly Slot[]): Hex {
  const bytes = hexToBytes(code);
  // The code ends with a note from the compiler, and the last two bytes say how long it is. It never runs.
  const noteLength = ((bytes.at(-2) ?? 0) << 8) | (bytes.at(-1) ?? 0);
  const body = bytes.slice(0, Math.max(0, bytes.length - noteLength - 2));
  for (const { start, length } of slots) body.fill(0, start, start + length);
  return keccak256(body);
}
