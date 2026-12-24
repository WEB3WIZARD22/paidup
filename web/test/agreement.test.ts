import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  type AgreedTask,
  fingerprintOf,
  offeredTasks,
  privateLink,
  readAgreement,
  textInLink,
  writeAgreement,
} from '../src/agreement.ts';

const payPeriod = '0x09dBa47Ef244524D2769e0F91e820750Ec60474a';
const worker = '0x39245cFD7df245E9a03A6704c0ecdAC8E37f8278';
const stranger = '0x8dfaf8c94625234bF605574CC85eDacEaB248bEB';
const tasks: AgreedTask[] = [
  { task: 'Host 5 AMAs', doneWhen: 'Each lasts 30 minutes', proof: 'Recording link', share: 60 },
  { task: 'Écrire “posts” 🎉 ₦', doneWhen: 'On time?>~', proof: 'Post link', share: 40 },
];
const { text, fingerprint } = writeAgreement({ payPeriod, worker, tasks });
const offer = { address: worker, agreement: fingerprint, tasks: [{ share: 60 }, { share: 40 }] };
const wordsOf = (link: string) => new URL(link).hash;

void describe('the private link', () => {
  void it('carries the exact text, also with accents and emoji', () => {
    const link = privateLink('https://paidup.example', payPeriod, text);
    assert.equal(textInLink(wordsOf(link)), text);
    assert.equal(new URL(link).pathname, `/work/${payPeriod}`);
  });

  void it('keeps the words after the #, with only characters that chat apps leave alone', () => {
    // Every length, because the end of the link depends on it.
    for (const extra of ['', 'a', 'ab', 'abc']) {
      const longer = writeAgreement({ payPeriod, worker, tasks: [{ ...tasks[0], task: extra }] }).text;
      assert.match(wordsOf(privateLink('https://paidup.example', payPeriod, longer)), /^#[\w-]*[A-Za-z0-9]$/);
    }
  });

  void it('gives nothing for a link without words or with damaged ones', () => {
    for (const hash of ['', '#', '#%%%', '#_____w']) assert.equal(textInLink(hash), undefined);
  });
});

void describe('checking the agreement', () => {
  void it('shows the tasks when they are what the blockchain says', () => {
    assert.deepEqual(offeredTasks(text, payPeriod, offer), tasks);
  });

  void it('refuses changed or cut off words', () => {
    assert.equal(offeredTasks(text.replace('5 AMAs', '9 AMAs'), payPeriod, offer), undefined);
    assert.equal(offeredTasks(text.slice(0, -9), payPeriod, offer), undefined);
  });

  void it('refuses words that promise other shares than the contract pays', () => {
    const swapped = { ...offer, tasks: [{ share: 40 }, { share: 60 }] };
    assert.equal(offeredTasks(text, payPeriod, swapped), undefined);
    assert.equal(offeredTasks(text, payPeriod, { ...offer, tasks: [{ share: 60 }] }), undefined);
  });

  void it('refuses an agreement for another worker or another pay period', () => {
    assert.equal(offeredTasks(text, payPeriod, { ...offer, address: stranger }), undefined);
    assert.equal(offeredTasks(text, stranger, offer), undefined);
  });

  void it('refuses words that the page would not show', () => {
    const all = JSON.parse(text) as { tasks: AgreedTask[] };
    const inTask = (words: string) => ({ ...all, tasks: [{ ...tasks[0], task: words }, tasks[1]] });
    const odd = {
      'a note outside the tasks': { ...all, note: 'The employer can cancel at any time' },
      'a rule inside a task': { ...all, tasks: [{ ...tasks[0], penalty: 'If it is late, you owe $500' }, tasks[1]] },
      'an empty box': inTask(''),
      'an invisible box': inTask('\u200b'),
      'an invisible message': inTask(`Host 5 AMAs${String.fromCodePoint(0xe0070, 0xe0061, 0xe0079)}`),
      'words in another order': inTask('Host \u202e05\u202c AMAs'),
      'words in the random part': { ...all, random: 'The employer can cancel at any time' },
      'more words in the random part': { ...all, random: `0x${'00'.repeat(17)}` },
      'another version': { ...all, version: 'You owe $500' },
      'another order': Object.fromEntries(Object.entries(all).toReversed()),
    };
    const check = (words: string) => offeredTasks(words, payPeriod, { ...offer, agreement: fingerprintOf(words) });
    for (const [name, words] of Object.entries(odd)) assert.equal(check(JSON.stringify(words)), undefined, name);
    // JSON keeps the last of two parts with the same name, so the page would never show the first.
    assert.equal(check(text.replace('"task":', '"task":"You owe $500","task":')), undefined);
    assert.equal(check(`${text}${' '.repeat(9)}`), undefined);
    assert.deepEqual(check(text), tasks);
  });

  void it('refuses something that is not an agreement, even with the right fingerprint', () => {
    for (const odd of [
      'null',
      '[]',
      '"hi"',
      '{"payPeriod":1}',
      `{"payPeriod":"${payPeriod}","worker":"${worker}","tasks":[{}]}`,
    ]) {
      assert.equal(readAgreement(odd), undefined);
      assert.equal(offeredTasks(odd, payPeriod, { ...offer, agreement: fingerprintOf(odd) }), undefined);
    }
  });
});
