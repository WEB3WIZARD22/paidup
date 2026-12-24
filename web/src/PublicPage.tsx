import { type ReactNode, useEffect, useState } from 'react';
import type { Address } from 'viem';

import { EmployerHistory } from './EmployerHistory.tsx';
import { HiddenAmount, Seal } from './art.tsx';
import { explorerLink } from './chain.ts';
import { PAIDUP_FACTORY } from './factory.ts';
import {
  type Look,
  type PayPeriod,
  type Worker,
  date,
  decider,
  duration,
  moment,
  progress,
  shorten,
  steps,
  time,
  verdict,
  weekday,
  workerStatus,
} from './pay-period.ts';
import { usePayPeriod } from './use-pay-period.ts';

export function PublicPage({ address }: { address: Address }) {
  const { reading, tryAgain } = usePayPeriod(address);

  if (reading.state === 'loading') {
    return (
      <Hero address={address} look="empty" title="Checking…" meaning="Reading this pay period from the blockchain." />
    );
  }
  if (reading.state === 'no connection') {
    return (
      <Hero
        address={address}
        look="empty"
        title="Could not check"
        meaning="The blockchain did not answer. This says nothing about the pay. Check your internet and try again."
      >
        <button type="button" onClick={tryAgain}>
          Try again
        </button>
      </Hero>
    );
  }
  if (reading.state === 'not PaidUp') {
    return (
      <Hero
        address={address}
        look="short"
        title="Not a PaidUp contract"
        meaning="PaidUp did not create this, so we cannot tell you anything about the pay. Check the address with the project."
      />
    );
  }

  const { period, stale } = reading;
  const { look, title, meaning, checked } = verdict(period);
  return (
    <>
      <Hero address={address} look={look} title={title} meaning={meaning} known>
        <p className="checked">{checked}</p>
      </Hero>
      {stale && (
        <p className="stale wrap" role="status">
          The last update did not come through. This is how things stood on {moment(period.now)}.
        </p>
      )}
      <Facts period={period} />
      <div className="wrap columns">
        <div className="stack">
          <Work period={period} />
          <EmployerHistory employer={period.employer} />
        </div>
        <Progress period={period} />
      </div>
      <Promises period={period} />
    </>
  );
}

type HeroProps = {
  address: Address;
  look: Look;
  title: string;
  meaning: string;
  known?: boolean;
  children?: ReactNode;
};

function Hero({ address, look, title, meaning, known = false, children }: HeroProps) {
  useEffect(() => {
    document.title = `${title} | PaidUp`;
  }, [title]);
  return (
    <section className={`hero ${look}`}>
      <div className="wrap hero-columns">
        <div className="hero-words" aria-live="polite">
          <p className="which">
            {known ? 'Pay period' : 'Address'} {shorten(address)}
          </p>
          <h1>{title}</h1>
          <p className="meaning">{meaning}</p>
          {children}
        </div>
        <div className="hero-art">
          <Seal look={look} />
        </div>
      </div>
    </section>
  );
}

function Facts({ period }: { period: PayPeriod }) {
  const { acceptedCount, collectionTime, payday, workers } = period;
  return (
    <div className="facts-band">
      <dl className="wrap facts">
        <Fact name="Workers who accepted" note="Each can open only their own pay">
          {acceptedCount} of {workers.length}
        </Fact>
        <Fact name="Payday" note={`${weekday(payday)}, ${time(payday)} UTC`}>
          {date(payday)}
        </Fact>
        <Fact name="Time to collect" note="Longer if a task is settled after payday">
          {duration(collectionTime)}
        </Fact>
        <Fact name="Total pay" note="Hidden from everyone here">
          <HiddenAmount />
        </Fact>
      </dl>
    </div>
  );
}

function Fact({ name, note, children }: { name: string; note: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className="fact">{children}</dd>
      <dd className="note">{note}</dd>
    </div>
  );
}

function Work({ period }: { period: PayPeriod }) {
  return (
    <section>
      <h2>Work so far</h2>
      <p className="lead">Anyone can see how much of the work is approved. Nobody here can see what it is worth.</p>
      {period.workers.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Worker</th>
              <th scope="col">Share of pay</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {period.workers.map((worker) => (
              <WorkerRow key={worker.address} worker={worker} started={period.started} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function WorkerRow({ worker, started }: { worker: Worker; started: boolean }) {
  return (
    <tr>
      <th scope="row">
        <a href={explorerLink(worker.address)} target="_blank" rel="noreferrer">
          {shorten(worker.address)}
        </a>
      </th>
      <td className="shares" aria-hidden="true">
        <div className="bar">
          {progress(worker.tasks).map(({ share, words, tone }) => (
            <span key={words} className={tone} style={{ flexGrow: share }} />
          ))}
        </div>
      </td>
      <td>{workerStatus(worker, started)}</td>
    </tr>
  );
}

function Progress({ period }: { period: PayPeriod }) {
  return (
    <section>
      <h2>Where it stands</h2>
      <ol>
        {steps(period).map(({ label, when, done }) => (
          <li key={label} className={done ? 'step-done' : 'step-open'}>
            <svg viewBox="0 0 24 24" role="img" aria-label={done ? 'Done' : 'Still to come'}>
              <circle cx="12" cy="12" r="10.5" />
              {done && <path d="M7.5 12.5 L10.7 15.6 L16.5 9" />}
            </svg>
            <span className="step">{label}</span>
            <span className="when">{when}</span>
          </li>
        ))}
      </ol>
      <p className="note">Read from BNB testnet on {moment(period.now)}. This page updates itself.</p>
    </section>
  );
}

function Promises({ period }: { period: PayPeriod }) {
  const [open, setOpen] = useState(false);
  const judge = decider(period);
  return (
    <section className="promises">
      <div className="wrap promise-columns">
        <h2>What the badge promises</h2>
        <div>
          <p>
            <strong>The money is there.</strong> PaidUp compares the locked money with the total pay while both stay
            hidden, and shows only the answer.
          </p>
          <p>
            <strong>It stays there.</strong> Once the pay is fully funded, the employer cannot take it back, change an
            offer or remove a worker. Only what nobody earned or collected goes back at the end.
          </p>
        </div>
        <div>
          <p>
            <strong>It does not judge the pay.</strong> The badge cannot tell you how much anyone earns, or whether it
            is fair.
          </p>
          <button
            type="button"
            className="plain"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
            }}
          >
            Check it yourself
          </button>
          {open && (
            <ul className="proof">
              <li>
                <a href={explorerLink(period.address)} target="_blank" rel="noreferrer">
                  See the contract
                </a>{' '}
                on the BNB testnet explorer.
              </li>
              <li>
                <a href={explorerLink(PAIDUP_FACTORY)} target="_blank" rel="noreferrer">
                  See the PaidUp factory
                </a>
                . It created this pay period, so the badge is not made up.
              </li>
              <li>
                <a href={explorerLink(period.employer)} target="_blank" rel="noreferrer">
                  See the employer’s wallet
                </a>
                . Make sure it belongs to the project you know.
              </li>
              <li>
                {judge ? (
                  <>
                    <a href={explorerLink(judge)} target="_blank" rel="noreferrer">
                      See who decides disputes
                    </a>
                    . The employer chose this person, who cannot see pay.
                  </>
                ) : (
                  'Nobody decides disputes. The contract splits the pay of that task in half.'
                )}
              </li>
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
