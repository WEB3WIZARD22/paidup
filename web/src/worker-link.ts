// What an employer's private link for one worker holds, and what the worker can read when it has only a reason.
import { findAgreement } from './agreement.ts';
import { TaskStatus, type Worker } from './pay-period.ts';
import { findNote } from './task-notes.ts';
import { findWords } from './words.ts';

/**
 * The agreement, and why tasks were sent back, as far as this browser has the words. An employer who answers on a second
 * device has only the reason there. That is enough, because the worker's browser already saved the agreement.
 */
export function textsForWorker({ agreement, tasks }: Pick<Worker, 'agreement' | 'tasks'>): string[] {
  const agreed = findAgreement(agreement)?.text ?? findWords(agreement);
  const reasons = tasks.filter(({ status }) => status === TaskStatus.Objected).map(({ reason }) => findWords(reason));
  return [agreed, ...reasons].filter((text) => text !== undefined);
}

/** The reasons that a worker can read here, also on a new device that does not have the agreement yet. */
export function readableReasons({ address, tasks }: Pick<Worker, 'address' | 'tasks'>, payPeriod: string) {
  return tasks.flatMap(({ status, reason, deadline }, task) => {
    if (status !== TaskStatus.Objected) return [];
    const words = findNote(reason, 'reason', { payPeriod, worker: address, task });
    return words === undefined ? [] : [{ task, words, deadline }];
  });
}
