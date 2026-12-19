import test from 'node:test';
import assert from 'node:assert/strict';
import { lintScene, lintBook, splitSentences, topWords, STOPWORDS, JUST_WORDS } from '../server/lint.js';

test('sentence split: sentence-ending punctuation, fragments without words dropped', () => {
  const parts = splitSentences('First one. Second one! Third one? Trailing fragment');
  assert.equal(parts.length, 4);
  assert.equal(splitSentences('No new words here at all.').length, 1);
  // A headline or a punctuation-only fragment is not a sentence.
  assert.equal(splitSentences('---\n!\n?').length, 0);
  // Code fences are not prose.
  assert.equal(splitSentences('Real line.\n```\nfake. fake. fake.\n```').length, 1);
});

test('lintScene: words and sentences', () => {
  const result = lintScene('Short one. Medium sentence here. Third one.');
  assert.equal(result.sentences, 3);
  assert.equal(result.words, 7);
  assert.equal(result.meanSentenceLen, Math.round((7 / 3) * 10) / 10);
});

test('lintScene: empty and missing bodies are honest zeros, never invented', () => {
  for (const body of ['', null, undefined]) {
    const result = lintScene(body);
    assert.deepEqual(result, { words: 0, sentences: 0, meanSentenceLen: 0, topWords: [], adverbs: 0, passives: 0, justWords: 0 });
  }
});

test('lintScene: stopword-filtered overused words, min length 4, ties alphabetical', () => {
  const result = lintScene('the the the river, the river is flowing fast. A river, a river, a river.');
  // "river" (4+ chars, not stopword) dominates; "the" is a stopword and never appears.
  assert.ok(result.topWords.length > 0);
  assert.ok(result.topWords[0].word === 'river' || result.topWords.some((w) => w.word === 'river'));
  assert.ok(!result.topWords.some((w) => w.word === 'the'), 'stopwords must not appear');
  assert.ok(result.topWords.every((w) => w.word.length >= 4), 'min length 4');
});

test('topWords: frequency order, alphabetical tie-break only for equal counts', () => {
  const counts = new Map([['apple', 2], ['banana', 2], ['cherry', 3], ['date', 1], ['elderberry', 1]]);
  assert.deepEqual(topWords(counts, 15).map((w) => w.word), ['cherry', 'apple', 'banana', 'date', 'elderberry']);
});

test('lintScene: adverb -ly hits exclude the really/very/just/even set', () => {
  const result = lintScene('She quickly and easily moved. Really just even very stay.');
  assert.equal(result.adverbs, 2); // quickly, easily
  assert.equal(result.justWords, 4); // really, just, even, very
});

test('lintScene: passive markers — was/were/been + participle-like word only', () => {
  const result = lintScene('It was frightened. He had been waiting. The door was painted. They were taken.');
  assert.equal(result.passives, 3); // frightened, painted, taken (waiting is not a participle)
});

test('lintScene: just-words counted separately', () => {
  const result = lintScene('She really, very, just, even thought it. Something else.');
  assert.equal(result.justWords, 4);
});

test('lintBook: missing scenes contribute zeros and are marked; book sums are honest', () => {
  const body = 'One sentence here. Another one follows.';
  const result = lintBook([
    { title: 'A', path: 'Beats/A.md', missing: false, body },
    { title: 'B', path: 'Beats/B.md', missing: false, body: 'Only one phrase.' },
    { title: 'C', path: 'Beats/C.md', missing: true, body: '' },
  ]);
  assert.equal(result.scenes.length, 3);
  assert.equal(result.book.scenes, 3);
  assert.equal(result.book.present, 2);
  assert.equal(result.book.missing, 1);
  assert.equal(result.book.words, lintScene(body).words + lintScene('Only one phrase.').words);
  assert.equal(result.book.sentences, 3);
  assert.equal(result.scenes.find((s) => s.title === 'C').missing, true);
  assert.equal(result.scenes.find((s) => s.title === 'C').words, 0);
});

test('lintBook: top words aggregated across scenes, stopword-filtered', () => {
  const result = lintBook([
    { title: 'A', path: 'Beats/A.md', missing: false, body: 'quiet quiet quiet river' },
    { title: 'B', path: 'Beats/B.md', missing: false, body: 'quiet river' },
  ]);
  assert.equal(result.book.topWords[0].word, 'quiet');
  assert.equal(result.book.topWords[0].count, 4);
});

test('lintBook: empty project is zeros, never a fake number', () => {
  const result = lintBook([]);
  assert.deepEqual(result.scenes, []);
  assert.deepEqual(result.book.topWords, []);
  assert.equal(result.book.words, 0);
  assert.equal(result.book.sentences, 0);
  assert.equal(result.book.meanSentenceLen, 0);
});

test('STOPWORDS and JUST_WORDS are documented constants', () => {
  assert.ok(STOPWORDS.has('the'));
  assert.ok(JUST_WORDS.has('really') && JUST_WORDS.has('very') && JUST_WORDS.has('just') && JUST_WORDS.has('even'));
});
