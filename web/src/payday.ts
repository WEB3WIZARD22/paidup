// What happens from payday on: workers collect, then the employer closes. Nothing here talks to the blockchain.
import { type PayPeriod, type Worker, moment } from './pay-period.ts';

type Earner = Pick<Worker, 'earned' | 'collected' | 'collectBy'>;
type Period = Pick<PayPeriod, 'closed' | 'now' | 'payday'>;

/** The contract counts in hundredths of a percent. */
export const percent = (hundredths: number) => `${String(hundredths / 100)}%`;

/** What the next collection pays. It rounds down like the contract, so the page never promises too much. */
export function due(pay: bigint, { earned, collected }: Pick<Earner, 'earned' | 'collected'>) {
  const part = (hundredths: number) => (pay * BigInt(hundredths)) / 10_000n;
  return part(earned) - part(collected);
}

export type Payday = { title: string; text: string; canCollect: boolean };

/** Where a worker stands with collecting. */
export function yourPayday({ closed, now, payday }: Period, { earned, collected, collectBy }: Earner): Payday {
  const say = (title: string, text: string, canCollect = false): Payday => ({ title, text, canCollect });
  if (!closed && now < payday) {
    const soFar = earned > 0 ? `So far you earned ${percent(earned)} of your pay.` : 'No task is approved yet.';
    return say('Payday', `${soFar} You can collect from ${moment(payday)}.`);
  }
  if (!closed && earned > collected) {
    const ready =
      collected > 0
        ? `Another ${percent(earned - collected)} of your pay is ready. You already collected ${percent(collected)}.`
        : `You earned ${percent(earned)} of your pay.`;
    return say('Collect your pay', `${ready} ${howLong(now, collectBy)}`, true);
  }
  if (!closed && collectBy === 0) {
    const soFar = collected > 0 ? `You collected ${percent(collected)} of your pay. ` : '';
    return say('Not finished yet', `${soFar}A task is not settled yet. Come back when it is.`);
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
export function collectFirst(
  { started, now, payday }: Pick<PayPeriod, 'started' | 'now' | 'payday'>,
  { earned }: Earner,
) {
  return started && now >= payday && earned > 0;
}

function howLong(now: number, collectBy: number) {
  if (collectBy === 0) return 'A task is not settled yet. You can come back for that part once it is.';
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

/** Whether a worker already collected, for the employer. Before payday there is nothing to say. */
export function collectNews({ now, payday, started }: Pick<PayPeriod, 'now' | 'payday' | 'started'>, worker: Earner) {
  if (!started || now < payday || worker.earned === 0) return '';
  return worker.earned === worker.collected ? 'Collected everything earned' : 'Has not collected everything yet';
}
