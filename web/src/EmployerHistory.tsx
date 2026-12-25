import { useEffect, useState } from 'react';
import type { Address } from 'viem';

import { readPayPeriodsOf } from './chain.ts';
import { type History, historyOf } from './employer-history.ts';
import type { PayPeriod } from './pay-period.ts';

/** How this employer treated workers before, read from the blockchain. */
export function EmployerHistory({ period }: { period: PayPeriod }) {
  const { employer } = period;
  // When a task on this page is settled, these numbers change too, so they are read again.
  const settledHere = JSON.stringify(historyOf([period]));
  const [history, setHistory] = useState<History | 'loading' | 'no connection'>('loading');
  useEffect(() => {
    let left = false;
    readPayPeriodsOf(employer as Address).then(
      (periods) => {
        if (!left) setHistory(historyOf(periods));
      },
      (error: unknown) => {
        console.warn('Could not read the history', error);
        // Numbers that are already on the screen are better than none.
        if (!left) setHistory((known) => (known === 'loading' ? 'no connection' : known));
      },
    );
    return () => {
      left = true;
    };
  }, [employer, settledHere]);
  return (
    <section className="history">
      <h2>This employer so far</h2>
      <Record history={history} />
    </section>
  );
}

function Record({ history }: { history: History | 'loading' | 'no connection' }) {
  if (history === 'loading') return <p role="status">Reading the blockchain…</p>;
  if (history === 'no connection') return <p>The blockchain did not answer. Reload the page to try again.</p>;
  const { funded, approved, refused, disputed } = history;
  if (funded === 0) {
    return (
      <p>
        <strong>No history yet.</strong> This wallet has not had a fully funded pay period before.
      </p>
    );
  }
  return (
    <>
      <dl className="amounts">
        <Row name="Fully funded pay periods" count={funded} />
        <Row name="Tasks approved" count={approved} />
        <Row name="Tasks sent back and not paid" count={refused} />
        <Row name="Tasks that ended in a dispute" count={disputed} />
      </dl>
      <p className="note">This only covers this wallet. The same person can start again with a new one.</p>
    </>
  );
}

function Row({ name, count }: { name: string; count: number }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{count}</dd>
    </div>
  );
}
