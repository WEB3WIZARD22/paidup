import assert from 'node:assert/strict';
import { it } from 'node:test';

import { isPhone, metaMaskLink } from '../src/open-in-metamask.ts';

void it('opens the same page in MetaMask, with its private words', () => {
  assert.equal(metaMaskLink('https://paidup.example/employer'), 'dapp://paidup.example/employer');
  assert.equal(
    metaMaskLink('https://paidup.example/work/0x1#aHR0cHM6.b_-'),
    'dapp://paidup.example/work/0x1#aHR0cHM6.b_-',
  );
});

void it('knows a phone from a computer', () => {
  for (const phone of [
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  ]) {
    assert.equal(isPhone({ userAgent: phone, maxTouchPoints: 5 }), true);
  }
  for (const computer of [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  ]) {
    assert.equal(isPhone({ userAgent: computer, maxTouchPoints: 0 }), false);
  }
});

void it('knows an iPad from a Mac, and a computer with a touch screen from a phone', () => {
  const safari =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
  assert.equal(isPhone({ userAgent: safari, maxTouchPoints: 5 }), true);
  assert.equal(isPhone({ userAgent: safari, maxTouchPoints: 0 }), false);
  const windows =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  assert.equal(isPhone({ userAgent: windows, maxTouchPoints: 10 }), false);
});
