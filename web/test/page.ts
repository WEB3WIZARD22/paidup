// Shows a part of the website in a pretend browser, so a test can read it and press its buttons.
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';

import { JSDOM } from 'jsdom';
import { type ReactNode, act } from 'react';
import { createServer } from 'vite';

const { window } = new JSDOM('', { url: 'http://localhost/' });
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
// This looks for a browser when it is loaded, so it has to come after the pretend one.
const { createRoot } = await import('react-dom/client');

// Node cannot read .tsx files by itself, so Vite does it, like it does for the website.
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  appType: 'custom',
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false },
});
after(() => vite.close());

export const load = (file: string) => vite.ssrLoadModule(`/src/${file}`);

/** An empty page. `show` puts something on it, and waits until nothing changes any more. */
export function openPage() {
  const main = window.document.createElement('main');
  const root = createRoot(main);
  return {
    main,
    show: (what: ReactNode) =>
      act(async () => {
        root.render(what);
        await Promise.resolve();
      }),
  };
}
