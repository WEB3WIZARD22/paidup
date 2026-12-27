import assert from 'node:assert/strict';
import { beforeEach, it, mock } from 'node:test';

import { act, createElement } from 'react';

import type * as Home from '../src/HomePage.tsx';
import { load, openPage } from './page.ts';

const { HomePage } = (await load('HomePage.tsx')) as typeof Home;
const ADDRESS = '0x09dBa47Ef244524D2769e0F91e820750Ec60474a';
const WRONG_LINK = 'That link does not lead to a project. Try it again here.';

// The pretend browser cannot go to another page or scroll, so these write down what was asked of it.
const real = globalThis.window;
const location = { hash: '', assign: mock.fn<(page: string) => void>() };
globalThis.window = new Proxy(real, {
  get: (browser, name) => (name === 'location' ? location : (Reflect.get(browser, name) as unknown)),
});
const scrolledTo: string[] = [];
real.Element.prototype.scrollIntoView = function (this: Element) {
  scrolledTo.push(this.id);
};

beforeEach(() => {
  location.hash = '';
  location.assign.mock.resetCalls();
  scrolledTo.length = 0;
});

async function frontPage(wrongLink = false) {
  const { main, show } = openPage();
  await show(createElement(HomePage, { wrongLink }));
  return main;
}

async function paste(main: HTMLElement, text: string) {
  const [box, form] = [main.querySelector('input'), main.querySelector('form')];
  assert.ok(box && form);
  await act(async () => {
    // React only notices new text that is set in the same way as a browser does it.
    Object.getOwnPropertyDescriptor(real.HTMLInputElement.prototype, 'value')?.set?.call(box, text);
    box.dispatchEvent(new real.Event('input', { bubbles: true }));
    await Promise.resolve();
  });
  await act(async () => {
    form.dispatchEvent(new real.Event('submit', { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
  return location.assign.mock.calls.map(({ arguments: [page] }) => page);
}

void it('opens the page that belongs to the pasted link', async () => {
  const privateLink = `https://paidup.example/work/${ADDRESS}#aGk.b_-`;
  assert.deepEqual(await paste(await frontPage(), privateLink), [`/work/${ADDRESS}#aGk.b_-`]);
});

void it('stays on the front page and says what to paste when the text is not a link', async () => {
  const main = await frontPage();
  assert.deepEqual(await paste(main, 'hello'), []);
  assert.match(main.textContent, /Paste the whole link you got, or an address that starts with 0x\./);
});

void it('brings people to the box after a wrong link, and says why', async () => {
  const main = await frontPage(true);
  assert.ok(main.textContent.includes(WRONG_LINK));
  assert.deepEqual(scrolledTo, ['check']);
});

void it('goes to the box for /#check', async () => {
  location.hash = '#check';
  const main = await frontPage();
  assert.deepEqual(scrolledTo, ['check']);
  assert.ok(!main.textContent.includes(WRONG_LINK));
});

void it('starts at the top without a wrong link or #check', async () => {
  await frontPage();
  assert.deepEqual(scrolledTo, []);
});

void it('shows a finished example that everybody can check', async () => {
  const link = (await frontPage()).querySelector('a.example');
  assert.ok(link);
  assert.equal(link.textContent.trim(), 'See a finished example');
  // The page of a pay period, not the private page of a worker.
  assert.match(link.getAttribute('href') ?? '', /^\/pay\/0x[0-9a-fA-F]{40}$/);
});
