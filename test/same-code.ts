import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { artifacts } from 'hardhat';

import { isSameCode } from '../scripts/same-code.js';

/** Changes one letter of the code. */
function change(code: string, place: number) {
  return code.slice(0, place) + (code[place] === '0' ? '1' : '0') + code.slice(place + 1);
}

void describe('recognising our factory', async function () {
  const { deployedBytecode: code } = await artifacts.readArtifact('PaidUpFactory');
  // Each fingerprint comes after these letters.
  const places = [...code.matchAll(/a2646970667358221220/g)].map(({ index }) => index + 20);

  void it('ignores the fingerprints of the source files, which depend on the computer', function () {
    assert.equal(places.length, 2);
    let other = code;
    for (const place of places) other = other.slice(0, place) + 'ab'.repeat(32) + other.slice(place + 64);
    assert.notEqual(other, code);
    assert.ok(isSameCode(other, code));
    assert.ok(isSameCode(code, other));
  });

  void it('notices every other difference', function () {
    const [first, last] = places;
    // The start, just around each fingerprint, the compiler version, and the end.
    for (const place of [2, first - 1, first + 64, first + 76, last - 1, last + 64, last + 76, code.length - 1]) {
      assert.ok(!isSameCode(change(code, place), code), `place ${String(place)}`);
    }
    assert.ok(!isSameCode(`${code}00`, code));
    assert.ok(!isSameCode('0x', code));
  });
});
