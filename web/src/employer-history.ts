// Adds up how an employer treated the tasks in all of their pay periods. Nothing here talks to the blockchain.
import { zeroHash } from 'viem';

import { type PayPeriod, TaskStatus } from './pay-period.ts';

export type History = {
  /** Pay periods that were fully funded, so work could start. */
  funded: number;
  approved: number;
  /** Sent back, and not paid because no better proof came. Tasks without any proof are not the employer's doing. */
  refused: number;
  /** Tasks where the worker disagreed, however it ended. */
  disputed: number;
};

export function historyOf(periods: Pick<PayPeriod, 'started' | 'workers'>[]): History {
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
