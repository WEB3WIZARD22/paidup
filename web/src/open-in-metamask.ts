// On a computer, a wallet lives inside the browser. On a phone it is an app of its own, and it can only talk to pages that
// are open in the app's own browser.

export const isPhone = (userAgent: string) => /Android|iPhone|iPad|iPod/i.test(userAgent);

/**
 * Opens the same page in the browser inside the MetaMask app. A dapp:// link goes straight from the phone to the app, so
 * the private words after the # do not pass through any website, unlike with MetaMask's https links.
 */
export const metaMaskLink = (page: string) => page.replace(/^https?:/, 'dapp:');
