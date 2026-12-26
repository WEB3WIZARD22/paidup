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
  /** The worker disagreed, so the contract split the task's pay in half. */
  Split: 5,
} as const;

export type Task = {
  share: number;
  status: number;
  /** How many times the worker sent new proof after it was sent back. */
  resent: number;
  /** The last moment to review (sent), or to fix or disagree (sent back). */
  deadline: number;
  /** The fingerprints of the proof, and of the reason it was sent back. */
  proof: `0x${string}`;
  reason: `0x${string}`;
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
/** The contract's own limits: the time to work before payday, and how often new proof can be sent for one task. */
const WORK_TIME = 3 * DAY;
const MOST_RESENDS = 2;

type Clock = Pick<PayPeriod, 'now' | 'payday'>;
/** The last moment at which the pay can become fully funded. */
export const startBy = (payday: number) => payday - WORK_TIME;
export const isTooLate = ({ now, payday }: Clock) => now > startBy(payday);
function whyTooLate(clock: Clock) {
  if (!isTooLate(clock)) return undefined;
  const why = clock.now >= clock.payday ? 'Payday has passed' : 'Payday is less than 3 days away';
  return `${why}, so this pay period can no longer start.`;
}

export const canResend = ({ resent }: Pick<Task, 'resent'>) => resent < MOST_RESENDS;
/** What a worker can still do with a task that was sent back. */
export function sentBackNote({ resent, deadline }: Pick<Task, 'resent' | 'deadline'>) {
  const until = moment(deadline);
  if (!canResend({ resent })) {
    return `You already sent new proof ${String(MOST_RESENDS)} times, which is the most for one task. Disagree before ${until} to earn half of it. After that, this task is not paid.`;
  }
  const left = MOST_RESENDS - resent;
  return `Send new proof or disagree before ${until}. After that, this task is not paid. You can send new proof ${left === 1 ? '1 more time' : `${String(left)} more times`}.`;
}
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
      'All the pay for this team is already locked. Workers can collect the pay for a task as soon as it is approved.';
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
    const tooLate = whyTooLate(period);
    const meaning = tooLate
      ? `The locked money did not cover this team’s pay. ${tooLate}`
      : 'The locked money does not cover this team’s pay. Work should wait until it does.';
    return { look: 'short', title: 'Not enough money', meaning, checked };
  }
  return { look: 'empty', title: 'Not checked yet', meaning: whyNotChecked(period), checked: 'No answer so far' };
}

function whyNotChecked(period: PayPeriod) {
  const { acceptedCount, checkedAt, workers } = period;
  const tooLate = whyTooLate(period);
  if (tooLate) return tooLate;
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
  5: { words: 'split in half', tone: 'waiting' },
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
    // A pay period can close before payday, once every task is settled and everyone has collected.
    { label: 'Payday', when: moment(payday), done: closed || now >= payday },
  ];
  if (!started) return list;

  const everyoneSettled = workers.every(({ collectBy }) => collectBy > 0);
  const everyoneCollected = everyoneSettled && workers.every(({ collected, earned }) => collected === earned);
  if (everyoneCollected) {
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
export function whyNotPaid({ proof }: Pick<Task, 'proof'>) {
  if (proof === zeroHash) return 'No proof was sent before payday, so this task is not paid.';
  return 'The time ran out after this was sent back, so this task is not paid.';
}
