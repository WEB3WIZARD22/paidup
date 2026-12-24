import { useEffect, useState } from 'react';
import type { Address } from 'viem';

import { isPaidUp, readPayPeriod } from './chain.ts';
import type { PayPeriod } from './pay-period.ts';

const REFRESH_EVERY = 20_000;

export type Reading =
  | { state: 'loading' }
  | { state: 'not PaidUp' }
  | { state: 'no connection' }
  /** `stale` means the last refresh did not work, so this may be out of date. */
  | { state: 'ready'; period: PayPeriod; stale: boolean };

/** Reads the pay period, and reads it again every 20 seconds while someone is looking at the page. */
export function usePayPeriod(address: Address) {
  const [reading, setReading] = useState<Reading>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let left = false;
    let timer: number | undefined;
    let genuine = false;

    async function read() {
      try {
        // Both start together to save time, but nothing is shown until PaidUp's factory says it made this.
        const readingPeriod = readPayPeriod(address);
        readingPeriod.catch(() => undefined);
        genuine ||= await isPaidUp(address);
        if (!genuine) {
          if (!left) setReading({ state: 'not PaidUp' });
          return;
        }
        const period = await readingPeriod;
        if (!left) setReading({ state: 'ready', period, stale: false });
      } catch (error) {
        console.warn('Could not read the blockchain', error);
        if (!left)
          setReading((last) => (last.state === 'ready' ? { ...last, stale: true } : { state: 'no connection' }));
      }
      if (!left) timer = window.setTimeout(refresh, REFRESH_EVERY);
    }
    function refresh() {
      if (document.hidden) timer = window.setTimeout(refresh, REFRESH_EVERY);
      else void read();
    }
    void read();
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [address, attempt]);

  // A new link in the same tab usually means that something changed on the blockchain too.
  useEffect(() => {
    const update = () => {
      setAttempt((count) => count + 1);
    };
    window.addEventListener('hashchange', update);
    return () => {
      window.removeEventListener('hashchange', update);
    };
  }, []);

  /** Reads again now, and keeps showing the last answer until the new one is here. */
  const refresh = () => {
    setAttempt((count) => count + 1);
  };
  const tryAgain = () => {
    setReading({ state: 'loading' });
    refresh();
  };
  return { reading, refresh, tryAgain };
}
