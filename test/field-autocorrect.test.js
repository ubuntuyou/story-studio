import test from 'node:test';
import assert from 'node:assert/strict';
import { createDictionary } from '../web/dictionary.js';
import { fieldMatch } from '../web/field-autocorrect.js';

const { index } = createDictionary([{ typed: 'zoe', spelling: 'Zoë' }]);

test('fieldMatch finds the word that ends at the caret, on any line', () => {
  assert.deepEqual(fieldMatch(index, 'Then zoe', 8), { start: 5, end: 8, spelling: 'Zoë' });
  assert.deepEqual(fieldMatch(index, 'one\nzoe, two', 7), { start: 4, end: 7, spelling: 'Zoë' });
});

test('fieldMatch leaves partial words, correct words, and earlier words alone', () => {
  assert.equal(fieldMatch(index, 'zoology', 3), null);
  assert.equal(fieldMatch(index, 'zoes', 3), null); // caret inside a word
  assert.equal(fieldMatch(index, 'Zoë', 3), null);
  assert.equal(fieldMatch(index, 'zoe ', 4), null); // the space came later
  assert.equal(fieldMatch(index, '', 0), null);
});
