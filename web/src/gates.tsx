// What a page needs before it can show anything: a wallet on the right network, and a genuine pay period.
import type { ReactNode } from 'react';
import type { Address } from 'viem';

import { Intro, useAsking } from './parts.tsx';
import type { PayPeriod } from './pay-period.ts';
import { usePayPeriod } from './use-pay-period.ts';
import { type Connection, type WalletApp, useWallet } from './use-wallet.ts';

type WithWalletProps = { title: string; text: string; children: (connection: Connection) => ReactNode };

/** Asks for a wallet first, with this title and text, and then shows the page. */
export function WithWallet({ title, text, children }: WithWalletProps) {
  const { choices, connection, connect, switchToTestnet } = useWallet();
  if (!connection) {
    return (
      <Intro title={title} text={text}>
        <Connect choices={choices} connect={connect} />
      </Intro>
    );
  }
  if (!connection.onTestnet) return <WrongNetwork connection={connection} switchToTestnet={switchToTestnet} />;
  return children(connection);
}

function Connect({ choices, connect }: { choices: WalletApp[]; connect: (choice: WalletApp) => Promise<void> }) {
  const { asking, problem, ask } = useAsking();
  return (
    <>
      {choices.length === 0 ? (
        <p className="meaning">
          <strong>No wallet found.</strong> Open this page in a browser that has a wallet, such as MetaMask. Use a
          wallet that holds test tokens only.
        </p>
      ) : (
        <div className="form-row">
          {choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              disabled={asking}
              onClick={() => {
                ask(() => connect(choice));
              }}
            >
              Connect {choice.name}
            </button>
          ))}
        </div>
      )}
      <p>Connecting only shows us your address. PaidUp never asks for your private key or secret words.</p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </>
  );
}

type WrongNetworkProps = { connection: Connection; switchToTestnet: (connection: Connection) => Promise<void> };

function WrongNetwork({ connection, switchToTestnet }: WrongNetworkProps) {
  const { asking, problem, ask } = useAsking();
  return (
    <Intro
      title="Switch to BNB testnet"
      text="Your wallet is on another network. PaidUp only works with free test tokens, never real money."
    >
      <button
        type="button"
        disabled={asking}
        onClick={() => {
          ask(() => switchToTestnet(connection));
        }}
      >
        Switch network
      </button>
      <p className="problem" role="alert">
        {problem}
      </p>
    </Intro>
  );
}

/** `stale` means the last refresh did not work, so the pay period may be out of date. */
export type Fresh = { period: PayPeriod; stale: boolean; refresh: () => void };

/** Reads the pay period, and only shows the page if PaidUp's factory made it. */
export function WithPayPeriod({ address, children }: { address: Address; children: (fresh: Fresh) => ReactNode }) {
  const { reading, refresh, tryAgain } = usePayPeriod(address);
  if (reading.state === 'loading') {
    return (
      <p className="wrap dashboard" role="status">
        Reading the pay period from the blockchain…
      </p>
    );
  }
  if (reading.state === 'no connection') {
    return (
      <Intro title="Could not check" text="The blockchain did not answer. Check your internet and try again.">
        <button type="button" onClick={tryAgain}>
          Try again
        </button>
      </Intro>
    );
  }
  if (reading.state === 'not PaidUp') {
    return <Intro title="Not a PaidUp contract" text="PaidUp did not create this pay period. Check the link." />;
  }
  return children({ period: reading.period, stale: reading.stale, refresh });
}
