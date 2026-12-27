// The Solidity compiler puts a fingerprint of the source files at the end of each contract. Windows writes line endings
// differently from Mac and Linux, so the same contract gets another fingerprint there. The code before it is the same.
// PaidUp is inside its factory, so the factory's code holds two of these fingerprints.
const SOURCE_FINGERPRINT = /(?<=a2646970667358221220)[0-9a-f]{64}(?=64736f6c6343)/g;

const withoutFingerprints = (code: string) => code.toLowerCase().replace(SOURCE_FINGERPRINT, '');

/** Whether two contracts do exactly the same, even when they were built on different kinds of computers. */
export function isSameCode(one: string, other: string): boolean {
  return withoutFingerprints(one) === withoutFingerprints(other);
}
