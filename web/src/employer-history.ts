// Adds up how an employer treated the tasks in all of their pay periods. Nothing here talks to the blockchain.
import { zeroHash } from 'viem';

import { type Task, TaskStatus } from './pay-period.ts';

/** The few things about an older pay period that the history needs. */
export type PastPeriod = { started: boolean; workers: { tasks: Pick<Task, 'status' | 'proof' | 'reply'>[] }[] };

export type History = {
  /** Pay periods that were fully funded, so work could start. */
  funded: number;
  approved: number;
  /** Sent back, and not paid because no better proof came. Tasks without any proof are not the employer's doing. */
  refused: number;
  /** Tasks where the worker disagreed, however it ended. */
  disputed: number;
};

export function historyOf(periods: PastPeriod[]): History {
  const started = periods.filter((period) => period.started);
  const tasks = started.flatMap(({ workers }) => workers.flatMap((worker) => worker.tasks));
  const agreed = tasks.filter(({ reply }) => reply === zeroHash);
  return {
    funded: started.length,
    approved: agreed.filter(({ status }) => status === TaskStatus.Approved).length,
    refused: agreed.filter(({ status, proof }) => status === TaskStatus.Rejected && proof !== zeroHash).length,
    disputed: tasks.length - agreed.length,
  };
}

/** What we could read of the history, and how many pay periods we could not read. */
export type Known = { history: History; unread: number };

/** The new answer, unless more is missing from it than before. Then a dispute could disappear from the page. */
export const betterOf = (before: Known, now: Known) => (now.unread > before.unread ? before : now);

/** Warns when part of the history is missing, because the missing part could be the bad part. */
export function missingPart(unread: number) {
  if (unread === 0) return undefined;
  const which = unread === 1 ? '1 pay period of this employer' : `${String(unread)} pay periods of this employer`;
  return `We could not read ${which}, so there can be more disputes than you see here. Reload the page to try again.`;
}
