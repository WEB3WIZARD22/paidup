import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import {
  LONGEST_TEXT,
  findWords,
  fingerprintOf,
  keepWords,
  privateLink,
  rememberWords,
  textsInLink,
} from '../src/words.ts';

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

  void it('leaves out what is far too long to be real, but keeps the biggest agreement', () => {
    // 50 tasks with 3 full boxes. A quote mark takes two places, and many letters take 3 bytes.
    for (const letter of ['"', '語']) {
      const box = letter.repeat(200);
      const text = JSON.stringify(Array(50).fill({ task: box, doneWhen: box, proof: box, share: 2 }));
      assert.deepEqual(textsInLink(hashOf(privateLink(page, [text]))), [text]);
    }
    const fits = '語'.repeat(LONGEST_TEXT);
    for (const tooLong of ['a'.repeat(LONGEST_TEXT + 1), `${fits}語`, 'a'.repeat(1_000_000)]) {
      assert.deepEqual(textsInLink(hashOf(privateLink(page, [tooLong, fits, 'hello']))), [fits, 'hello']);
    }
  });

  void it('reads an agreement and a note for each of 50 tasks, and stops there', () => {
    const texts = Array.from({ length: 52 }, (_, index) => `text ${String(index)}`);
    assert.deepEqual(textsInLink(hashOf(privateLink(page, texts))), texts.slice(0, 51));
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

  void it('remembers words for this visit without saving them', () => {
    rememberWords('only seen');
    assert.equal(findWords(fingerprintOf('only seen')), 'only seen');
    assert.equal(saved.size, 0);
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
