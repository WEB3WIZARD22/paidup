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

/** What the blockchain answered: the pay periods we could read, and the addresses of the others. */
export type Reading = { periods: Map<string, PastPeriod>; unread: string[] };

/** What the page knows. `unread` were never read. `old` means that some could not be read again. */
export type Known = { periods: Map<string, PastPeriod>; unread: number; old: boolean };
export type Shown = Known | 'loading' | 'no connection';

/** Adds a new answer. What we could not read this time stays as it was, so a dispute never disappears. */
export function afterReading(before: Shown, now: Reading | undefined): Shown {
  const known = typeof before === 'string' ? undefined : before;
  if (!now) return known ? { ...known, old: true } : 'no connection';
  const periods = new Map([...(known?.periods ?? []), ...now.periods]);
  const unread = now.unread.filter((address) => !periods.has(address)).length;
  return { periods, unread, old: now.unread.length > unread };
}

/** Warns when part of the history is missing or old, because the missing part could be the bad part. */
export function missingPart({ unread, old }: Pick<Known, 'unread' | 'old'>) {
  if (unread === 0) {
    return old
      ? 'We could not check everything again just now, so there can be a newer dispute that you do not see here. Reload the page to try again.'
      : undefined;
  }
  const which = unread === 1 ? '1 pay period of this employer' : `${String(unread)} pay periods of this employer`;
  return `We could not read ${which}, so there can be more disputes than you see here. Reload the page to try again.`;
}
