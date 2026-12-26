import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type Draft, checkDraft, paydayMoment } from '../src/new-pay-period.ts';
import { walletProblem } from '../src/use-wallet.ts';

const NOW = Date.UTC(2027, 0, 1, 23, 30) / 1000;
const good: Draft = { payday: '2027-01-29', collectionDays: 28 };
const problems = (change: Partial<Draft>) => checkDraft({ ...good, ...change }, NOW).problems;

void describe('a new pay period', () => {
  void it('turns good answers into settings for the contract', () => {
    assert.deepEqual(checkDraft(good, NOW), {
      problems: {},
      settings: { payday: Date.UTC(2027, 0, 29, 12) / 1000, collectionTime: 28 * 24 * 60 * 60 },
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

  void it('never gives settings for a payday that is wrong', () => {
    for (const payday of ['', '2027-01-01', '2028-01-02']) {
      assert.equal(checkDraft({ ...good, payday }, NOW).settings, undefined, payday);
    }
  });
});

void it('explains what went wrong in the wallet', () => {
  const refused = new Error('wrapped', { cause: Object.assign(new Error('no'), { code: 4001 }) });
  assert.match(walletProblem(refused), /You said no/);
  assert.match(walletProblem(new Error('insufficient funds for gas')), /not have enough test BNB/);
  assert.match(walletProblem('strange'), /did not work/);
});
