import { isAddress } from 'viem';

/**
 * The page on this website for what someone pasted: a link to a project, a private link, or only an address.
 * The website in the link does not matter, because this always stays on the website that is open now.
 */
export function pageFor(pasted: string): string | undefined {
  const text = pasted.trim();
  if (isAddress(text, { strict: false })) return `/pay/${text}`;
  const [, page, address, words = ''] = /\/(pay|work|employer)\/(0x[0-9a-f]{40})\/?(#\S*)?$/i.exec(text) ?? [];
  return page && address ? `/${page.toLowerCase()}/${address}${words}` : undefined;
}
