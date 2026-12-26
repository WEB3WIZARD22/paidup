// How a pay period ends: workers collect what they earned, then the employer closes. Nothing here talks to the blockchain.
import { type PayPeriod, type Worker, moment } from './pay-period.ts';

type Earner = Pick<Worker, 'earned' | 'collected' | 'collectBy'>;
type Period = Pick<PayPeriod, 'closed' | 'now'>;

/** The contract counts in hundredths of a percent. */
export const percent = (hundredths: number) => `${String(hundredths / 100)}%`;

/** What the next collection pays. It rounds down like the contract, so the page never promises too much. */
export function due(pay: bigint, { earned, collected }: Pick<Earner, 'earned' | 'collected'>) {
  const part = (hundredths: number) => (pay * BigInt(hundredths)) / 10_000n;
  return part(earned) - part(collected);
}

export type Collecting = { title: string; text: string; canCollect: boolean };

/** Where a worker stands with collecting. */
export function yourPay({ closed, now }: Period, { earned, collected, collectBy }: Earner): Collecting {
  const say = (title: string, text: string, canCollect = false): Collecting => ({ title, text, canCollect });
  if (!closed && earned > collected) {
    const ready =
      collected > 0
        ? `Another ${percent(earned - collected)} of your pay is ready. You already collected ${percent(collected)}.`
        : `You earned ${percent(earned)} of your pay.`;
    return say('Collect your pay', `${ready} ${howLong(now, collectBy)}`, true);
  }
  if (!closed && collectBy === 0) {
    const soFar = collected > 0 ? `You collected ${percent(collected)} of your pay so far. ` : '';
    return say('Your pay', `${soFar}As soon as a task is approved, you can collect its pay here.`);
  }
  if (earned > collected) {
    return say(
      'The time is over',
      `You earned ${percent(earned)} of your pay and collected ${percent(collected)}. The rest went back to the employer.`,
    );
  }
  if (earned === 0) return say('Nothing to collect', 'None of your tasks were approved.');
  return say('You have been paid', `You collected ${percent(earned)} of your pay. That is everything you earned.`);
}

/** Whether collecting comes before the tasks on a phone. It stays there afterwards, so the news about it does too. */
export const collectFirst = ({ started }: Pick<PayPeriod, 'started'>, { earned }: Earner) => started && earned > 0;

function howLong(now: number, collectBy: number) {
  if (collectBy === 0) return 'You can collect now, and come back when another task is approved.';
  if (now > collectBy) return 'Your time is over, so collect now, before the employer closes the pay period.';
  return `Collect it before ${moment(collectBy)}. After that, the employer can take it back.`;
}

/** Workers who earned something and did not collect all of it. */
export const notCollected = ({ workers }: { workers: Worker[] }) =>
  workers.filter(({ earned, collected }) => earned !== collected);

/** Why the employer cannot close yet, or `undefined` if they can. The contract has the same rules. */
export function whyNotClose({ now, workers }: Pick<PayPeriod, 'now' | 'workers'>) {
  if (workers.some(({ collectBy }) => collectBy === 0)) return 'You can close once every task is settled.';
  const waiting = notCollected({ workers }).filter(({ collectBy }) => now <= collectBy);
  if (waiting.length === 0) return undefined;
  const last = Math.max(...waiting.map(({ collectBy }) => collectBy));
  return `You can close once every worker has collected, or after ${moment(last)}.`;
}

/** Whether a worker already collected, for the employer. */
export function collectNews({ earned, collected, collectBy }: Earner) {
  if (earned === 0) return '';
  if (earned !== collected) return 'Has not collected everything yet';
  return collectBy === 0 ? 'Collected everything earned so far' : 'Collected everything earned';
}
