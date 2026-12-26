import { useEffect, useState } from 'react';
import type { Address } from 'viem';

import { readHistory } from './chain.ts';
import { type Shown, afterReading, historyOf, missingPart } from './employer-history.ts';
import type { PayPeriod } from './pay-period.ts';

type Props = { period: PayPeriod; /** Only the tests use another one. */ read?: typeof readHistory };

/** How this employer treated workers before, read from the blockchain. */
export function EmployerHistory({ period, read = readHistory }: Props) {
  const { employer } = period;
  // When a task on this page is settled, these numbers change too, so they are read again.
  const settledHere = JSON.stringify(historyOf([period]));
  const [known, setKnown] = useState<Shown>('loading');
  useEffect(() => {
    let left = false;
    read(employer as Address).then(
      (now) => {
        if (!left) setKnown((before) => afterReading(before, now));
      },
      (error: unknown) => {
        console.warn('Could not read the history', error);
        if (!left) setKnown((before) => afterReading(before, undefined));
      },
    );
    return () => {
      left = true;
    };
  }, [employer, settledHere, read]);
  return (
    <section className="history">
      <h2>This employer so far</h2>
      <Record known={known} />
    </section>
  );
}

function Record({ known }: { known: Shown }) {
  if (known === 'loading') return <p role="status">Reading the blockchain…</p>;
  if (known === 'no connection') {
    return <p>We could not read how this employer treated workers before. Reload the page to try again.</p>;
  }
  const { funded, approved, refused, disputed } = historyOf([...known.periods.values()]);
  const missing = missingPart(known);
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
