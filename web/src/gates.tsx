// What a page needs before it can show anything: a wallet on the right network, and a genuine pay period.
import { type ReactNode, useEffect, useState } from 'react';
import type { Address } from 'viem';

import { readFeeMoney } from './chain.ts';
import { isPhone, metaMaskLink } from './open-in-metamask.ts';
import { CopyLink, Intro, useAsking } from './parts.tsx';
import type { PayPeriod } from './pay-period.ts';
import { usePayPeriod } from './use-pay-period.ts';
import { type Connection, type WalletApp, useWallet } from './use-wallet.ts';

/** BNB Chain's own list. Its first faucet asks for real BNB, but asking on Discord or Telegram does not. */
const FREE_TEST_BNB =
  'https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/#request-tbnb-via-discord-or-telegram';

/**
 * `fees` is the test BNB that someone needs for the most expensive step on this page, in the smallest unit. Wallets want
 * to see more than the step costs, so it is about twice as much.
 */
type WithWalletProps = {
  title: string;
  text: string;
  fees: bigint;
  children: (connection: Connection) => ReactNode;
};

/** Asks for a wallet first, with this title and text, and then shows the page. */
export function WithWallet({ title, text, fees, children }: WithWalletProps) {
  const { choices, connection, connect, switchToTestnet } = useWallet();
  if (!connection) {
    return (
      <Intro title={title} text={text}>
        <Connect choices={choices} connect={connect} />
      </Intro>
    );
  }
  if (!connection.onTestnet) return <WrongNetwork connection={connection} switchToTestnet={switchToTestnet} />;
  return (
    <>
      <FeeHelp key={`fees ${connection.account}`} account={connection.account} fees={fees} />
      {children(connection)}
    </>
  );
}

/** Tells people how to get free test BNB, for as long as their wallet does not have enough for the fees. */
function FeeHelp({ account, fees }: { account: Address; fees: bigint }) {
  const [money, setMoney] = useState<bigint>();
  const missing = money !== undefined && money < fees;

  useEffect(() => {
    const look = () => {
      readFeeMoney(account).then(setMoney, () => undefined);
    };
    look();
    const timer = setInterval(look, 15_000);
    return () => {
      clearInterval(timer);
    };
  }, [account]);

  if (!missing) return null;
  return (
    <section className="fee-help" role="status">
      <div className="wrap">
        <p>
          <strong>You need a little free test BNB first.</strong> It pays the small fee of each step. Ask the person who
          invited you to send you 0.001 test BNB, or{' '}
          <a href={FREE_TEST_BNB} target="_blank" rel="noreferrer">
            see other free ways to get it
          </a>
          . Never pay for it.
        </p>
        <CopyLink label="Copy my address" done="Address copied" link={account} />
      </div>
    </section>
  );
}

const GetMetaMask = ({ children }: { children: ReactNode }) => (
  <a href="https://metamask.io/download" target="_blank" rel="noreferrer">
    {children}
  </a>
);

function NoWallet() {
  if (!isPhone(navigator)) {
    return (
      <p className="meaning">
        <strong>No wallet found.</strong> <GetMetaMask>Get MetaMask</GetMetaMask> or another wallet that supports BNB
        testnet, then refresh this page. Use a wallet that holds test tokens only.
      </p>
    );
  }
  const page = window.location.href;
  return (
    <>
      <p className="meaning">On a phone or tablet, PaidUp works inside your wallet app.</p>
      <div className="form-row">
        <a className="button" href={metaMaskLink(page)}>
          Open in MetaMask
        </a>
        <CopyLink label="Copy this link" link={page} />
      </div>
      <p>
        <strong>Another wallet, or nothing opens?</strong> Copy the link and paste it in the browser inside your wallet
        app. The wallet must support BNB testnet, and hold test tokens only. No wallet yet?{' '}
        <GetMetaMask>Get MetaMask</GetMetaMask>.
      </p>
    </>
  );
}

function Connect({ choices, connect }: { choices: WalletApp[]; connect: (choice: WalletApp) => Promise<void> }) {
  const { asking, problem, ask } = useAsking();
  return (
    <>
      {choices.length === 0 ? (
        <NoWallet />
      ) : (
        <div className="form-row">
          {choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              onClick={() => {
                ask(() => connect(choice));
              }}
            >
              Connect {choice.name}
            </button>
          ))}
        </div>
      )}
      {/* The buttons keep working while a wallet is asking, because it may never answer. */}
      <p role="status">
        {asking && 'Answer in your wallet. If you see nothing there, unlock it and press the button again.'}
      </p>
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
