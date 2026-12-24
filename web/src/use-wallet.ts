import { useEffect, useState } from 'react';
import { type Address, type EIP1193Events, type EIP1193Provider, getAddress, numberToHex } from 'viem';
import { bscTestnet } from 'viem/chains';

/** Some older wallets cannot tell us when something changes. */
type Provider = Pick<EIP1193Provider, 'request'> & Partial<EIP1193Events>;
export type WalletApp = { id: string; name: string; provider: Provider };
export type Connection = { app: WalletApp; account: Address; onTestnet: boolean };

type Announcement = CustomEvent<{ info: { uuid: string; name: string }; provider: EIP1193Provider }>;
declare global {
  interface WindowEventMap {
    'eip6963:announceProvider': Announcement;
  }
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

/** A problem whose message is already in simple words. */
export class PlainProblem extends Error {}

/** Says in simple words why the wallet did not do what we asked. */
export function walletProblem(error: unknown): string {
  if (error instanceof PlainProblem) return error.message;
  for (let cause = error; cause instanceof Object; cause = 'cause' in cause ? cause.cause : undefined) {
    if (!('code' in cause)) continue;
    if (cause.code === 4001) return 'You said no in your wallet, so nothing happened.';
    if (cause.code === -32002) return 'Your wallet is already asking you something. Open it and answer there.';
  }
  const text = error instanceof Error ? error.message : '';
  if (/insufficient funds/i.test(text)) return 'This wallet does not have enough test BNB for the fee.';
  return 'That did not work. Check your wallet and your internet, then try again.';
}

async function read(app: WalletApp, accounts: readonly Address[]): Promise<Connection | undefined> {
  if (accounts.length === 0) return undefined;
  const chainId = Number(await app.provider.request({ method: 'eth_chainId' }));
  return { app, account: getAddress(accounts[0]), onTestnet: chainId === bscTestnet.id };
}

/** Calls `update` when the person switches accounts or networks, until the returned function is called. */
export function follow(provider: Provider, update: () => void) {
  provider.on?.('accountsChanged', update);
  provider.on?.('chainChanged', update);
  return () => {
    provider.removeListener?.('accountsChanged', update);
    provider.removeListener?.('chainChanged', update);
  };
}

/** Finds the wallets in this browser, and follows the one the person connects. It can never see a private key. */
export function useWallet() {
  const [apps, setApps] = useState<WalletApp[]>([]);
  const [connection, setConnection] = useState<Connection>();

  useEffect(() => {
    const add = (app: WalletApp) => {
      setApps((known) => (known.some(({ id }) => id === app.id) ? known : [...known, app]));
      // A wallet that was connected before answers this without asking the person anything.
      app.provider
        .request({ method: 'eth_accounts' })
        .then((accounts) => read(app, accounts))
        .then((found) => {
          if (found) setConnection((now) => now ?? found);
        })
        .catch(() => undefined);
    };
    const hear = ({ detail: { info, provider } }: Announcement) => {
      add({ id: info.uuid, name: info.name, provider });
    };
    window.addEventListener('eip6963:announceProvider', hear);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    return () => {
      window.removeEventListener('eip6963:announceProvider', hear);
    };
  }, []);

  const app = connection?.app;
  useEffect(() => {
    if (!app) return;
    const update = () => {
      app.provider
        .request({ method: 'eth_accounts' })
        .then((accounts) => read(app, accounts))
        .then(setConnection)
        .catch(() => undefined);
    };
    return follow(app.provider, update);
  }, [app]);

  /** Older wallets do not announce themselves, but leave themselves here. */
  const older = window.ethereum;
  const choices = apps.length > 0 || !older ? apps : [{ id: 'older', name: 'your wallet', provider: older }];

  async function connect(choice: WalletApp) {
    const accounts = await choice.provider.request({ method: 'eth_requestAccounts' });
    setConnection(await read(choice, accounts));
  }

  async function switchToTestnet({ app: { provider } }: Connection) {
    const chainId = numberToHex(bscTestnet.id);
    try {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
    } catch (error) {
      // 4902 means that the wallet does not know this network yet.
      if (!(error instanceof Object && 'code' in error && error.code === 4902)) throw error;
      const { name, nativeCurrency } = bscTestnet;
      const rpcUrls = ['https://bsc-testnet-dataseed.bnbchain.org'];
      const blockExplorerUrls = ['https://testnet.bscscan.com'];
      const network = { chainId, chainName: name, nativeCurrency, rpcUrls, blockExplorerUrls };
      await provider.request({ method: 'wallet_addEthereumChain', params: [network] });
    }
  }

  return { choices, connection, connect, switchToTestnet };
}
