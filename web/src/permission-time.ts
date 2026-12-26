// Opening pay needs a signed permission that is valid for one day. All times here are in seconds.

export const PERMISSION_LASTS = 24 * 60 * 60;
/** Clocks are never exactly equal, so every limit keeps this distance. */
const SPARE = 5 * 60;
/** The background worker uses this as the reason when no permission can work. */
export const WRONG_CLOCK = 'WrongClock';

/**
 * When a permission starts, and how long it can be used. Zama's service compares it with the real time, but Zama's kit
 * also compares it with the clock of the device. Starting at the earlier of the two suits both.
 * Gives `undefined` if the device clock is about a day wrong or more, because then nothing suits both.
 */
export function permissionTime(deviceTime: number, blockTime: number) {
  const start = Math.min(deviceTime, blockTime) - SPARE;
  const usableFor = start + PERMISSION_LASTS - Math.max(deviceTime, blockTime) - SPARE;
  return usableFor > 0 ? { start, usableFor } : undefined;
}

/** Says in simple words why hiding or opening an amount did not work. */
export function problemWords(reason: string) {
  // The kit's words and the service's error names. A longer match, because other errors can mention startTimestamp too.
  const wrongTime = /startTimestamp is set in the future|request has expired|StartTimestampInFuture|RequestExpired/;
  if (reason.includes(WRONG_CLOCK) || wrongTime.test(reason)) {
    return 'Your device shows the wrong time. Set the right date and time on it, then try again.';
  }
  return 'Zama’s encryption service did not answer. Check your internet, then try again.';
}
