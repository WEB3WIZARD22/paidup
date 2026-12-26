import { type SubmitEvent, useState } from 'react';
import type { Address } from 'viem';

import { disputeTask, submitProof } from './chain.ts';
import { CopyLink, Field, ProofLinks, useSending } from './parts.tsx';
import { type PayPeriod, TaskStatus, type Worker, decider, moment, shorten, whyNotPaid } from './pay-period.ts';
import { checkProof, findNote, isUnclear, writeNote } from './task-notes.ts';
import { PlainProblem, type Connection } from './use-wallet.ts';
import { findWords, keepWords, privateLink } from './words.ts';

type Props = { period: PayPeriod; worker: Worker; index: number; connection: Connection; refresh: () => void };

/** Under each task: where the worker sends proof, and hears what the employer thinks of it. */
export function YourProof({ period, worker, index, connection, refresh }: Props) {
  const { share, status, deadline, proof, reason } = worker.tasks[index];
  const half = `${String(share / 2)}%`;
  const judge = decider(period);
  const place = { payPeriod: period.address, worker: worker.address, task: index };
  const sent = findNote(proof, 'proof', place);
  if (period.closed) return null;
  return (
    <div className="your-proof">
      {status === TaskStatus.Open && <p>Send your proof before payday, {moment(period.payday)}.</p>}
      {status === TaskStatus.Submitted && (
        <>
          <p>Your employer can answer until {moment(deadline)}. If they do not, this task is approved automatically.</p>
          {sent === undefined ? (
            <p className="note">You sent this proof from another browser. Open this page there to copy its link.</p>
          ) : (
            <>
              <ProofLinks words={sent} />
              <CopyLink
                label="Copy the link for your employer"
                link={privateLink(`${window.location.origin}/employer/${period.address}`, sentProofs(worker))}
              />
              <p className="note">Send it to your employer now. They need it to open your proof.</p>
            </>
          )}
        </>
      )}
      {status === TaskStatus.Objected && (
        <>
          <p className="sent-back">
            <strong>Why it was sent back: </strong>
            {findNote(reason, 'reason', place) ??
              (isUnclear(reason, 'reason', place)
                ? 'This page cannot show you all of the reason. Ask your employer to tell you what is missing.'
                : 'Ask your employer for the newest private link to read the reason.')}
          </p>
          <p>Send new proof or disagree before {moment(deadline)}. After that, this task is not paid.</p>
        </>
      )}
      {status === TaskStatus.Rejected && <p>{whyNotPaid(worker.tasks[index])}</p>}
      {(status === TaskStatus.Open || status === TaskStatus.Objected) && (
        // New proof after an objection starts with an empty form.
        <ProofForm key={status} place={place} connection={connection} refresh={refresh} />
      )}
      {status === TaskStatus.Objected && (
        <Disagree place={place} half={half} judge={judge} connection={connection} refresh={refresh} />
      )}
      {status === TaskStatus.Disputed && (
        <p>
          {judge
            ? `You disagreed. ${shorten(judge)} can decide until ${moment(deadline)}. If they do not, you earn half of this task, ${half} of your pay.`
            : `You disagreed. After ${moment(deadline)} you earn half of this task, ${half} of your pay. Nobody has to do anything for that.`}
        </p>
      )}
      {status === TaskStatus.Split && <p>You earned half of this task, {half} of your pay.</p>}
    </div>
  );
}

/** Every proof that is waiting for an answer goes in one link, so the newest link is always enough. */
const sentProofs = ({ tasks }: Worker) =>
  tasks.filter(({ status }) => status === TaskStatus.Submitted).flatMap(({ proof }) => findWords(proof) ?? []);

type DisagreeProps = FormProps & { half: string; judge: string | undefined };

/** Asks twice, because after this the worker cannot send better proof any more. */
function Disagree({ place, half, judge, connection, refresh }: DisagreeProps) {
  const [sure, setSure] = useState(false);
  const { asking, problem, status, send } = useSending(refresh);
  if (!sure) {
    return (
      <button
        type="button"
        className="link"
        onClick={() => {
          setSure(true);
        }}
      >
        I disagree with the employer
      </button>
    );
  }
  return (
    <div className="disagree">
      <strong>Do you want to end this task here?</strong>
      <p>
        {judge
          ? `${shorten(judge)} then has 3 days to decide. If they do not, you earn half of this task, ${half} of your pay.`
          : `After 3 days you earn half of this task, ${half} of your pay. The employer gets the other half back.`}{' '}
        You cannot send better proof for it any more.
      </p>
      <div className="form-row">
        <button
          type="button"
          className="main-button"
          disabled={asking}
          onClick={() => {
            send(async (onSent) => {
              await disputeTask(connection, place.payPeriod as Address, place.task, onSent);
              return '';
            });
          }}
        >
          {judge ? 'Yes, let them decide' : 'Yes, split it in half'}
        </button>
        <button
          type="button"
          className="plain"
          disabled={asking}
          onClick={() => {
            setSure(false);
          }}
        >
          Cancel
        </button>
      </div>
      <p role="status">{status}</p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </div>
  );
}

type FormProps = {
  place: { payPeriod: string; worker: string; task: number };
  connection: Connection;
  refresh: () => void;
};

function ProofForm({ place, connection, refresh }: FormProps) {
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState<string>();
  const { asking, problem, status, send } = useSending(refresh);
  const id = `proof-${String(place.task)}`;

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const checked = checkProof(typed);
    if ('problem' in checked) {
      setWrong(checked.problem);
      return;
    }
    send(async (onSent) => {
      const { text, fingerprint } = writeNote('proof', place, checked.links);
      // Saved before sending, so the proof can never be lost once its fingerprint is on the blockchain.
      if (!keepWords(text)) {
        throw new PlainProblem(
          'Your browser does not let this page save your proof. Allow it, or use another browser.',
        );
      }
      await submitProof(connection, place.payPeriod as Address, place.task, fingerprint, onSent);
      return 'Your proof is sent.';
    });
  }
  return (
    <form onSubmit={submit} noValidate>
      <Field
        id={id}
        label="Links to your proof"
        problem={wrong}
        note="One on each line. Only people with your link see them."
      >
        <textarea
          id={id}
          rows={2}
          placeholder="https://"
          autoComplete="off"
          spellCheck={false}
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
      <button type="submit" className="main-button" disabled={asking}>
        Send proof
      </button>
      <p role="status">{status}</p>
      <p className="problem" role="alert">
        {problem}
      </p>
    </form>
  );
}
