import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { type ViteDevServer, createServer } from 'vite';

import type * as Page from '../src/EmployerHistory.tsx';

// Node cannot read .tsx files by itself, so Vite does it, like it does for the website.
let vite: ViteDevServer;
let page: typeof Page;
before(async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  vite = await createServer({
    root,
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
  });
  page = (await vite.ssrLoadModule('/src/EmployerHistory.tsx')) as typeof Page;
});
after(() => vite.close());

type Known = Parameters<typeof Page.Record>[0]['known'];
const show = (known: Known) => renderToStaticMarkup(createElement(page.Record, { known }));
const none = { funded: 0, approved: 0, refused: 0, disputed: 0 };
const some = { funded: 2, approved: 3, refused: 0, disputed: 1 };

void it('shows the numbers, and no warning when nothing is missing', () => {
  const text = show({ history: some, unread: 0 });
  assert.match(text, /ended in a dispute<\/dt><dd>1<\/dd>/);
  assert.doesNotMatch(text, /could not read/);
});

void it('shows a warning under the numbers when a part is missing', () => {
  assert.match(show({ history: some, unread: 4 }), /ended in a dispute<\/dt><dd>1<\/dd>.*could not read 4 pay periods/);
});

void it('never says that there is no history when it could not read everything', () => {
  const text = show({ history: none, unread: 1 });
  assert.match(text, /could not read 1 pay period/);
  assert.doesNotMatch(text, /No history yet/);
  assert.doesNotMatch(show('no connection'), /No history yet/);
});

void it('says so when this employer is new', () => {
  assert.match(show({ history: none, unread: 0 }), /No history yet/);
});
