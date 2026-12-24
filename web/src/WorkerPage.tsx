import { type ReactNode, useEffect, useState } from 'react';
import { type Address, type Hex, isAddressEqual } from 'viem';

import { HiddenAmount, Logo } from './art.tsx';
import { type AgreedTask, fingerprintOf, offeredTasks, readAgreement, textInLink } from './agreement.ts';
import { acceptOffer, declineOffer, signWithWallet } from './chain.ts';
import { writeDollars } from './dollars.ts';
import { open } from './encryption.ts';
import { type Fresh, WithPayPeriod, WithWallet } from './gates.tsx';
import { Intro, useAsking } from './parts.tsx';
import { type PayPeriod, type Worker, duration, moment, progress, shorten, verdict } from './pay-period.ts';
import type { Connection } from './use-wallet.ts';
import { standing, whyNotAccept } from './your-offer.ts';

/** Where a worker opens the private link from their employer. */
export function WorkerPage({ address }: { address: Address }) {
  useEffect(() => {
    document.title = 'Your pay | PaidUp';
  }, []);
  const words = useWordsInLink();
  return (
    <WithWallet
      title="See your own pay"
      text="Connect the wallet you gave your employer. Only that wallet can open your pay."
    >
      {(connection) => (
        <WithPayPeriod address={address}>
          {(fresh) => {
            const worker = fresh.period.workers.find((one) =>
              isAddressEqual(one.address as Address, connection.account),
            );
            if (!worker) return <NoOffer words={words} account={connection.account} />;
            // A different wallet is a different worker, so nothing that was opened stays on the screen.
            return (
              <YourOffer
                key={connection.account}
                {...fresh}
                worker={worker}
                tasks={words === undefined ? undefined : offeredTasks(words, address, worker)}
                unclear={words !== undefined && fingerprintOf(words) === worker.agreement}
                madeFor={otherWallet(words, connection.account)}
                connection={connection}
              />
            );
          }}
        </WithPayPeriod>
      )}
    </WithWallet>
  );
}

/** Follows the part of the link after the #, because a newer link for the same page does not reload it. */
function useWordsInLink() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const update = () => {
      setHash(window.location.hash);
    };
    window.addEventListener('hashchange', update);
    return () => {
      window.removeEventListener('hashchange', update);
    };
  }, []);
  return textInLink(hash);
}

/** The wallet this link was made for, but only if it is not the one that is connected. */
function otherWallet(words: string | undefined, account: Address) {
  const meant = words === undefined ? undefined : readAgreement(words)?.worker;
  return meant && !isAddressEqual(meant, account) ? meant : undefined;
}

function NoOffer({ words, account }: { words: string | undefined; account: Address }) {
  const meant = otherWallet(words, account);
  if (meant) {
    return (
      <Intro
        title="Made for another wallet"
        text={`This link is for the wallet ${shorten(meant)}, but you connected ${shorten(account)}. Switch to the right one in your wallet.`}
      />
    );
  }
  return (
    <Intro
      title="No offer for you here"
      text={`The wallet ${shorten(account)} is not on this team. The employer may have removed the offer, so ask them for a new link.`}
    />
  );
}

type OfferProps = Fresh & {
  worker: Worker;
  tasks: AgreedTask[] | undefined;
  /** True if these are the right words, so without tasks they hold something that this page cannot show. */
  unclear: boolean;
  madeFor: Address | undefined;
  connection: Connection;
};

function YourOffer({ period, stale, refresh, worker, tasks, unclear, madeFor, connection }: OfferProps) {
  const [opened, setOpened] = useState<{ box: Hex; amount: bigint }>();
  // If the employer changes the offer, the pay sits in a new box, so the old amount no longer counts.
  const pay = opened?.box === worker.payBox ? opened.amount : undefined;
  const { title, meaning, canAnswer } = standing(period, worker);
  const badge = verdict(period);
  return (
    <>
      <section className="hero funded">
        <div className="wrap hero-columns">
          <div className="hero-words">
            <h1>{title}</h1>
            <p className="meaning">{meaning}</p>
            {stale && <p role="status">The blockchain did not answer just now, so this may be out of date.</p>}
          </div>
          <PaySlip
            period={period}
            worker={worker}
            connection={connection}
            pay={pay}
            onOpened={(amount) => {
              setOpened({ box: worker.payBox, amount });
            }}
          />
        </div>
      </section>
      <div className="wrap team">
        <div className="team-main">
          <section>
            <h2>Your agreement</h2>
            {tasks ? (
              <Agreement tasks={tasks} worker={worker} started={period.started} />
            ) : (
              <p className="warning" role="alert">
                {missingWords(unclear, madeFor)}
              </p>
            )}
          </section>
        </div>
        <aside>
          {canAnswer && (
            <Answer
              period={period}
              worker={worker}
              tasks={tasks}
              seenPay={pay !== undefined}
              connection={connection}
              refresh={refresh}
            />
          )}
          <section className={`panel ${badge.look}`}>
            <h2>{badge.title}</h2>
            <p>{badge.meaning}</p>
            <a href={`/pay/${period.address}`}>See the public page</a>
          </section>
          <Rules period={period} />
        </aside>
      </div>
    </>
  );
}

function missingWords(unclear: boolean, madeFor: Address | undefined) {
  if (unclear) {
    return 'This agreement has something in it that this page cannot show you, so you cannot accept it. Ask your employer to remove the offer and make a new one on this website.';
  }
  if (madeFor) {
    return `This link was made for another worker, ${shorten(madeFor)}. Open the private link your employer sent you.`;
  }
  return 'This link does not have the words of your current offer. Ask your employer for the newest private link, and open the whole link.';
}

type PaySlipProps = {
  period: PayPeriod;
  worker: Worker;
  connection: Connection;
  pay: bigint | undefined;
  onOpened: (amount: bigint) => void;
};

function PaySlip({ period, worker, connection, pay, onOpened }: PaySlipProps) {
  const [covered, setCovered] = useState(false);
  const { asking, problem, ask } = useAsking();
  const contract = period.address as Address;
  const words = pay === undefined || covered ? undefined : `$${writeDollars(pay)}`;

  const press = () => {
    if (pay !== undefined) {
      setCovered(!covered);
      return;
    }
    ask(async () => {
      const boxes = [{ box: worker.payBox, contract }];
      const [amount] = await open(boxes, [contract], connection.account, (data) => signWithWallet(connection, data));
      setCovered(false);
      onOpened(amount);
    });
  };
  let label = 'Open my pay';
  if (asking) label = 'Opening…';
  else if (words !== undefined) label = 'Hide my pay';
  return (
    <section className="slip" aria-label="Your pay slip">
      <div className="slip-top">
        <span>
          <strong>Pay slip for {shorten(worker.address)}</strong>
          <span className="note">From {shorten(period.employer)}</span>
        </span>
        <Logo height={44} />
      </div>
      <div className="slip-body">
        <strong>Your full pay in test dollars</strong>
        <div className={words === undefined ? 'slip-amount' : 'slip-amount slip-open'}>
          <Amount words={words} />
          <span className="slip-half" aria-hidden="true">
            <HiddenAmount />
          </span>
          <span className="slip-half" aria-hidden="true">
            <HiddenAmount />
          </span>
        </div>
        <button type="button" className="main-button" disabled={asking} onClick={press}>
          {label}
        </button>
        <p className="note">
          {words === undefined
            ? 'You sign with your wallet to open it. Signing is free, and your teammates cannot open it.'
            : 'Hide it before you share your screen.'}
        </p>
        <p className="problem" role="alert">
          {problem}
        </p>
      </div>
    </section>
  );
}

/** Long amounts are written smaller, so they always fit. */
function Amount({ words }: { words: string | undefined }) {
  return (
    <strong role="status" style={{ '--letters': Math.max(words?.length ?? 0, 4) }}>
      {words ?? <span className="only-spoken">Hidden</span>}
    </strong>
  );
}

function Agreement({ tasks, worker, started }: { tasks: AgreedTask[]; worker: Worker; started: boolean }) {
  return (
    <>
      <p className="lead">Nobody changed these words. They match the fingerprint on the blockchain.</p>
      <ol className="agreement">
        {tasks.map(({ task, doneWhen, proof, share }, index) => (
          <li key={index}>
            <strong className="share">{share}%</strong>
            <div>
              <strong>{task}</strong>
              <p>Done when: {doneWhen}</p>
              <p className="note">Proof: {proof}</p>
              {started && <TaskStatus task={worker.tasks[index]} />}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

function TaskStatus({ task }: { task: Worker['tasks'][number] }): ReactNode {
  const [{ words, tone }] = progress([task]);
  return <span className={`task-status ${tone}`}>{words}</span>;
}

type AnswerProps = {
  period: PayPeriod;
  worker: Worker;
  tasks: AgreedTask[] | undefined;
  seenPay: boolean;
  connection: Connection;
  refresh: () => void;
};

function Answer({ period, worker, tasks, seenPay, connection, refresh }: AnswerProps) {
  const [status, setStatus] = useState('');
  const { asking, problem, ask } = useAsking();
  const payPeriod = period.address as Address;
  const notYet = whyNotAccept(seenPay, tasks !== undefined);

  const answer = (work: (onSent: () => void) => Promise<void>) => {
    ask(async () => {
      setStatus('Confirm it in your wallet…');
      try {
        await work(() => {
          setStatus('Sent. Waiting for the blockchain, usually a few seconds…');
        });
      } finally {
        setStatus('');
        refresh();
      }
    });
  };
  return (
    <section className="panel answer">
      <h2>Your answer</h2>
      <p>If you accept, nobody can change your pay or your tasks without asking you again.</p>
      <button
        type="button"
        className="main-button"
        disabled={asking || notYet !== undefined}
        onClick={() => {
          if (!tasks) return;
          const seen = { payBox: worker.payBox, agreement: worker.agreement, shares: tasks.map(({ share }) => share) };
          answer((onSent) => acceptOffer(connection, payPeriod, seen, onSent));
        }}
      >
        Accept the pay and tasks
      </button>
      <button
        type="button"
        className="plain"
        disabled={asking}
        onClick={() => {
          answer((onSent) => declineOffer(connection, payPeriod, onSent));
        }}
      >
        Decline
      </button>
      <p className="note">{notYet ?? 'Your answer costs a tiny fee in free test BNB.'}</p>
      <p role="status">{status}</p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </section>
  );
}

function Rules({ period }: { period: PayPeriod }) {
  return (
    <dl className="rules">
      <dt>Payday</dt>
      <dd>{moment(period.payday)}</dd>
      <dt>Time to collect</dt>
      <dd>{duration(period.collectionTime)}</dd>
      <dt>If the employer does not reply to your proof in 3 days</dt>
      <dd>That task is approved</dd>
      <dt>If you and the employer disagree</dt>
      <dd>{shorten(period.neutralPerson)} decides about that task only</dd>
    </dl>
  );
}
