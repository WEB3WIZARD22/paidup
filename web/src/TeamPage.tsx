import { type SubmitEvent, useEffect, useState } from 'react';
import { type Address, isAddressEqual } from 'viem';

import { Funding } from './Funding.tsx';
import { ReviewTask } from './ReviewTask.tsx';
import { findAgreement, saveAgreement, writeAgreement } from './agreement.ts';
import { offerPay, removeWorker } from './chain.ts';
import { hide, prepareEncryption } from './encryption.ts';
import { type Fresh, WithPayPeriod } from './gates.tsx';
import {
  MOST_TASKS,
  type TaskDraft,
  type WorkerDraft,
  type WorkerProblems,
  checkWorker,
  sharesNote,
} from './new-worker.ts';
import { CopyLink, Field, Intro, TaskChip, useAsking } from './parts.tsx';
import {
  type PayPeriod,
  TaskStatus,
  type Worker,
  duration,
  isTooLate,
  moment,
  shorten,
  startBy,
  verdict,
  workerStatus,
} from './pay-period.ts';
import { collectNews } from './payday.ts';
import { useLinkWords, useSavedWords } from './use-link-words.ts';
import { type Connection, PlainProblem } from './use-wallet.ts';
import { findWords, privateLink } from './words.ts';

/** Where an employer builds the team of one pay period. */
export function TeamPage({ address, connection }: { address: Address; connection: Connection }) {
  // A worker's proof arrives in the link they send.
  const texts = useLinkWords();
  return (
    <WithPayPeriod address={address}>
      {(fresh) =>
        isAddressEqual(fresh.period.employer as Address, connection.account) ? (
          <Team {...fresh} texts={texts} connection={connection} />
        ) : (
          <Intro
            title="Another wallet’s team"
            text={`Only the wallet ${shorten(fresh.period.employer)} can manage this team. Switch to it in your wallet.`}
          >
            <a href={`/pay/${address}`}>See the public page</a>
          </Intro>
        )
      }
    </WithPayPeriod>
  );
}

type TeamProps = Fresh & { texts: string[]; connection: Connection };

function Team({ period, stale, texts, connection, refresh }: TeamProps) {
  useSavedWords(texts, period);
  const { look, title, meaning } = verdict(period);
  const canChange = !period.started && !isTooLate(period);
  return (
    <div className="wrap team">
      <div className="team-main">
        <div>
          <a href="/employer">All your pay periods</a>
          <h1>Your team</h1>
          {stale && (
            <p className="lead" role="status">
              The blockchain did not answer just now, so this may be out of date.
            </p>
          )}
          {period.workers.length === 0 ? (
            <p className="lead">Nobody is on this team yet.</p>
          ) : (
            <ul className="periods">
              {period.workers.map((worker) => (
                <TeamWorker
                  key={worker.address}
                  worker={worker}
                  period={period}
                  canChange={canChange}
                  connection={connection}
                  refresh={refresh}
                />
              ))}
            </ul>
          )}
        </div>
        {canChange && <AddWorker period={period} connection={connection} refresh={refresh} />}
      </div>
      <aside>
        <section className={`panel ${look}`}>
          <h2>{title}</h2>
          <p>{meaning}</p>
          <dl>
            <dt>Payday</dt>
            <dd>{moment(period.payday)}</dd>
            {canChange && (
              <>
                <dt>Must be fully funded before</dt>
                <dd>{moment(startBy(period.payday))}</dd>
              </>
            )}
            <dt>Time to collect</dt>
            <dd>{duration(period.collectionTime)}</dd>
            <dt>If you and a worker disagree</dt>
            <dd>That task’s pay is split in half</dd>
          </dl>
          <a href={`/pay/${period.address}`}>See what the public sees</a>
        </section>
        <Funding period={period} connection={connection} refresh={refresh} />
      </aside>
    </div>
  );
}

/** The worker reads why a task was sent back through the same private link as the agreement. */
const reasonsFor = ({ tasks }: Worker) =>
  tasks.filter(({ status }) => status === TaskStatus.Objected).flatMap(({ reason }) => findWords(reason) ?? []);

type TeamWorkerProps = {
  worker: Worker;
  period: PayPeriod;
  canChange: boolean;
  connection: Connection;
  refresh: () => void;
};

function TeamWorker({ worker, period, canChange, connection, refresh }: TeamWorkerProps) {
  const { asking, problem, ask } = useAsking();
  const agreement = findAgreement(worker.agreement);
  const name = agreement?.name ?? shorten(worker.address);
  return (
    <li>
      <span>
        <strong>{name}</strong>
        <span className="note">
          {agreement?.name ? `${shorten(worker.address)}. ` : ''}
          {[workerStatus(worker, period.started), collectNews(period, worker)].filter(Boolean).join('. ')}
        </span>
      </span>
      <span>Pay hidden</span>
      {agreement && (
        <CopyLink
          label="Copy private link"
          name={name}
          link={privateLink(`${window.location.origin}/work/${period.address}`, [
            agreement.text,
            ...reasonsFor(worker),
          ])}
        />
      )}
      {canChange && (
        <button
          type="button"
          className="plain"
          disabled={asking}
          aria-label={`Remove ${name}`}
          onClick={() => {
            ask(async () => {
              await removeWorker(connection, period.address as Address, worker.address as Address);
              refresh();
            });
          }}
        >
          {asking ? 'Removing…' : 'Remove'}
        </button>
      )}
      <details open={period.started}>
        <summary>{worker.tasks.length === 1 ? '1 task' : `${String(worker.tasks.length)} tasks`}</summary>
        {!agreement && (
          <p className="note">The words of this agreement are not in this browser. Open the one you wrote them in.</p>
        )}
        <ol>
          {worker.tasks.map(({ share, status }, index) => {
            const agreed = agreement?.tasks[index];
            return (
              <li key={index}>
                <strong>
                  {agreed?.task ?? `Task ${String(index + 1)}`}, {share}% of the pay
                </strong>
                {agreed && (
                  <span className="note">
                    Done when: {agreed.doneWhen}. Proof: {agreed.proof}.
                  </span>
                )}
                {period.started && (
                  <>
                    <TaskChip share={share} status={status} />
                    <ReviewTask
                      period={period}
                      worker={worker}
                      index={index}
                      doneWhen={agreed?.doneWhen}
                      connection={connection}
                      refresh={refresh}
                    />
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </details>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
    </li>
  );
}

let lastTaskId = 0;
const newTask = (share: string): TaskDraft => {
  lastTaskId += 1;
  return { id: lastTaskId, task: '', doneWhen: '', proof: '', share };
};
const emptyWorker = (): WorkerDraft => ({ name: '', wallet: '', pay: '', tasks: [newTask('100')] });

type AddWorkerProps = { period: PayPeriod; connection: Connection; refresh: () => void };

function AddWorker({ period, connection, refresh }: AddWorkerProps) {
  const [draft, setDraft] = useState(emptyWorker);
  const [problems, setProblems] = useState<WorkerProblems>({});
  const [status, setStatus] = useState('');
  const { asking, problem, ask } = useAsking();
  useEffect(() => {
    prepareEncryption();
  }, []);

  const change = (part: Partial<WorkerDraft>) => {
    setDraft({ ...draft, ...part });
    setProblems({});
    setStatus('');
  };
  const changeTask = (id: number, part: Partial<TaskDraft>) => {
    change({ tasks: draft.tasks.map((task) => (task.id === id ? { ...task, ...part } : task)) });
  };

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const checked = checkWorker(draft, period);
    setProblems(checked.problems);
    setStatus('');
    const { worker } = checked;
    if (!worker) return;
    const payPeriod = period.address as Address;
    ask(async () => {
      try {
        const hiding = 'Hiding the pay in your browser. This takes about 20 seconds, or longer on a phone…';
        setStatus(hiding);
        const hidden = await hide(worker.pay, payPeriod, connection.account, (percent) => {
          setStatus(percent < 100 ? `Getting the encryption ready, only the first time: ${String(percent)}%` : hiding);
        });
        const { text, fingerprint } = writeAgreement({ payPeriod, worker: worker.wallet, tasks: worker.tasks });
        // Saved before sending, so the words can never be lost once the offer is on the blockchain.
        if (!saveAgreement(fingerprint, { name: worker.name, text })) {
          throw new PlainProblem(
            'Your browser has no space left to save this agreement, or does not allow it. Nothing was sent. Try another browser.',
          );
        }
        setStatus('The pay is hidden. Your wallet will now ask you to confirm the offer.');
        const shares = worker.tasks.map(({ share }) => share);
        await offerPay(
          connection,
          payPeriod,
          { ...hidden, worker: worker.wallet, agreement: fingerprint, shares },
          () => {
            setStatus('Sent. Waiting for the blockchain, usually a few seconds…');
          },
        );
        setDraft(emptyWorker());
        setStatus(
          `${worker.name || shorten(worker.wallet)} is on the team. Now copy their private link and send it only to them.`,
        );
      } catch (error) {
        setStatus('');
        throw error;
      }
      refresh();
    });
  }

  return (
    <form className="panel" onSubmit={submit} noValidate>
      <h2>Add a worker</h2>
      <fieldset disabled={asking} className="plain-fieldset">
        <div className="fields">
          <Field id="worker-name" label="Name" note="Only for you. It stays in this browser.">
            <input
              id="worker-name"
              autoComplete="off"
              maxLength={60}
              value={draft.name}
              aria-describedby="worker-name-note"
              onChange={(event) => {
                change({ name: event.target.value });
              }}
            />
          </Field>
          <Field
            id="worker-pay"
            label="Pay in test dollars"
            problem={problems.pay}
            note="Hidden before it leaves your browser."
          >
            <input
              id="worker-pay"
              inputMode="decimal"
              autoComplete="off"
              value={draft.pay}
              aria-invalid={problems.pay !== undefined}
              aria-describedby="worker-pay-note"
              onChange={(event) => {
                change({ pay: event.target.value });
              }}
            />
          </Field>
        </div>
        <Field
          id="worker-wallet"
          label="Worker’s wallet"
          problem={problems.wallet}
          note="Everyone can see this address, but not the pay."
        >
          <input
            id="worker-wallet"
            placeholder="0x"
            autoComplete="off"
            spellCheck={false}
            value={draft.wallet}
            aria-invalid={problems.wallet !== undefined}
            aria-describedby="worker-wallet-note"
            onChange={(event) => {
              change({ wallet: event.target.value });
            }}
          />
        </Field>
        <p>
          <strong>Make a separate task for each piece of work.</strong> Then one missed AMA or post only affects its own
          share of the pay, not all of it.
        </p>
        {draft.tasks.map((task, index) => (
          <TaskFields
            key={task.id}
            task={task}
            number={index + 1}
            change={(part) => {
              changeTask(task.id, part);
            }}
            remove={
              draft.tasks.length > 1
                ? () => {
                    change({ tasks: draft.tasks.filter(({ id }) => id !== task.id) });
                  }
                : undefined
            }
          />
        ))}
        <div className="under-tasks">
          <p aria-live="polite">
            <strong>{sharesNote(draft.tasks)}</strong>
          </p>
          {draft.tasks.length < MOST_TASKS && (
            <button
              type="button"
              className="plain"
              onClick={() => {
                change({ tasks: [...draft.tasks, newTask('')] });
              }}
            >
              Add a task
            </button>
          )}
        </div>
        {problems.tasks && (
          <p className="problem" role="alert">
            {problems.tasks}
          </p>
        )}
        <button type="submit" className="main-button">
          Send the offer
        </button>
      </fieldset>
      <p role="status">{status}</p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </form>
  );
}

type TaskFieldsProps = {
  task: TaskDraft;
  number: number;
  change: (part: Partial<TaskDraft>) => void;
  remove?: () => void;
};

function TaskFields({ task, number, change, remove }: TaskFieldsProps) {
  const box = (key: 'task' | 'doneWhen' | 'proof', label: string, example: string) => (
    <Field id={`${key}-${String(task.id)}`} label={label}>
      <input
        id={`${key}-${String(task.id)}`}
        placeholder={example}
        autoComplete="off"
        maxLength={200}
        value={task[key]}
        onChange={(event) => {
          change({ [key]: event.target.value });
        }}
      />
    </Field>
  );
  return (
    <fieldset className="task">
      <legend>Task {number}</legend>
      <div className="fields">
        {box('task', 'What to do', 'Host the Monday AMA')}
        {box('doneWhen', 'Counts as done when', 'It lasts at least 30 minutes')}
        {box('proof', 'Proof', 'Recording link')}
        <Field id={`share-${String(task.id)}`} label="Share of the pay, %">
          <input
            id={`share-${String(task.id)}`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            value={task.share}
            onChange={(event) => {
              change({ share: event.target.value });
            }}
          />
        </Field>
      </div>
      {remove && (
        <button type="button" className="link" onClick={remove}>
          Remove task {number}
        </button>
      )}
    </fieldset>
  );
}
