import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';

import { TeamPage } from './TeamPage.tsx';
import { createPayPeriod, readPayPeriodsOf } from './chain.ts';
import { WithWallet } from './gates.tsx';
import {
  COLLECTION_CHOICES,
  type Draft,
  type Problems,
  checkDraft,
  dateField,
  paydayMoment,
} from './new-pay-period.ts';
import { Field, useAsking } from './parts.tsx';
import { type PayPeriod, date, duration, moment, shorten, tasksToReview, verdict } from './pay-period.ts';
import type { Connection } from './use-wallet.ts';

const DAY = 24 * 60 * 60;

/** With an address it shows the team of that pay period, and without one all of the employer's pay periods. */
export function EmployerPage({ address }: { address?: Address }) {
  useEffect(() => {
    document.title = 'Pay a team | PaidUp';
  }, []);

  return (
    <WithWallet
      title="Lock the pay first"
      text="Set up your team’s pay for a week or a month, and prove it is there before anyone starts work."
    >
      {(connection) =>
        // A different wallet is a different employer, so everything starts fresh.
        address ? (
          <TeamPage key={connection.account} address={address} connection={connection} />
        ) : (
          <Dashboard key={connection.account} connection={connection} />
        )
      }
    </WithWallet>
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
              <span className="note">{teamNews(period)}</span>
            </span>
            <span className={`badge ${look}`}>{period.closed ? 'Finished' : title}</span>
            <a href={`/employer/${period.address}`}>Open team</a>
          </li>
        );
      })}
    </ul>
  );
}

function teamNews(period: PayPeriod) {
  const { acceptedCount, workers } = period;
  const waiting = tasksToReview(period);
  if (waiting > 0)
    return waiting === 1 ? '1 task waits for your answer' : `${String(waiting)} tasks wait for your answer`;
  if (workers.length === 0) return 'No workers yet';
  return `${String(acceptedCount)} of ${String(workers.length)} workers accepted`;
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
            <strong>Your pay period is ready.</strong> <a href={`/employer/${progress.address}`}>Add your team</a>
          </>
        )}
      </p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </form>
  );
}
