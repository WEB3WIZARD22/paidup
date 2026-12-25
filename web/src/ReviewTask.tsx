import { type SubmitEvent, useState } from 'react';
import type { Address } from 'viem';

import { approveTask, sendBack } from './chain.ts';
import { Field, ProofLinks, useSending } from './parts.tsx';
import { type PayPeriod, TaskStatus, type Worker, canResend, moment } from './pay-period.ts';
import { LONGEST_REASON, findNote, isUnclear, reasonProblem, writeNote } from './task-notes.ts';
import { type Connection, PlainProblem } from './use-wallet.ts';
import { keepWords } from './words.ts';

type Props = {
  period: PayPeriod;
  worker: Worker;
  index: number;
  /** When the task counts as done, if this browser knows the agreement. */
  doneWhen: string | undefined;
  connection: Connection;
  refresh: () => void;
};

/** Under each task of a worker: the proof, and the employer's answer to it. */
export function ReviewTask({ period, worker, index, doneWhen, connection, refresh }: Props) {
  const [writing, setWriting] = useState(false);
  const { asking, problem, status: progress, send } = useSending(refresh);
  const task = worker.tasks[index];
  const { status, deadline, proof, reason } = task;
  const payPeriod = period.address as Address;
  const place = { payPeriod, worker: worker.address as Address, task: index };
  const words = findNote(proof, 'proof', place);

  const approve = () => {
    send(async (onSent) => {
      await approveTask(connection, place, onSent);
      return '';
    });
  };
  const object = (why: string) => {
    send(async (onSent) => {
      const { text, fingerprint } = writeNote('reason', place, why);
      // Saved before sending, because the worker has only 2 days and must be able to read it.
      if (!keepWords(text)) {
        throw new PlainProblem(
          'Your browser does not let this page save your reason. Allow it, or use another browser.',
        );
      }
      await sendBack(connection, place, fingerprint, onSent);
      setWriting(false);
      return 'Sent back. Now copy the private link again and send it to the worker, so they can read why.';
    });
  };
  return (
    <div className="review">
      {status === TaskStatus.Submitted && (
        <>
          {isUnclear(proof, 'proof', place) ? (
            <p className="warning">
              <strong>This page cannot show you all of this proof.</strong> It belongs to another task, or something is
              hidden in it. Do not approve it. Send it back and ask for new proof.
            </p>
          ) : words === undefined ? (
            <p>
              <strong>Proof is sent, but this browser does not have it.</strong> Ask the worker for their proof link and
              open it here.
            </p>
          ) : (
            <ProofLinks words={words} />
          )}
          <p className="note">Answer before {moment(deadline)}. If you do not, this task is approved automatically.</p>
          {writing ? (
            <ReasonForm
              id={`reason-${worker.address}-${String(index)}`}
              doneWhen={doneWhen}
              canFix={canResend(task)}
              asking={asking}
              submit={object}
              cancel={() => {
                setWriting(false);
              }}
            />
          ) : (
            <div className="form-row">
              <button type="button" className="main-button" disabled={asking} onClick={approve}>
                Approve
              </button>
              <button
                type="button"
                className="plain"
                disabled={asking}
                onClick={() => {
                  setWriting(true);
                }}
              >
                Send back
              </button>
            </div>
          )}
        </>
      )}
      {status === TaskStatus.Objected && (
        <>
          <p className="sent-back">
            <strong>You wrote: </strong>
            {findNote(reason, 'reason', place) ??
              'Your reason is saved in the browser where you wrote it. Copy the private link there.'}
          </p>
          <p className="note">
            {canResend(task) ? 'The worker can send new proof or disagree' : 'The worker can only disagree now,'} until{' '}
            {moment(deadline)}.
          </p>
        </>
      )}
      {status === TaskStatus.Split && (
        <p>
          The worker disagreed, so they earned half of this task. The other half comes back to you when the pay period
          closes.
        </p>
      )}
      <p role="status">{progress}</p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </div>
  );
}

type ReasonProps = {
  id: string;
  doneWhen: string | undefined;
  /** Whether the worker can still send new proof for this task. */
  canFix: boolean;
  asking: boolean;
  submit: (why: string) => void;
  cancel: () => void;
};

function ReasonForm({ id, doneWhen, canFix, asking, submit, cancel }: ReasonProps) {
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState<string>();
  return (
    <form
      noValidate
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        const missing = reasonProblem(typed);
        setWrong(missing);
        if (!missing) submit(typed.trim());
      }}
    >
      <Field
        id={id}
        label="What is missing?"
        problem={wrong}
        note={
          doneWhen ? `You agreed on: ${doneWhen}. Name the part that was not met.` : 'Name the part that was not met.'
        }
      >
        <textarea
          id={id}
          rows={3}
          maxLength={LONGEST_REASON}
          value={typed}
          disabled={asking}
          aria-invalid={wrong !== undefined}
          aria-describedby={`${id}-note`}
          onChange={(event) => {
            setTyped(event.target.value);
            setWrong(undefined);
          }}
        />
      </Field>
      <p className="note">
        {canFix
          ? 'The worker can fix it, or disagree.'
          : 'The worker already sent new proof twice, so now they can only disagree.'}{' '}
        If they disagree, the pay of this task is split in half.
      </p>
      <div className="form-row">
        <button type="submit" className="main-button" disabled={asking}>
          Send it back
        </button>
        <button type="button" className="plain" disabled={asking} onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
