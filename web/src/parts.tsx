// Pieces that more than one page with a wallet uses.
import { type ReactNode, useState } from 'react';

import { walletProblem } from './use-wallet.ts';

/** Runs something that needs the wallet, and shows what went wrong if it fails. */
export function useAsking() {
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

export function Intro({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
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

type FieldProps = { id: string; label: string; note?: string; problem?: string; children: ReactNode };

export function Field({ id, label, note, problem, children }: FieldProps) {
  const words = problem ?? note;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {words && (
        <p id={`${id}-note`} className={problem ? 'problem' : 'note'}>
          {words}
        </p>
      )}
    </div>
  );
}
