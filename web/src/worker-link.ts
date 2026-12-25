// What an employer's private link for one worker holds.
import { findAgreement } from './agreement.ts';
import { TaskStatus, type Worker } from './pay-period.ts';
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
