import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { visibleText } from '../src/visible-text.ts';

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
});
