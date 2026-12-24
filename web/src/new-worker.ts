// Checks what an employer typed for a new worker, before anything is hidden or sent.
import { type Address, getAddress, isAddressEqual } from 'viem';

import type { AgreedTask } from './agreement.ts';
import { readDollars } from './dollars.ts';
import type { PayPeriod } from './pay-period.ts';
import { hidesSomething, visibleText } from './visible-text.ts';
import { walletAddressProblem } from './wallet-address.ts';

export const MOST_TASKS = 50;
const MOST_WORKERS = 50;

export type TaskDraft = { id: number; task: string; doneWhen: string; proof: string; share: string };
export type WorkerDraft = { name: string; wallet: string; pay: string; tasks: TaskDraft[] };
export type WorkerProblems = { wallet?: string; pay?: string; tasks?: string };
export type NewWorker = { name: string; wallet: Address; pay: bigint; tasks: AgreedTask[] };

const readShare = (text: string) => (/^\d{1,3}$/.test(text.trim()) ? Number(text) : 0);

export const sharesTotal = (tasks: TaskDraft[]) => tasks.reduce((sum, { share }) => sum + readShare(share), 0);

export function sharesNote(tasks: TaskDraft[]) {
  const total = sharesTotal(tasks);
  if (total === 100) return 'The shares add up to 100%.';
  const difference = total < 100 ? `${String(100 - total)}% is left` : `${String(total - 100)}% too much`;
  return `The shares add up to ${String(total)}%, so ${difference}.`;
}

type Period = Pick<PayPeriod, 'employer' | 'neutralPerson'> & { workers: { address: string }[] };

function walletProblem(wallet: string, { employer, neutralPerson, workers }: Period) {
  const problem = walletAddressProblem(wallet);
  if (problem) return problem;
  const is = (other: string) => isAddressEqual(wallet as Address, other as Address);
  if (is(employer)) return 'This is your own wallet. Enter the worker’s wallet.';
  if (is(neutralPerson)) return 'This is the neutral person’s wallet. They cannot also be a worker.';
  if (workers.some(({ address }) => is(address))) {
    return 'This worker is already on the team. To change their offer, remove them first.';
  }
  if (workers.length >= MOST_WORKERS) return `A team can have at most ${String(MOST_WORKERS)} workers.`;
  return undefined;
}

function tasksProblem(tasks: TaskDraft[]) {
  const unfinished = tasks.findIndex(({ task, doneWhen, proof }) => ![task, doneWhen, proof].every(visibleText));
  if (unfinished >= 0) return `Fill in every box of task ${String(unfinished + 1)}.`;
  // The worker's page refuses these, because nobody can see what they say.
  const hiding = tasks.findIndex(({ task, doneWhen, proof }) => [task, doneWhen, proof].some(hidesSomething));
  if (hiding >= 0)
    return `Task ${String(hiding + 1)} has hidden characters in it. Type it yourself instead of pasting it.`;
  const unclear = tasks.findIndex(({ share }) => readShare(share) === 0);
  if (unclear >= 0) return `Give task ${String(unclear + 1)} a share of at least 1%, as a whole number.`;
  if (sharesTotal(tasks) !== 100) return 'The shares must add up to exactly 100%.';
  return undefined;
}

export function checkWorker(draft: WorkerDraft, period: Period): { problems: WorkerProblems; worker?: NewWorker } {
  const wallet = draft.wallet.trim();
  const pay = readDollars(draft.pay);
  const problems: WorkerProblems = {};
  const wrongWallet = walletProblem(wallet, period);
  if (wrongWallet) problems.wallet = wrongWallet;
  if (!pay) problems.pay = 'Enter an amount above zero, such as 200 or 99.50.';
  const wrongTasks = tasksProblem(draft.tasks);
  if (wrongTasks) problems.tasks = wrongTasks;
  if (!pay || wrongWallet || wrongTasks) return { problems };

  const tasks = draft.tasks.map(({ task, doneWhen, proof, share }) => ({
    task: task.trim(),
    doneWhen: doneWhen.trim(),
    proof: proof.trim(),
    share: readShare(share),
  }));
  return { problems, worker: { name: draft.name.trim(), wallet: getAddress(wallet), pay, tasks } };
}
