// Test dollars have 6 decimals, so $1 is 1,000,000 of the smallest units.
import { formatUnits, parseUnits } from 'viem';

/** Reads an amount like 200, 1,000 or 99.50 as the smallest units, or `undefined` if it is unclear. */
export function readDollars(text: string) {
  const amount = text.trim().replace(/^\$\s*/, '');
  if (!/^(\d{1,9}|\d{1,3}(,\d{3}){1,2})(\.\d{1,6})?$/.test(amount)) return undefined;
  return parseUnits(amount.replaceAll(',', ''), 6);
}

/** Writes an amount like 1,000 or 99.50, so that `readDollars` reads the same amount back. */
export function writeDollars(units: bigint) {
  const [whole, cents = ''] = formatUnits(units, 6).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return cents ? `${grouped}.${cents.padEnd(2, '0')}` : grouped;
}
