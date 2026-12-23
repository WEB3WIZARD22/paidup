import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import { findWords, fingerprintOf, keepWords, privateLink, textsInLink } from '../src/words.ts';

const page = 'https://paidup.example/work/0x09dBa47Ef244524D2769e0F91e820750Ec60474a';
const hashOf = (link: string) => new URL(link).hash;

function pretendStorage(storage: Pick<Storage, 'getItem' | 'setItem'>) {
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
}

void describe('a private link', () => {
  void it('carries every text exactly, also with accents and emoji', () => {
    const texts = ['{"task":"Écrire “posts” 🎉 ₦"}', '{"words":"https://example.com/?a=1&b=2#c"}'];
    const link = privateLink(page, texts);
    assert.deepEqual(textsInLink(hashOf(link)), texts);
    assert.ok(link.startsWith(`${page}#`));
  });

  void it('uses only characters that chat apps leave alone, also at the end', () => {
    // Every length, because the end of the link depends on it.
    for (const extra of ['', 'a', 'ab', 'abc']) {
      assert.match(hashOf(privateLink(page, [`{"a":"${extra}?>~"}`, '{}'])), /^#[\w.-]*[A-Za-z0-9]$/);
    }
  });

  void it('leaves out what is empty or damaged', () => {
    for (const hash of ['', '#', '#%%%', '#_____w', '#..']) assert.deepEqual(textsInLink(hash), []);
    const good = hashOf(privateLink(page, ['hello']));
    assert.deepEqual(textsInLink(`${good}.%%%`), ['hello']);
  });
});

void describe('keeping words', () => {
  let saved: Map<string, string>;
  beforeEach(() => {
    saved = new Map();
    pretendStorage({
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => {
        saved.set(key, value);
      },
    });
  });

  void it('finds words by their fingerprint', () => {
    assert.equal(findWords(fingerprintOf('never kept')), undefined);
    assert.equal(keepWords('kept'), true);
    assert.equal(findWords(fingerprintOf('kept')), 'kept');
  });

  void it('does not trust saved words that were changed', () => {
    const fingerprint = fingerprintOf('the real words');
    saved.set(`paidup-words-${fingerprint}`, 'other words');
    assert.equal(findWords(fingerprint), undefined);
  });

  void it('says when the browser cannot save, but remembers for this visit', () => {
    const refuse = () => {
      throw new Error('Not allowed');
    };
    pretendStorage({ getItem: refuse, setItem: refuse });
    assert.equal(keepWords('only for now'), false);
    assert.equal(findWords(fingerprintOf('only for now')), 'only for now');
    assert.equal(findWords(fingerprintOf('unknown')), undefined);
  });
});
