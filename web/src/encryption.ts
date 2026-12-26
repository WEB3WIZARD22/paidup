// Hides and opens amounts in this browser. The work happens in the background, because it would freeze the page.
import type { Address, Hex, TypedDataDefinition } from 'viem';

import { NOT_LOADED, problemWords } from './permission-time.ts';
import { PlainProblem } from './use-wallet.ts';

/** A number that is locked in a box on the blockchain, and the contract that holds it. */
export type Box = { box: Hex; contract: Address };
export type Hidden = { box: Hex; proof: Hex };
/** Zama's signed answer to a yes or no question that everyone may open. */
export type SignedAnswer = { yes: boolean; proof: Hex };

type Jobs = {
  hide: { ask: { amount: bigint; contract: Address; user: Address }; result: Hidden };
  open: { ask: { boxes: Box[]; contracts: Address[]; user: Address }; result: bigint[] };
  openAnswer: { ask: { box: Hex }; result: SignedAnswer };
};
type Kind = keyof Jobs;
export type Job = { [K in Kind]: { kind: K } & Jobs[K]['ask'] }[Kind];

export type ToWorker =
  { prepare: true } | { id: number; job: Job } | { id: number; signature: Hex } | { id: number; refused: true };
export type FromWorker =
  | { downloaded: number }
  | { broken: true }
  | { id: number; sign: TypedDataDefinition }
  | { id: number; result: Jobs[Kind]['result'] }
  | { id: number; problem: string };

type Sign = (data: TypedDataDefinition) => Promise<Hex>;
type Waiting = { resolve: (result: never) => void; reject: (problem: unknown) => void; sign?: Sign };

const waiting = new Map<number, Waiting>();
let background: Worker | undefined;
let lastId = 0;
let downloaded = 0;
let onDownload: ((percent: number) => void) | undefined;

function fail(id: number, reason: string) {
  console.warn('The encryption did not work', reason);
  waiting.get(id)?.reject(new PlainProblem(problemWords(reason)));
  waiting.delete(id);
}

function askWallet(worker: Worker, id: number, data: TypedDataDefinition) {
  const job = waiting.get(id);
  if (!job?.sign) return;
  job.sign(data).then(
    (signature) => {
      worker.postMessage({ id, signature } satisfies ToWorker);
    },
    (error: unknown) => {
      worker.postMessage({ id, refused: true } satisfies ToWorker);
      waiting.delete(id);
      job.reject(error);
    },
  );
}

/** Gets ready to hide amounts early, while the employer is still typing. Opening amounts does not need this. */
export function prepareEncryption() {
  startBackground().postMessage({ prepare: true } satisfies ToWorker);
}

/** Gets ready to open amounts early, because on slow internet the program for it can take a minute to arrive. */
export function prepareOpening() {
  startBackground();
}

function startBackground() {
  if (background) return background;
  const worker = new Worker(new URL('./encryption.worker.ts', import.meta.url), { type: 'module' });
  /** This one still finishes what it is doing, but the next job gets a new one. */
  const replace = () => {
    if (background === worker) background = undefined;
    downloaded = 0;
  };
  worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if ('downloaded' in data) {
      downloaded = data.downloaded;
      onDownload?.(downloaded);
    } else if ('broken' in data) {
      replace();
    } else if ('sign' in data) {
      askWallet(worker, data.id, data.sign);
    } else if ('result' in data) {
      waiting.get(data.id)?.resolve(data.result as never);
      waiting.delete(data.id);
    } else fail(data.id, data.problem);
  });
  worker.addEventListener('error', ({ message }) => {
    replace();
    // Without a message, the file itself did not load. That also happens to a tab from before a new version.
    for (const id of waiting.keys()) fail(id, message || NOT_LOADED);
  });
  background = worker;
  return worker;
}

function start<K extends Kind>(job: { kind: K } & Jobs[K]['ask'], sign?: Sign) {
  lastId += 1;
  const id = lastId;
  return new Promise<Jobs[K]['result']>((resolve, reject) => {
    waiting.set(id, { resolve, reject, sign });
    startBackground().postMessage({ id, job: job as Job } satisfies ToWorker);
  });
}

/** What to say while the encryption gets ready. Without this, a slow download looks like a broken button. */
export const gettingReady = (percent: number) =>
  percent < 99
    ? `Getting the encryption ready, only the first time: ${String(percent)}%. Keep this page open. Your wallet opens by itself after this.`
    : 'Almost ready. On slow internet, the last part can take a few more minutes. Keep this page open.';

/**
 * Hides an amount that `user` will send to `contract`. Nobody else can use it, and it works nowhere else.
 * `onProgress` hears how far the encryption is, and 100 once it is ready.
 */
export function hide(amount: bigint, contract: Address, user: Address, onProgress: (percent: number) => void) {
  onDownload = onProgress;
  if (downloaded < 100) onProgress(downloaded);
  return start({ kind: 'hide', amount, contract, user });
}

/** Opens amounts that `user` may see. The wallet signs once for these contracts, until the page is closed. */
export const open = (boxes: Box[], contracts: Address[], user: Address, sign: Sign) =>
  start({ kind: 'open', boxes, contracts, user }, sign);

export const openAnswer = (box: Hex) => start({ kind: 'openAnswer', box });
