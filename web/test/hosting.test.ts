import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';

import { bscTestnet } from '@fhevm/sdk/chains';

const web = new URL('../', import.meta.url);
type Rule = { source: string; headers: { key: string; value: string }[] };
const { rewrites, headers } = JSON.parse(readFileSync(new URL('vercel.json', web), 'utf8')) as {
  rewrites: { source: string }[];
  headers: Rule[];
};

/** These are only links that people press, or examples. The website never reads from them. */
const ONLY_LINKS = [
  'https://testnet.bscscan.com',
  'https://example.com',
  'https://metamask.io',
  'https://docs.bnbchain.org',
];

void describe('the hosting settings', () => {
  void it('allow every address that the website reads from', () => {
    const rules = headers[0].headers.find(({ key }) => key === 'Content-Security-Policy')?.value ?? '';
    const allowed = /connect-src ([^;]+)/.exec(rules)?.[1].split(' ') ?? [];
    const code = readdirSync(new URL('src/', web)).map((file) => readFileSync(new URL(`src/${file}`, web), 'utf8'));
    const used = new Set(code.flatMap((text) => text.match(/https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+/g) ?? []));
    used.add(new URL(bscTestnet.fhevm.relayerUrl).origin);
    for (const address of ONLY_LINKS) used.delete(address);
    assert.ok(used.size > 2);
    for (const address of used) assert.ok(allowed.includes(address), `${address} is not allowed`);
  });

  void it('open the website for page links, but not for files that are missing', () => {
    const page = new RegExp(`^${rewrites[0].source}$`);
    for (const path of ['/employer', '/employer/0x1', '/work/0x1', '/pay/0x1']) assert.match(path, page);
    assert.doesNotMatch('/assets/old.js', page);
  });

  void it('are the same on Cloudflare', () => {
    // The file has an address on its own line, and then its rules with two spaces before them.
    const rules: Rule[] = [];
    for (const line of readFileSync(new URL('public/_headers', web), 'utf8').split(/\r?\n/)) {
      const [, key, value] = /^ {2}([\w-]+): (.+)$/.exec(line) ?? [];
      if (line.startsWith('/')) rules.push({ source: line.replace('*', '(.*)'), headers: [] });
      else if (key) rules.at(-1)?.headers.push({ key, value });
      // Cloudflare ignores longer lines, and the website would lose its protection.
      assert.ok(line.length < 2000);
    }
    assert.deepEqual(rules, headers);

    const links = readFileSync(new URL('public/_redirects', web), 'utf8').split(/\r?\n/);
    const opened = links.filter((line) => line.startsWith('/')).map((line) => line.split(' '));
    assert.deepEqual(
      opened.map(([path]) => path),
      ['/employer', '/employer/*', '/work/*', '/pay/*'],
    );
    // 200 keeps the address in the browser. Any other number would send people to the home page.
    for (const [, target, status] of opened) assert.deepEqual([target, status], ['/', '200']);
    // Without this page, Cloudflare gives the home page in place of a missing file, and browsers keep that for a year.
    assert.ok(existsSync(new URL('public/404.html', web)));
  });
});
