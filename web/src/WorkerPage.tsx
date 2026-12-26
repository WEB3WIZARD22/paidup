import { useEffect, useState } from 'react';
import { type Address, type Hex, isAddressEqual, parseEther } from 'viem';

import { Collect, taskId } from './Collect.tsx';
import { EmployerHistory } from './EmployerHistory.tsx';
import { YourProof } from './YourProof.tsx';
import { HiddenAmount, Logo } from './art.tsx';
import { type AgreedTask, findAgreement, offeredTasks, readAgreement } from './agreement.ts';
import { PRIVATE_DOLLAR, acceptOffer, declineOffer, signWithWallet } from './chain.ts';
import { writeDollars } from './dollars.ts';
import { open } from './encryption.ts';
import { type Fresh, WithPayPeriod, WithWallet } from './gates.tsx';
import { Intro, TaskChip, useAsking, useSending } from './parts.tsx';
import { type PayPeriod, type Worker, decider, duration, moment, shorten, verdict } from './pay-period.ts';
import { collectFirst } from './payday.ts';
import { useLinkWords, useSavedWords } from './use-link-words.ts';
import type { Connection } from './use-wallet.ts';
import { readableReasons } from './worker-link.ts';
import { findWords } from './words.ts';
import { standing, whyNotAccept } from './your-offer.ts';

/** Where a worker opens the private link from their employer. */
export function WorkerPage({ address }: { address: Address }) {
  useEffect(() => {
    document.title = 'Your pay | PaidUp';
  }, []);
  const texts = useLinkWords();
  const madeFor = texts.map(readAgreement).find((one) => one !== undefined)?.worker;
  return (
    <WithWallet
      title="See your own pay"
      text="Connect the wallet you gave your employer. Only that wallet can open your pay."
      fees={parseEther('0.00003')}
    >
      {(connection) => (
        <WithPayPeriod address={address}>
          {(fresh) => {
            const worker = fresh.period.workers.find((one) =>
              isAddressEqual(one.address as Address, connection.account),
            );
            const other = madeFor && !isAddressEqual(madeFor, connection.account) ? madeFor : undefined;
            if (!worker) return <NoOffer madeFor={other} account={connection.account} />;
            const words = findWords(worker.agreement) ?? findAgreement(worker.agreement)?.text;
            // A different wallet is a different worker, so nothing that was opened stays on the screen.
            return (
              <YourOffer
                key={connection.account}
                {...fresh}
                worker={worker}
                texts={texts}
                tasks={words === undefined ? undefined : offeredTasks(words, address, worker)}
                unclear={words !== undefined}
                madeFor={other}
                connection={connection}
              />
            );
          }}
        </WithPayPeriod>
      )}
    </WithWallet>
  );
}

/** `madeFor` is the wallet the link was made for, if that is another one. */
function NoOffer({ madeFor, account }: { madeFor: Address | undefined; account: Address }) {
  if (madeFor) {
    return (
      <Intro
        title="Made for another wallet"
        text={`This link is for the wallet ${shorten(madeFor)}, but you connected ${shorten(account)}. Switch to the right one in your wallet.`}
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
  /** The private words in this page's link. */
  texts: string[];
  tasks: AgreedTask[] | undefined;
  /** True if these are the right words, so without tasks they hold something that this page cannot show. */
  unclear: boolean;
  madeFor: Address | undefined;
  connection: Connection;
};

/** Everything about one worker's offer. */
export function YourOffer({ period, stale, refresh, worker, texts, tasks, unclear, madeFor, connection }: OfferProps) {
  useSavedWords(texts, period, worker);
  const [opened, setOpened] = useState<{ box: Hex; amount: bigint }>();
  // If the employer changes the offer, the pay sits in a new box, so the old amount no longer counts.
  const pay = opened?.box === worker.payBox ? opened.amount : undefined;
  /** Hidden again, for example to share the screen. This hides every amount on the page. */
  const [covered, setCovered] = useState(false);
  const { title, meaning, canAnswer } = standing(period, worker);
  const badge = verdict(period);
  // Above the tasks for everyone, so the Tab key and screen readers follow the same order as the screen.
  const payFirst = collectFirst(period, worker);
  const collect = period.started && (
    <Collect
      period={period}
      worker={worker}
      pay={pay}
      covered={covered}
      withTasks={tasks !== undefined}
      connection={connection}
      refresh={refresh}
    />
  );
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
            covered={covered}
            onCover={setCovered}
            onOpened={(amount) => {
              setOpened({ box: worker.payBox, amount });
            }}
          />
        </div>
      </section>
      {payFirst && <div className="wrap pay-first">{collect}</div>}
      <div className="wrap team">
        <div className="team-main">
          <section>
            <h2>Your agreement</h2>
            {tasks ? (
              <Agreement tasks={tasks} worker={worker} period={period} connection={connection} refresh={refresh} />
            ) : (
              <NoAgreement worker={worker} payPeriod={period.address} unclear={unclear} madeFor={madeFor} />
            )}
          </section>
          <EmployerHistory period={period} />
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
          {!payFirst && collect}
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

type NoAgreementProps = { worker: Worker; payPeriod: string; unclear: boolean; madeFor: Address | undefined };

/** An employer who answers on a second device sends a link with only the reason, so that can be all there is here. */
function NoAgreement({ worker, payPeriod, unclear, madeFor }: NoAgreementProps) {
  const reasons = unclear || madeFor ? [] : readableReasons(worker, payPeriod);
  if (reasons.length === 0) {
    return (
      <p className="warning" role="alert">
        {missingWords(unclear, madeFor)}
      </p>
    );
  }
  return (
    <>
      <p className="warning" role="alert">
        Your agreement is not on this device yet. Open the first private link your employer sent you here too. Then you
        can answer.
      </p>
      {reasons.map(({ task, words, deadline }) => (
        <div key={task} className="your-proof">
          <p className="sent-back">
            <strong>Why task {task + 1} was sent back: </strong>
            {words}
          </p>
          <p>Answer before {moment(deadline)}. After that, this task is not paid.</p>
        </div>
      ))}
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
  covered: boolean;
  onCover: (covered: boolean) => void;
  onOpened: (amount: bigint) => void;
};

function PaySlip({ period, worker, connection, pay, covered, onCover, onOpened }: PaySlipProps) {
  const { asking, problem, ask } = useAsking();
  const contract = period.address as Address;
  const words = pay === undefined || covered ? undefined : `$${writeDollars(pay)}`;

  const press = () => {
    if (pay !== undefined) {
      onCover(!covered);
      return;
    }
    ask(async () => {
      const boxes = [{ box: worker.payBox, contract }];
      // The same two contracts as for the balance, so the wallet only has to sign once.
      const contracts = [contract, PRIVATE_DOLLAR] as Address[];
      const [amount] = await open(boxes, contracts, connection.account, (data) => signWithWallet(connection, data));
      onCover(false);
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

type AgreementProps = {
  tasks: AgreedTask[];
  worker: Worker;
  period: PayPeriod;
  connection: Connection;
  refresh: () => void;
};

function Agreement({ tasks, worker, period, connection, refresh }: AgreementProps) {
  return (
    <>
      <p className="lead">Nobody changed these words. They match the fingerprint on the blockchain.</p>
      <ol className="agreement">
        {tasks.map(({ task, doneWhen, proof, share }, index) => (
          <li key={index} id={taskId(index)} tabIndex={-1}>
            <strong className="share">{share}%</strong>
            <div>
              <strong>{task}</strong>
              <p>Done when: {doneWhen}</p>
              <p className="note">Proof: {proof}</p>
              {period.started && (
                <>
                  <TaskChip {...worker.tasks[index]} />
                  <YourProof period={period} worker={worker} index={index} connection={connection} refresh={refresh} />
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </>
  );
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
  const { asking, problem, status, send } = useSending(refresh);
  const payPeriod = period.address as Address;
  const judge = decider(period);
  const notYet = whyNotAccept(seenPay, tasks !== undefined);

  const answer = (work: (onSent: () => void) => Promise<void>) => {
    send(async (onSent) => {
      await work(onSent);
      return '';
    });
  };
  return (
    <section className="panel answer">
      <h2>Your answer</h2>
      <p>If you accept, nobody can change your pay or your tasks without asking you again.</p>
      {judge && (
        <p className="warning">
          The employer chose {shorten(judge)} to decide when you disagree. They may know each other, so only accept if
          you trust that person.
        </p>
      )}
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
  const judge = decider(period);
  return (
    <dl className="rules">
      <dt>Payday</dt>
      <dd>{moment(period.payday)}</dd>
      <dt>Time to collect</dt>
      <dd>{duration(period.collectionTime)}</dd>
      <dt>If the employer does not reply to your proof in 3 days</dt>
      <dd>That task is approved</dd>
      <dt>If you and the employer cannot agree about a task</dt>
      <dd>{judge ? `${shorten(judge)} decides about that task` : 'You get half of its pay'}</dd>
    </dl>
  );
}
