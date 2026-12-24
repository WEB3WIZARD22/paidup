import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Draft, checkDraft, paydayMoment } from '../src/new-pay-period.ts';
import { walletProblem } from '../src/use-wallet.ts';

const EMPLOYER = '0x7fB1e8F7221755d10AbB0404d6F0Eb13af939742';
const NEUTRAL = '0x001eF9d31fC1448cdB97EE8F356bF890E511eA9e';
const NOW = Date.UTC(2027, 0, 1, 23, 30) / 1000;
const good: Draft = { payday: '2027-01-29', collectionDays: 28, neutralPerson: NEUTRAL };
const problems = (change: Partial<Draft>) => checkDraft({ ...good, ...change }, EMPLOYER, NOW).problems;

void describe('a new pay period', () => {
  void it('turns good answers into settings for the contract', () => {
    assert.deepEqual(checkDraft({ ...good, neutralPerson: ` ${NEUTRAL} ` }, EMPLOYER, NOW), {
      problems: {},
      settings: { payday: Date.UTC(2027, 0, 29, 12) / 1000, collectionTime: 28 * 24 * 60 * 60, neutralPerson: NEUTRAL },
    });
  });

  void it('refuses a payday that is missing, too early or too far away', () => {
    assert.equal(paydayMoment(''), undefined);
    assert.match(problems({ payday: '' }).payday ?? '', /Choose a date/);
    assert.match(problems({ payday: '2027-01-01' }).payday ?? '', /after today/);
    assert.equal(problems({ payday: '2027-01-02' }).payday, undefined);
    assert.equal(problems({ payday: '2028-01-01' }).payday, undefined);
    assert.match(problems({ payday: '2028-01-02' }).payday ?? '', /within one year/);
  });

  void it('refuses a neutral person who is nobody, mistyped or the employer', () => {
    assert.match(problems({ neutralPerson: '' }).neutralPerson ?? '', /Enter a wallet/);
    assert.match(problems({ neutralPerson: `0x${'0'.repeat(40)}` }).neutralPerson ?? '', /Enter a wallet/);
    assert.match(problems({ neutralPerson: NEUTRAL.replace('eF9', 'EF9') }).neutralPerson ?? '', /typing mistake/);
    assert.match(problems({ neutralPerson: EMPLOYER.toLowerCase() }).neutralPerson ?? '', /your own wallet/);
  });
});

void it('explains what went wrong in the wallet', () => {
  const refused = new Error('wrapped', { cause: Object.assign(new Error('no'), { code: 4001 }) });
  assert.match(walletProblem(refused), /You said no/);
  assert.match(walletProblem(new Error('insufficient funds for gas')), /not have enough test BNB/);
  assert.match(walletProblem('strange'), /did not work/);
});
