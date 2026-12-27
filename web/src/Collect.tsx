import { useState } from 'react';
import type { Address } from 'viem';

import { PRIVATE_DOLLAR, collectPay, readBalanceBox, signWithWallet } from './chain.ts';
import { writeDollars } from './dollars.ts';
import { open } from './encryption.ts';
import { useAsking, useSending } from './parts.tsx';
import type { PayPeriod, Worker } from './pay-period.ts';
import { due, firstToAnswer, yourPay } from './payday.ts';
import type { Connection } from './use-wallet.ts';

type Props = {
  period: PayPeriod;
  worker: Worker;
  /** The worker's full pay, while it is open. */
  pay: bigint | undefined;
  /** Whether the worker wants every amount hidden. */
  covered: boolean;
  /** Whether the tasks are on this page, so the worker can answer here. */
  withTasks: boolean;
  connection: Connection;
  refresh: () => void;
};

/** Where a task is on the page. */
export const taskId = (task: number) => `task-${String(task + 1)}`;

/** Where a worker collects their pay, as soon as a task is approved. */
export function Collect({ period, worker, pay, covered, withTasks, connection, refresh }: Props) {
  const { asking, problem, status, send } = useSending(refresh);
  const { title, text, canCollect } = yourPay(period, worker);
  const toAnswer = firstToAnswer(period, worker);
  return (
    <section className="panel answer">
      <h2>{title}</h2>
      {toAnswer && <p className="warning">{toAnswer.words}</p>}
      {toAnswer && withTasks && (
        <button
          type="button"
          className="plain"
          onClick={() => {
            showTask(toAnswer.task);
          }}
        >
          Go to task {toAnswer.task + 1}
        </button>
      )}
      <p>{text}</p>
      {canCollect && (
        <>
          <button
            type="button"
            className="main-button"
            disabled={asking}
            onClick={() => {
              send(async (onSent) => {
                await collectPay(connection, period.address as Address, onSent);
                return 'Your pay is in your wallet, as private test dollars.';
              });
            }}
          >
            {pay === undefined || covered ? 'Collect my pay' : `Collect $${writeDollars(due(pay, worker))}`}
          </button>
          <p className="note">
            Everyone can see that you collected, but not how much. It costs a tiny fee in free test BNB.
          </p>
        </>
      )}
      <p role="status">{status}</p>
      <p className="problem" role="alert">
        {problem}
      </p>
      {worker.collected > 0 && (
        <Balance key={`${String(worker.collected)} ${String(covered)}`} period={period} connection={connection} />
      )}
    </section>
  );
}

/** Not a normal link, because that would replace the private words in the page's address. */
function showTask(task: number) {
  const place = document.getElementById(taskId(task));
  place?.scrollIntoView();
  place?.focus({ preventScroll: true });
}

/** Most wallets cannot show private dollars, so the worker can look here. */
function Balance({ period, connection }: Pick<Props, 'period' | 'connection'>) {
  const [balance, setBalance] = useState<bigint>();
  const { asking, problem, ask } = useAsking();
  if (balance !== undefined) {
    return (
      <p role="status">
        <strong>${writeDollars(balance)}</strong> in private test dollars is in your wallet.
      </p>
    );
  }
  return (
    <>
      <button
        type="button"
        className="plain"
        disabled={asking}
        onClick={() => {
          ask(async () => {
            const box = await readBalanceBox(connection.account);
            const contracts = [period.address as Address, PRIVATE_DOLLAR] as Address[];
            const sign = (data: Parameters<typeof signWithWallet>[1]) => signWithWallet(connection, data);
            const [amount] = await open([{ box, contract: PRIVATE_DOLLAR }], contracts, connection.account, sign);
            setBalance(amount);
          });
        }}
      >
        {asking ? 'Opening…' : 'See the money in my wallet'}
      </button>
      <p className="problem" role="alert">
        {problem}
      </p>
    </>
  );
}
