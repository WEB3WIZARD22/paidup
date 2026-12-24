// Says in simple words where a worker stands. Nothing here talks to the blockchain.
import { type PayPeriod, type Worker, isTooLate } from './pay-period.ts';

export const OfferStatus = { None: 0, Offered: 1, Accepted: 2, Declined: 3 } as const;

export type Standing = {
  title: string;
  meaning: string;
  /** Whether the worker can still accept or decline. */
  canAnswer: boolean;
};

type Period = Pick<PayPeriod, 'closed' | 'now' | 'payday' | 'started'>;

type Known = Pick<Worker, 'offerStatus' | 'earned' | 'collected' | 'collectBy'>;

export function standing({ closed, now, payday, started }: Period, worker: Known) {
  const { offerStatus, earned, collected, collectBy } = worker;
  const say = (title: string, meaning: string, canAnswer = false): Standing => ({ title, meaning, canAnswer });
  if (closed) return say('This pay period is over', 'Everything here is finished. You can still look at your pay.');
  if (started && earned > collected) {
    return say('Your pay is ready', 'You can collect what you earned right now.');
  }
  if (started && collectBy > 0) return say('Your work is done', 'There is nothing more to collect here.');
  if (started && now >= payday) {
    return say('Payday has passed', 'A task is not settled yet. If it is approved, you can still collect its pay.');
  }
  if (started)
    return say('Your pay is locked', 'You can start your tasks. As soon as one is approved, you can collect its pay.');
  if (isTooLate({ now, payday })) {
    return say('Too late to start', 'The pay was not fully funded in time. Do not start work.');
  }
  if (offerStatus === OfferStatus.Accepted) {
    return say('You accepted', 'Do not start work yet. Wait until this page says the pay is fully funded.');
  }
  if (offerStatus === OfferStatus.Declined) {
    return say('You declined', 'If the employer makes you a new offer, they will send you a new link.');
  }
  return say('You have an offer', 'Open your pay and read every task before you answer.', true);
}

/** Why the worker cannot accept yet, or `undefined` if they can. */
export function whyNotAccept(seenPay: boolean, seenTasks: boolean) {
  if (!seenTasks) return 'You can accept once the page shows your tasks.';
  if (!seenPay) return 'Open your pay first, so you know what you accept.';
  return undefined;
}
