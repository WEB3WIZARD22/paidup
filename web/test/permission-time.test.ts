import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { permissionTime, problemWords } from '../src/permission-time.ts';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2027, 0, 5, 12) / 1000;

void describe('the time of a permission to open pay', () => {
  void it('is valid for the device and for the blockchain, even when the device clock is wrong', () => {
    for (const wrongBy of [0, 4 * MINUTE, 6 * MINUTE, HOUR, 23 * HOUR, -4 * MINUTE, -6 * MINUTE, -HOUR, -23 * HOUR]) {
      const device = NOW + wrongBy;
      const time = permissionTime(device, NOW);
      assert.ok(time, `no permission when wrong by ${String(wrongBy)}`);
      // Zama's kit compares the start with the device clock, and Zama's service compares it with the real time.
      for (const clock of [device, NOW]) {
        assert.ok(time.start <= clock, `starts in the future when wrong by ${String(wrongBy)}`);
        assert.ok(time.start + DAY > clock + time.usableFor, `ends too early when wrong by ${String(wrongBy)}`);
      }
      assert.ok(time.usableFor > 0);
    }
  });

  void it('does not exist when the device clock is a day wrong', () => {
    for (const wrongBy of [DAY, 25 * HOUR, 400 * DAY, -DAY, -25 * HOUR]) {
      assert.equal(permissionTime(NOW + wrongBy, NOW), undefined);
    }
  });
});

void describe('the words when the encryption did not work', () => {
  void it('blames the clock only when the time was the problem', () => {
    const kit = ['Error: startTimestamp is set in the future', 'Error: request has expired', 'WrongClock'];
    for (const reason of [...kit, 'reverted with custom error CleartextErrorStartTimestampInFuture']) {
      assert.match(problemWords(reason), /date and time/, reason);
    }
    for (const reason of [
      'TypeError: Failed to fetch',
      'Error: Zama’s service answered 503.',
      '',
      'args: startTimestamp: 1',
    ]) {
      assert.match(problemWords(reason), /Check your internet/, reason);
    }
  });
});
