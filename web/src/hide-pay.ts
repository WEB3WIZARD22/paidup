// Hides a pay amount in this browser, so the amount itself never leaves it.
import type { Address, Hex } from 'viem';

import { PlainProblem } from './use-wallet.ts';

export type Hidden = { encryptedPay: Hex; inputProof: Hex };
export type ToWorker = { id: number; pay: bigint; contract: Address; employer: Address };
export type FromWorker = { downloaded: number } | { id: number; hidden: Hidden } | { id: number; problem: string };

type Waiting = { resolve: (hidden: Hidden) => void; reject: (problem: Error) => void };
const waiting = new Map<number, Waiting>();
let background: Worker | undefined;
let lastId = 0;
let downloaded = 0;
let onDownload: ((percent: number) => void) | undefined;

function fail(id: number, reason: string) {
  console.warn('Could not hide the pay', reason);
  waiting
    .get(id)
    ?.reject(
      new PlainProblem(
        'Zama’s encryption service did not answer, so nothing was sent. Check your internet, then try again.',
      ),
    );
  waiting.delete(id);
}

/** Starts the background work early, so it is ready when the employer presses the button. */
export function prepareToHide() {
  if (background) return background;
  background = new Worker(new URL('./hide-pay.worker.ts', import.meta.url), { type: 'module' });
  background.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if ('downloaded' in data) {
      downloaded = data.downloaded;
      onDownload?.(downloaded);
    } else if ('hidden' in data) {
      waiting.get(data.id)?.resolve(data.hidden);
      waiting.delete(data.id);
    } else fail(data.id, data.problem);
  });
  background.addEventListener('error', ({ message }) => {
    background = undefined;
    for (const id of waiting.keys()) fail(id, message);
  });
  return background;
}

/** `onProgress` hears how much of the encryption file has arrived, but only while it is still downloading. */
export function hidePay(pay: bigint, contract: Address, employer: Address, onProgress: (percent: number) => void) {
  lastId += 1;
  const id = lastId;
  onDownload = onProgress;
  if (downloaded > 0 && downloaded < 100) onProgress(downloaded);
  return new Promise<Hidden>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    prepareToHide().postMessage({ id, pay, contract, employer } satisfies ToWorker);
  });
}
