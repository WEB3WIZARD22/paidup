import assert from 'node:assert/strict';
import { it } from 'node:test';

import { pageFor } from '../src/pasted-link.ts';

const ADDRESS = '0x09dBa47Ef244524D2769e0F91e820750Ec60474a';

void it('opens an address or a pasted link', () => {
  assert.equal(pageFor(` ${ADDRESS} `), `/pay/${ADDRESS}`);
  assert.equal(pageFor(`https://paidup.example/pay/${ADDRESS}`), `/pay/${ADDRESS}`);
  assert.equal(pageFor(`paidup.example/pay/${ADDRESS}/`), `/pay/${ADDRESS}`);
});

void it('keeps the words of a private link', () => {
  assert.equal(pageFor(`https://paidup.example/work/${ADDRESS}#aGk.b_-`), `/work/${ADDRESS}#aGk.b_-`);
  assert.equal(pageFor(`https://paidup.example/employer/${ADDRESS}#aGk.b_-`), `/employer/${ADDRESS}#aGk.b_-`);
});

void it('refuses anything else', () => {
  for (const wrong of ['', 'hello', '0x12', 'https://paidup.example/', `https://a.example/other/${ADDRESS}`]) {
    assert.equal(pageFor(wrong), undefined, wrong);
  }
  // Only the part after the website's name is used, so a link can never lead to another website.
  assert.equal(pageFor(`https://bad.example/pay/${ADDRESS}`), `/pay/${ADDRESS}`);
});
