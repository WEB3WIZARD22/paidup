// Pieces that more than one page with a wallet uses.
import { type ReactNode, useState } from 'react';

import { progress } from './pay-period.ts';
import { linesOf, webLink } from './task-notes.ts';
import { walletProblem } from './use-wallet.ts';

/** Some browsers do not bring the wallet to the front, and then a page looks stuck. */
export const CONFIRM = 'Confirm it in your wallet. If it does not open by itself, open it yourself.';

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

/** Like `useAsking`, for one button that sends something. `work` returns what to say when it worked. */
export function useSending(refresh: () => void) {
  const [status, setStatus] = useState('');
  const { asking, problem, ask } = useAsking();
  const send = (work: (onSent: () => void) => Promise<string>) => {
    ask(async () => {
      setStatus(CONFIRM);
      let result = '';
      try {
        result = await work(() => {
          setStatus('Sent. Waiting for the blockchain, usually a few seconds…');
        });
      } finally {
        setStatus(result);
        refresh();
      }
    });
  };
  return { asking, problem, status, send };
}

type CopyLinkProps = { label: string; name?: string; link: string; done?: string };

/** A private link, or a wallet address, that people send each other themselves, outside this website. */
export function CopyLink({ label, name, link, done = 'Link copied' }: CopyLinkProps) {
  const [copied, setCopied] = useState<{ link: string; worked: boolean }>();
  // Once there is a newer link, the old one no longer counts as copied.
  const worked = copied?.link === link ? copied.worked : undefined;
  // Some browsers have no clipboard at all. Inside an async function that counts as not copied, instead of doing nothing.
  const copy = async () => {
    await navigator.clipboard.writeText(link);
  };
  return (
    <>
      <button
        type="button"
        className="plain"
        aria-label={name && `${label} for ${name}`}
        onClick={() => {
          copy().then(
            () => {
              setCopied({ link, worked: true });
            },
            () => {
              setCopied({ link, worked: false });
            },
          );
        }}
      >
        {worked ? done : label}
      </button>
      {worked === false && (
        <label className="link-to-copy">
          Your browser did not copy it. Copy this yourself:
          <input readOnly value={link} />
        </label>
      )}
    </>
  );
}

/** Where a task stands, in a word or two. */
export function TaskChip({ share, status }: { share: number; status: number }) {
  const [{ words, tone }] = progress([{ share, status }]);
  return <span className={`task-status ${tone}`}>{words}</span>;
}

/** The proof a worker sent. Only normal web links can be pressed, because someone else wrote them. */
export function ProofLinks({ words }: { words: string }) {
  return (
    <ul className="proof-links">
      {linesOf(words).map((line, index) => {
        const link = webLink(line);
        return (
          <li key={index}>
            {link ? (
              <a href={link} target="_blank" rel="noopener noreferrer">
                {link}
              </a>
            ) : (
              line
            )}
          </li>
        );
      })}
    </ul>
  );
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
