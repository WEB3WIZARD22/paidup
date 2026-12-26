import { useEffect, useState } from 'react';
import type { Address } from 'viem';

import { readHistory } from './chain.ts';
import { type Known, betterOf, historyOf, missingPart } from './employer-history.ts';
import type { PayPeriod } from './pay-period.ts';

type Shown = Known | 'loading' | 'no connection';

/** How this employer treated workers before, read from the blockchain. */
export function EmployerHistory({ period }: { period: PayPeriod }) {
  const { employer } = period;
  // When a task on this page is settled, these numbers change too, so they are read again.
  const settledHere = JSON.stringify(historyOf([period]));
  const [known, setKnown] = useState<Shown>('loading');
  useEffect(() => {
    let left = false;
    readHistory(employer as Address).then(
      ({ periods, unread }) => {
        const now = { history: historyOf(periods), unread };
        if (!left) setKnown((before) => (typeof before === 'string' ? now : betterOf(before, now)));
      },
      (error: unknown) => {
        console.warn('Could not read the history', error);
        // Numbers that are already on the screen are better than none.
        if (!left) setKnown((before) => (before === 'loading' ? 'no connection' : before));
      },
    );
    return () => {
      left = true;
    };
  }, [employer, settledHere]);
  return (
    <section className="history">
      <h2>This employer so far</h2>
      <Record known={known} />
    </section>
  );
}

export function Record({ known }: { known: Shown }) {
  if (known === 'loading') return <p role="status">Reading the blockchain…</p>;
  if (known === 'no connection') {
    return <p>We could not read how this employer treated workers before. Reload the page to try again.</p>;
  }
  const { funded, approved, refused, disputed } = known.history;
  const missing = missingPart(known.unread);
  if (funded === 0 && missing) return <p>{missing}</p>;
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
      {missing && <p>{missing}</p>}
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
