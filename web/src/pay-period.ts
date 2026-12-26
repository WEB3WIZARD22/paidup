// Turns what the contract says into words for the public page. Nothing here talks to the blockchain.
import { zeroHash } from 'viem';

export const Badge = { NotChecked: 0, NotEnoughMoney: 1, FullyFunded: 2 } as const;
const ACCEPTED = 2;
export const TaskStatus = {
  Open: 0,
  Submitted: 1,
  Objected: 2,
  Approved: 3,
  Rejected: 4,
  Disputed: 5,
  Split: 6,
} as const;

/** An address that nobody controls. With it, no person decides disputes: the contract splits the task's pay in half. */
export const NOBODY = '0x000000000000000000000000000000000000dEaD';
/** The wallet of the person who decides disputes, which only older pay periods and ones made outside this website have. */
export const decider = ({ neutralPerson }: Pick<PayPeriod, 'neutralPerson'>) =>
  neutralPerson.toLowerCase() === NOBODY.toLowerCase() ? undefined : neutralPerson;

export type Task = {
  share: number;
  status: number;
  /** The last moment to review (sent), to fix or disagree (sent back), or until the split (disputed). */
  deadline: number;
  /** The fingerprints of the proof, and of the reason it was sent back. */
  proof: `0x${string}`;
  reason: `0x${string}`;
  /** Not all zeros once the worker disagreed, also after the dispute is over. */
  reply: `0x${string}`;
};
export type Worker = {
  address: string;
  offerStatus: number;
  /** The fingerprint of the work agreement. */
  agreement: `0x${string}`;
  /** The locked box that holds this worker's pay. */
  payBox: `0x${string}`;
  tasks: Task[];
  /** Hundredths of a percent, like in the contract. */
  earned: number;
  collected: number;
  /** The last moment this worker's pay is kept for them, or zero while a task is not settled. */
  collectBy: number;
};
/** Every moment is in seconds, like on the blockchain. */
export type PayPeriod = {
  address: string;
  employer: string;
  neutralPerson: string;
  payday: number;
  collectionTime: number;
  started: boolean;
  closed: boolean;
  acceptedCount: number;
  badge: number;
  checkedAt: number;
  /** The box that holds the locked amount. It is all zeros while nothing is locked. */
  lockedBox: `0x${string}`;
  workers: Worker[];
  now: number;
};

const DAY = 24 * 60 * 60;
const inUtc = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' });
  return (seconds: number) => formatter.format(seconds * 1000);
};
export const date = inUtc({ day: 'numeric', month: 'short', year: 'numeric' });
export const weekday = inUtc({ weekday: 'long' });
export const time = inUtc({ hour: '2-digit', minute: '2-digit' });
export const moment = (seconds: number) => `${date(seconds)}, ${time(seconds)} UTC`;

export function duration(seconds: number) {
  const days = Math.round(seconds / DAY);
  if (days % 7 !== 0) return `${String(days)} days`;
  return days === 7 ? '1 week' : `${String(days / 7)} weeks`;
}

export const shorten = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export type Look = 'funded' | 'short' | 'empty';
export type Verdict = { look: Look; title: string; meaning: string; checked: string };

export function verdict(period: PayPeriod): Verdict {
  const { badge, checkedAt, closed, now, payday } = period;
  const paydayPassed = now >= payday;
  const checked = `Checked on ${moment(checkedAt)}`;

  if (badge === Badge.FullyFunded) {
    let meaning =
      'All the pay for this team is already locked. Workers collect it from payday, for the work that is approved.';
    if (paydayPassed)
      meaning =
        'All the pay for this team was locked before the work started. Workers can now collect what they earned.';
    if (closed) {
      meaning =
        'This pay period is over. All the pay was locked before the work started, and what was left has gone back to the employer.';
    }
    return { look: 'funded', title: 'Fully funded', meaning, checked };
  }
  if (badge === Badge.NotEnoughMoney) {
    const meaning = paydayPassed
      ? 'The locked money did not cover this team’s pay. Payday has passed, so this pay period can no longer start.'
      : 'The locked money does not cover this team’s pay. Work should wait until it does.';
    return { look: 'short', title: 'Not enough money', meaning, checked };
  }
  return { look: 'empty', title: 'Not checked yet', meaning: whyNotChecked(period), checked: 'No answer so far' };
}

function whyNotChecked({ acceptedCount, checkedAt, now, payday, workers }: PayPeriod) {
  if (now >= payday) return 'Payday has passed, so this pay period can no longer start.';
  if (workers.length === 0) return 'The employer has not added any workers yet.';
  if (acceptedCount < workers.length) return 'The pay can be checked once every worker has accepted their offer.';
  if (checkedAt > 0) return 'The pay has been compared with the locked money, but the answer is not published yet.';
  return 'Every worker has accepted, but nobody has checked the locked money yet.';
}

export type Tone = 'done' | 'waiting' | 'problem' | 'open';
const TASKS: Record<number, { words: string; tone: Tone } | undefined> = {
  0: { words: 'not sent', tone: 'open' },
  1: { words: 'in review', tone: 'waiting' },
  2: { words: 'sent back', tone: 'problem' },
  3: { words: 'approved', tone: 'done' },
  4: { words: 'not approved', tone: 'problem' },
  5: { words: 'in dispute', tone: 'waiting' },
  6: { words: 'split in half', tone: 'waiting' },
};
const taskLook = (status: number) => TASKS[status] ?? { words: 'unknown', tone: 'open' as const };

export type Part = { share: number; words: string; tone: Tone };

/** A worker's tasks, with the ones that stand at the same point added together. */
export function progress(tasks: Pick<Task, 'share' | 'status'>[]): Part[] {
  const parts = new Map<string, Part>();
  for (const { share, status } of tasks) {
    const { words, tone } = taskLook(status);
    const share_ = (parts.get(words)?.share ?? 0) + share;
    parts.set(words, { share: share_, words, tone });
  }
  return [...parts.values()];
}

/** How many tasks wait for the employer to look at the proof. */
export const tasksToReview = ({ workers }: Pick<PayPeriod, 'workers'>) =>
  workers.flatMap(({ tasks }) => tasks).filter(({ status }) => status === TaskStatus.Submitted).length;

export function workerStatus(worker: Worker, started: boolean) {
  if (worker.offerStatus !== ACCEPTED) return worker.offerStatus === 3 ? 'Declined the offer' : 'Has not accepted yet';
  if (!started) return 'Accepted. Work has not started';
  return progress(worker.tasks)
    .map(({ share, words }) => `${String(share)}% ${words}`)
    .join(', ');
}

export type Step = { label: string; when: string; done: boolean };

export function steps(period: PayPeriod): Step[] {
  const { acceptedCount, badge, checkedAt, closed, now, payday, started, workers } = period;
  const everyoneAccepted = workers.length > 0 && acceptedCount === workers.length;
  const list: Step[] = [
    {
      label: everyoneAccepted ? 'Every worker accepted' : 'Workers accept their pay',
      when: `${String(acceptedCount)} of ${String(workers.length)}`,
      done: everyoneAccepted,
    },
    {
      label: started ? 'The pay was fully funded' : 'The pay is fully funded',
      when: badge === Badge.NotChecked ? 'Not checked' : moment(checkedAt),
      done: started,
    },
    { label: 'Payday', when: moment(payday), done: now >= payday },
  ];
  if (!started) return list;

  const everyoneSettled = workers.every(({ collectBy }) => collectBy > 0);
  const everyoneCollected = everyoneSettled && workers.every(({ collected, earned }) => collected === earned);
  if (everyoneCollected && now >= payday) {
    list.push({ label: 'Workers collected what they earned', when: 'Done', done: true });
  } else {
    const last = Math.max(...workers.map(({ collectBy }) => collectBy));
    const when = everyoneSettled ? `Until ${moment(last)}` : 'Some tasks are not settled';
    list.push({ label: 'Workers collect what they earned', when, done: closed });
  }
  list.push({
    label: closed ? 'The pay period closed' : 'The pay period closes',
    when: closed ? 'Done' : 'Not yet',
    done: closed,
  });
  return list;
}

/** Says why a task that was not approved earns nothing. */
export function whyNotPaid({ proof, reply }: Pick<Task, 'proof' | 'reply'>) {
  if (proof === zeroHash) return 'No proof was sent before payday, so this task is not paid.';
  if (reply !== zeroHash) return 'You disagreed, and the neutral person did not approve this task, so it is not paid.';
  return 'The time ran out after this was sent back, so this task is not paid.';
}
