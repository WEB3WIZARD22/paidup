import { isAddress, isAddressEqual, zeroAddress } from 'viem';

/** What is wrong with a typed wallet address, or `undefined` if it is fine. */
export function walletAddressProblem(text: string) {
  if (!isAddress(text, { strict: false }) || isAddressEqual(text, zeroAddress)) {
    return 'Enter a wallet address. It starts with 0x and has 40 more letters and numbers.';
  }
  // Capital letters in an address work like a spelling check.
  if (!isAddress(text)) return 'This address has a typing mistake. Copy it again.';
  return undefined;
}
