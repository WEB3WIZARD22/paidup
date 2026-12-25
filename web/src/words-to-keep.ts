// Decides which words from a link may be saved in this browser. Anyone can make a link, so without this check a link
// could fill the browser's storage with junk, and then there would be no space left to save real proof.
import { offeredTasks } from './agreement.ts';
import type { Task, Worker } from './pay-period.ts';
import { type NoteKind, readNote } from './task-notes.ts';
import { fingerprintOf } from './words.ts';

type Known = Pick<Worker, 'address' | 'agreement'> & { tasks: Pick<Task, 'share' | 'proof' | 'reason'>[] };

/** Only an agreement, proof or reason of these workers, and only if its fingerprint is on the blockchain. */
export function wordsToKeep(texts: string[], payPeriod: string, workers: Known[]) {
  return texts.filter((text) => {
    const fingerprint = fingerprintOf(text);
    return workers.some((worker) => {
      if (worker.agreement === fingerprint) return offeredTasks(text, payPeriod, worker) !== undefined;
      return worker.tasks.some(({ proof, reason }, task) => {
        const place = { payPeriod, worker: worker.address, task };
        const is = (kind: NoteKind) => readNote(text, kind, place) !== undefined;
        return (proof === fingerprint && is('proof')) || (reason === fingerprint && is('reason'));
      });
    });
  });
}
