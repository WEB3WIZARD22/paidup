import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  checkProof,
  findNote,
  isUnclear,
  readNote,
  reasonProblem,
  sameLinks,
  webLink,
  writeNote,
} from '../src/task-notes.ts';
import { fingerprintOf, rememberWords } from '../src/words.ts';

const place = {
  payPeriod: '0x09dBa47Ef244524D2769e0F91e820750Ec60474a',
  worker: '0x39245cFD7df245E9a03A6704c0ecdAC8E37f8278',
  task: 1,
};
const stranger = '0x8dfaf8c94625234bF605574CC85eDacEaB248bEB';

void describe('a note about a task', () => {
  const { text, fingerprint } = writeNote('proof', place, 'https://example.com/a');

  void it('can be read for its own task', () => {
    assert.equal(readNote(text, 'proof', place), 'https://example.com/a');
    assert.equal(readNote(text, 'proof', { ...place, worker: place.worker.toLowerCase() }), 'https://example.com/a');
  });

  void it('cannot be reused by another worker, for another task or in another pay period', () => {
    assert.equal(readNote(text, 'proof', { ...place, worker: stranger }), undefined);
    assert.equal(readNote(text, 'proof', { ...place, task: 0 }), undefined);
    assert.equal(readNote(text, 'proof', { ...place, payPeriod: stranger }), undefined);
    assert.equal(readNote(text, 'reason', place), undefined);
  });

  void it('has a fingerprint that nobody can guess from the words', () => {
    assert.notEqual(writeNote('proof', place, 'https://example.com/a').fingerprint, fingerprint);
  });

  void it('is not something else', () => {
    for (const odd of ['', 'null', '[]', '{}', '{"kind":"proof","task":1,"worker":5}']) {
      assert.equal(readNote(odd, 'proof', place), undefined);
    }
  });
});

void describe('a note that hides something', () => {
  const write = (kind: 'proof' | 'reason', words: string) => writeNote(kind, place, words).text;
  const proof = write('proof', 'https://example.com/a');
  const change = (part: Record<string, unknown>) => JSON.stringify({ ...(JSON.parse(proof) as object), ...part });

  void it('is refused, because the other side would never see it', () => {
    const odd = {
      'an extra part': change({ secret: 'You owe me a bonus.' }),
      'words in the random part': change({ random: 'You owe me a bonus.' }),
      'another version': change({ version: 'You owe me a bonus.' }),
      'the same part twice': proof.replace('"words":', '"words":"You owe me a bonus.","words":'),
      'another order': proof.replace('{"version":1,', '{').replace(/}$/, ',"version":1}'),
      spaces: proof.replace('{', '{   '),
      'words that are not links': write('proof', 'You owe me a bonus.'),
      'a link that is not checked': write('proof', 'javascript:alert(1)'),
      'no words': write('proof', ''),
    };
    for (const [name, text] of Object.entries(odd)) assert.equal(readNote(text, 'proof', place), undefined, name);

    const secret = 'It is not finished.' + '\u{E0041}\u{E0042}\u{E0043}';
    for (const reason of [secret, 'It is \u202Enot finished.', '\u200B'.repeat(12), '']) {
      assert.equal(readNote(write('reason', reason), 'reason', place), undefined, JSON.stringify(reason));
    }
    assert.match(reasonProblem(secret) ?? '', /hidden characters/);
  });

  void it('can still be read when our own forms wrote it', () => {
    const checked = checkProof('example.com/ä?q=1 \n HTTPS://Example.com');
    assert.ok('links' in checked);
    assert.equal(readNote(write('proof', checked.links), 'proof', place), checked.links);
    for (const reason of ['The third AMA\nlasted only 12 minutes.', 'گزارش سوم کامل نیست', 'Not done yet 👩🏽‍💻']) {
      assert.equal(readNote(write('reason', reason), 'reason', place), reason);
    }
  });

  void it('is not mistaken for a note that this browser does not have', () => {
    const hidden = change({ secret: 'You owe me a bonus.' });
    assert.equal(isUnclear(fingerprintOf(hidden), 'proof', place), false);
    rememberWords(hidden);
    assert.equal(findNote(fingerprintOf(hidden), 'proof', place), undefined);
    assert.equal(isUnclear(fingerprintOf(hidden), 'proof', place), true);
    rememberWords(proof);
    assert.equal(isUnclear(fingerprintOf(proof), 'proof', place), false);
  });
});

void describe('proof links', () => {
  void it('accepts normal web links, also without https', () => {
    assert.equal(webLink(' https://x.com/ada/status/1 '), 'https://x.com/ada/status/1');
    assert.equal(webLink('youtu.be/abc?t=5'), 'https://youtu.be/abc?t=5');
  });

  void it('refuses links that could trick or harm the employer', () => {
    const bad = [
      'javascript:alert(1)',
      // This one has a real host name, so only the check for http and https stops it.
      'javascript://example.com/%0aalert(1)',
      'data:text/html,hi',
      'file:///C:/a',
      'https://google.com@evil.example/',
      'https://:google.com@evil.example/',
      'https://google.com:443@evil.example/',
      'done',
      'a b.com',
    ];
    for (const link of bad) assert.equal(webLink(link), undefined, link);
    assert.equal(webLink(`https://example.com/${'a'.repeat(500)}`), undefined);
  });

  void it('can be read in a browser that writes the same link another way', () => {
    assert.ok(sameLinks('https://example.com/report|final', 'https://example.com/report%7Cfinal'));
    assert.ok(sameLinks('https://*.example.com/a%2fb', 'https://%2A.example.com/a%2Fb'));
    assert.ok(sameLinks('https://example.com/%ff%7c', 'https://example.com/%FF|'));
    assert.ok(!sameLinks('https://example.com/report|final', 'https://example.com/report'));
    assert.ok(!sameLinks('https://example.com/%ff', 'https://example.com/%FE'));
    // Chrome writes %2A here, and the browser that runs this test writes *.
    const links = [
      'https://example.com/report|final',
      'https://example.com/report%7Cfinal',
      'https://%2A.example.com/a',
    ];
    for (const link of links) {
      assert.ok(readNote(writeNote('proof', place, link).text, 'proof', place), link);
    }
  });

  void it('takes one on each line, and says which line is wrong', () => {
    assert.deepEqual(checkProof('https://a.com/1\n\n b.com/2 '), { links: 'https://a.com/1\nhttps://b.com/2' });
    assert.match(JSON.stringify(checkProof('https://a.com\nfinished it')), /Line 2/);
    assert.match(JSON.stringify(checkProof(' \n ')), /at least one/);
    assert.match(JSON.stringify(checkProof('a.com\n'.repeat(21))), /at most 20/);
  });
});

void it('refuses to send a task back without a real reason', () => {
  assert.match(reasonProblem('   ') ?? '', /what is missing/);
  assert.match(reasonProblem('no') ?? '', /what is missing/);
  assert.match(reasonProblem('\u200B'.repeat(10)) ?? '', /what is missing/);
  assert.match(reasonProblem('no' + '\u2060'.repeat(10)) ?? '', /what is missing/);
  assert.equal(reasonProblem('The third AMA lasted only 12 minutes.'), undefined);
  // These languages need fewer characters: the third recording is missing.
  for (const short of ['缺少第三次录音', '第三回の録画がない', '세 번째 녹음 없음'])
    assert.equal(reasonProblem(short), undefined);
  for (const empty of ['不好', 'だめ', '\u3164'.repeat(10)])
    assert.match(reasonProblem(empty) ?? '', /what is missing/);
});
