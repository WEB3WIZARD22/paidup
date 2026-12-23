import { type ReactNode, type SubmitEvent, useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';

import { createPayPeriod, readPayPeriodsOf } from './chain.ts';
import {
  COLLECTION_CHOICES,
  type Draft,
  type Problems,
  checkDraft,
  dateField,
  paydayMoment,
} from './new-pay-period.ts';
import { type PayPeriod, date, duration, moment, shorten, verdict } from './pay-period.ts';
import { type Connection, type WalletApp, useWallet, walletProblem } from './use-wallet.ts';

const DAY = 24 * 60 * 60;

export function EmployerPage() {
  const { choices, connection, connect, switchToTestnet } = useWallet();
  useEffect(() => {
    document.title = 'Pay a team | PaidUp';
  }, []);

  if (!connection) return <Connect choices={choices} connect={connect} />;
  if (!connection.onTestnet) return <WrongNetwork connection={connection} switchToTestnet={switchToTestnet} />;
  // A different wallet is a different employer, so everything starts fresh.
  return <Dashboard key={connection.account} connection={connection} />;
}

/** Runs something that needs the wallet, and shows what went wrong if it fails. */
function useAsking() {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const ask = (work: () => Promise<void>) => {
    setAsking(true);
    setProblem('');
    work()
      .catch((error: unknown) => {
        console.warn('The wallet did not do this', error);
        setProblem(walletProblem(error));
      })
      .finally(() => {
        setAsking(false);
      });
  };
  return { asking, problem, ask };
}

function Intro({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="hero funded home">
      <div className="wrap hero-words">
        <h1>{title}</h1>
        <p className="meaning">{text}</p>
        {children}
      </div>
    </section>
  );
}

function Connect({ choices, connect }: { choices: WalletApp[]; connect: (choice: WalletApp) => Promise<void> }) {
  const { asking, problem, ask } = useAsking();
  return (
    <Intro
      title="Lock the pay first"
      text="Set up your team’s pay for a week or a month, and prove it is there before anyone starts work."
    >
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
    </Intro>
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

type List = { state: 'loading' } | { state: 'no connection' } | { state: 'ready'; periods: PayPeriod[] };

function Dashboard({ connection }: { connection: Connection }) {
  const { account } = connection;
  const [list, setList] = useState<List>({ state: 'loading' });

  const refresh = useCallback(async () => {
    try {
      setList({ state: 'ready', periods: await readPayPeriodsOf(account) });
    } catch (error) {
      console.warn('Could not read the blockchain', error);
      setList((last) => (last.state === 'ready' ? last : { state: 'no connection' }));
    }
  }, [account]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="wrap dashboard">
      <div>
        <h1>Your pay periods</h1>
        <p className="lead">
          Connected as {shorten(account)}. One pay period covers one team for a week, a month or any time you choose.
        </p>
        <PayPeriods list={list} refresh={refresh} />
      </div>
      <CreateForm connection={connection} onCreated={refresh} />
    </div>
  );
}

function PayPeriods({ list, refresh }: { list: List; refresh: () => Promise<void> }) {
  if (list.state === 'loading') return <p role="status">Reading your pay periods from the blockchain…</p>;
  if (list.state === 'no connection') {
    return (
      <div role="alert">
        <p className="lead">The blockchain did not answer. Check your internet and try again.</p>
        <button type="button" className="plain" onClick={() => void refresh()}>
          Try again
        </button>
      </div>
    );
  }
  if (list.periods.length === 0) return <p>You have none yet. Create your first one here.</p>;
  return (
    <ul className="periods">
      {list.periods.map((period) => {
        const { look, title } = verdict(period);
        return (
          <li key={period.address}>
            <span>
              <strong>Payday {date(period.payday)}</strong>
              <span className="note">
                {period.workers.length === 0
                  ? 'No workers yet'
                  : `${String(period.acceptedCount)} of ${String(period.workers.length)} workers accepted`}
              </span>
            </span>
            <span className={`badge ${look}`}>{period.closed ? 'Finished' : title}</span>
            <a href={`/pay/${period.address}`}>Public page</a>
          </li>
        );
      })}
    </ul>
  );
}

type Progress = { step: 'idle' } | { step: 'asking' } | { step: 'sent' } | { step: 'done'; address: Address };

function CreateForm({ connection, onCreated }: { connection: Connection; onCreated: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>({ payday: '', collectionDays: 28, neutralPerson: '' });
  const [problems, setProblems] = useState<Problems>({});
  const [progress, setProgress] = useState<Progress>({ step: 'idle' });
  const { asking, problem, ask } = useAsking();
  const [now] = useState(() => Math.floor(Date.now() / 1000));

  const change = (part: Partial<Draft>) => {
    setDraft({ ...draft, ...part });
    setProblems({});
  };

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const checked = checkDraft(draft, connection.account, Math.floor(Date.now() / 1000));
    setProblems(checked.problems);
    const { settings } = checked;
    if (!settings) return;
    ask(async () => {
      setProgress({ step: 'asking' });
      try {
        const address = await createPayPeriod(connection, settings, () => {
          setProgress({ step: 'sent' });
        });
        setProgress({ step: 'done', address });
        setDraft({ ...draft, payday: '' });
      } catch (error) {
        setProgress({ step: 'idle' });
        throw error;
      }
      await onCreated();
    });
  }

  const payday = paydayMoment(draft.payday);
  return (
    <form className="panel" onSubmit={submit} noValidate>
      <h2>New pay period</h2>
      <Field
        id="payday"
        label="Payday"
        problem={problems.payday}
        note="The last day to send proof of work, and the first day to collect pay."
      >
        <input
          type="date"
          id="payday"
          value={draft.payday}
          min={dateField(now + DAY)}
          max={dateField(now + 364 * DAY)}
          disabled={asking}
          aria-invalid={problems.payday !== undefined}
          aria-describedby="payday-note"
          onChange={(event) => {
            change({ payday: event.target.value });
          }}
        />
      </Field>
      <Field
        id="collection"
        label="Time workers have to collect"
        note={
          payday === undefined
            ? 'After this, you can take back pay that nobody collected.'
            : `Pay can be collected from ${moment(payday)} until ${date(payday + draft.collectionDays * DAY)}, or longer if a task is settled late.`
        }
      >
        <select
          id="collection"
          value={draft.collectionDays}
          disabled={asking}
          aria-describedby="collection-note"
          onChange={(event) => {
            change({ collectionDays: Number(event.target.value) });
          }}
        >
          {COLLECTION_CHOICES.map((days) => (
            <option key={days} value={days}>
              {days === 365 ? '1 year' : duration(days * DAY)}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id="neutral"
        label="Neutral person’s wallet"
        problem={problems.neutralPerson}
        note="Someone both sides trust. They settle one disputed task at a time, and never see pay."
      >
        <input
          id="neutral"
          placeholder="0x"
          autoComplete="off"
          spellCheck={false}
          value={draft.neutralPerson}
          disabled={asking}
          aria-invalid={problems.neutralPerson !== undefined}
          aria-describedby="neutral-note"
          onChange={(event) => {
            change({ neutralPerson: event.target.value });
          }}
        />
      </Field>
      <p>
        <strong>Check these well.</strong> They cannot be changed later, because your workers will rely on them.
      </p>
      <button type="submit" className="main-button" disabled={asking}>
        Create pay period
      </button>
      <p role="status">
        {progress.step === 'asking' && 'Your wallet will ask you to confirm. It costs a small fee in test BNB.'}
        {progress.step === 'sent' && 'Sent. Waiting for the blockchain, usually a few seconds…'}
        {progress.step === 'done' && (
          <>
            <strong>Your pay period is ready.</strong> <a href={`/pay/${progress.address}`}>See its public page</a>
          </>
        )}
      </p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </form>
  );
}

type FieldProps = { id: string; label: string; note: string; problem?: string; children: ReactNode };

function Field({ id, label, note, problem, children }: FieldProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      <p id={`${id}-note`} className={problem ? 'problem' : 'note'}>
        {problem ?? note}
      </p>
    </div>
  );
}
