import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { hidesSomething, visibleText } from '../src/visible-text.ts';

void describe('text that people can see', () => {
  void it('treats invisible characters as nothing', () => {
    // Zero-width space and joiners, word joiner, soft hyphen, direction marks, empty Hangul and Braille letters.
    const invisible = ['200B', '200C', '200D', '2060', '00AD', '200E', '202E', 'FEFF', '3164', '2800', '0000', 'E0041'];
    for (const code of [...invisible, '0020', '00A0', '3000']) {
      const character = String.fromCodePoint(parseInt(code, 16));
      assert.equal(visibleText(character.repeat(10)), '', `U+${code}`);
      assert.equal(visibleText(` ${character}\n${character} `), '', `U+${code} between spaces`);
    }
  });

  void it('keeps the words of every language, and emoji', () => {
    for (const words of ['Fix the link', 'Ṣe àtúnṣe rẹ̀', 'أصلح الرابط', '修正链接', '👍']) {
      assert.equal(visibleText(` ${words} `), words);
    }
  });

  void it('notices hidden messages, but not normal words and emoji', () => {
    const eye = '\u{1F441}\uFE0F\u200D\u{1F5E8}\uFE0F';
    for (const words of ['Fix it', 'نمی\u200Cخواهم', 'אבג\u200F!', '👨\u200D👩\u200D👧', eye, 'a\n\n\n\nb', '']) {
      assert.equal(hidesSomething(words), false, words);
    }
    for (const hidden of [
      'a\u200B\u200C\u200Bb',
      '\uFEFF\uFEFF\uFEFF',
      'a\u0001\u0002\u0001',
      'a\u202Eb',
      'a\u2067b',
    ]) {
      assert.equal(hidesSomething(hidden), true, JSON.stringify(hidden));
    }
  });

  void it('allows the flags of England, Scotland and Wales, and nothing else that is written like them', () => {
    const flag = (letters: string) =>
      `\u{1F3F4}${Array.from(letters, (letter) => String.fromCodePoint(0xe0000 + letter.charCodeAt(0))).join('')}\u{E007F}`;
    for (const country of ['gbeng', 'gbsct', 'gbwls']) {
      assert.equal(hidesSomething(`Post ${flag(country)}${flag(country)} news`), false, country);
      // An invisible message right behind a real flag.
      assert.equal(hidesSomething(`${flag(country)}\u200B\u200C\u200B`), true, country);
    }
    for (const hidden of ['gbabc', 'gbengpaynothing', 'paynothing']) {
      assert.equal(hidesSomething(flag(hidden)), true, hidden);
    }
    assert.equal(hidesSomething(flag('gbeng').slice(2)), true, 'without the black flag');
  });
});
