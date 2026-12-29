import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fold,
  normalizeEntry,
  createDictionary,
  matchAt,
  correctPastedText,
  seedEntries,
} from '../web/dictionary.js';

// ── fold ───────────────────────────────────────────────────────────────

test('fold: lowercases, strips diacritics, collapses whitespace', () => {
  assert.equal(fold('Édna Ó Marlówe'), 'edna o marlowe');
  assert.equal(fold("  Val  de   sol  "), 'val de sol');
});

test('fold: strips combining diacritics (NFD)', () => {
  assert.equal(fold('Rosamunde'), 'rosamunde');
  assert.equal(fold("Vál"), 'val');
});

test('fold: normalizes quote and dash variants', () => {
  assert.equal(fold('‘edna’'), "'edna'");
  assert.equal(fold("edna’s"), "edna's");
  assert.equal(fold('–'), '-');
  assert.equal(fold('—'), '-'); // en and em dashes both normalize to '-'
});

test('fold: trims and drops trailing whitespace runs', () => {
  assert.equal(fold(' edna '), 'edna');
  assert.equal(fold(''), '');
  assert.equal(typeof fold(undefined), 'string');
});



// ── normalizeEntry ─────────────────────────────────────────────────────

test('normalizeEntry: trims and collapses whitespace', () => {
  const r = normalizeEntry({ typed: '  edna  ', spelling: 'Édna' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.entry, { typed: 'edna', spelling: 'Édna' });

  const r2 = normalizeEntry({ typed: 'val  de\tsol', spelling: 'Vál de sÓl' });
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.entry, { typed: 'val de sol', spelling: 'Vál de sÓl' }, 'collapse tabs');
});

test('normalizeEntry: rejects missing or empty typed/spelling', () => {
  assert.equal(normalizeEntry({ typed: '', spelling: 'Édna' }).ok, false);
  assert.equal(normalizeEntry().ok, false);
});

test('normalizeEntry: rejects control characters', () => {
  assert.equal(normalizeEntry({ typed: 'a\x01b', spelling: 'b' }).ok, false);
  assert.equal(normalizeSpelling('a\x07b').ok, false); // helper below
});

test('normalizeEntry: rejects fields over 80 chars', () => {
  const long = 'x'.repeat(81);
  assert.equal(normalizeEntry({ typed: long, spelling: 'x' }).ok, false);
  // 80 chars passes
  assert.equal(normalizeEntryTyped('x'.repeat(80)).ok, true); // helper below
});

// ── createDictionary ─────────────────────────────────────────────────────

test('createDictionary: skips empty-trigger entries', () => {
  const { index, skipped } = createDictionary([{ typed: '   ', spelling: 'x' }]);
  assert.equal(index.length, 0);
  assert.deepEqual(skipped, [{ reason: 'empty-trigger', entry: { typed: '   ', spelling: 'x' } }]);
});

test('createDictionary: ambiguous folded triggers are both skipped', () => {
  const { index, skipped } = createDictionary([
    { typed: 'edna', spelling: 'Édna' },
    { typed: 'ÉDNA', spelling: 'Édna2' }, // same folded trigger 'edna'
  ]);
  assert.equal(index.length, 0);
  assert.equal(skipped.length, 1);
  assert.deepEqual(skipped[0].reason, 'ambiguous-trigger');
  assert.equal(countEntries(skipped[0]), 2);
});

test('createDictionary: keeps unambiguous entries sorted longest-first', () => {
  const { index } = createDictionary([
    { typed: 'sol', spelling: 'sÓl' },
    { typed: 'val de sol', spelling: 'Vál de sÓl' },
  ]);
  assert.equal(index.length, 2);
  assert.deepEqual(index[0].trigger, 'val de sol'); // longer first
});

test('createDictionary: invalid entries are skipped without failing', () => {
  const { index, skipped } = createDictionary([null, { typed: 'x' }, { typed: 'edna', spelling: 'Édna' }]);
  assert.equal(index.length, 1);
  assert.ok(skipped.some((s) => s.reason === 'invalid-entry'));
});

// ── matchAt ─────────────────────────────────────────────────────────────

function dictionary(entries) {
  return createDictionary(entries).index;
}

test('matchAt: suffix match at caret, case-insensitively', () => {
  const idx = dictionary([{ typed: 'edna', spelling: 'Édna' }]);
  assert.deepEqual(matchAt(idx, 'edna', 4), { start: 0, end: 4, spelling: 'Édna' });
  const m2 = matchAt(idx, 'EDNA', 4);
  assert.equal(m2.spelling, 'Édna'); // typed in caps → canonical spelling
});

test('matchAt: longer trigger beats shorter', () => {
  const idx = dictionary([
    { typed: 'marlowe', spelling: 'Marlówe' },
    { typed: 'o marlowe', spelling: 'Ó Marlówe' },
  ]);
  const m = matchAt(idx, 'o marlowe', 9);
  assert.equal(m.spelling, 'Ó Marlówe');
});

test('matchAt: mid-token is rejected (boundary rule)', () => {
  const idx = dictionary([{ typed: 'kit', spelling: 'Kit' }]);
  // 'dkit' — 'k' inside 'dkit' is mid-token; the suffix match would be at
  // position 1 with a letter before it.
  assert.equal(matchAt(idx, 'dkit', 4), null);
  // Line-start is a boundary
  assert.deepEqual(matchAt(idx, 'kit', 3), { start: 0, end: 3, spelling: 'Kit' });
  // In context: 'she saw kit' — the char before the match is a space
  const m = matchAt(idx, 'she saw kit', 11);
  assert.deepEqual(m, { start: 8, end: 11, spelling: 'Kit' });
});

test('matchAt: canonical no-op — already spelled correctly is untouched (D8)', () => {
  const idx = dictionary([{ typed: 'edna', spelling: 'Édna' }]);
  assert.equal(matchAt(idx, 'Édna', 4), null); // raw matched text equals spelling
});

test('matchAt: multi-word trigger', () => {
  const idx = dictionary([{ typed: 'val de sol', spelling: 'Vál de sÓl' }]);
  const m = matchAt(idx, 'val de sol', 10);
  assert.deepEqual(m, { start: 0, end: 10, spelling: 'Vál de sÓl' });
});

test('matchAt: possessive — at the apostrophe keydown the doc is the bare trigger', () => {
  // Firing happens on the apostrophe keypress; the doc then contains only
  // 'edna' (the apostrophe is inserted by the handler, not inserted by the user).
  const idx = dictionary([{ typed: 'edna', spelling: 'Édna' }]);
  assert.deepEqual(matchAt(idx, 'edna', 4), { start: 0, end: 4, spelling: 'Édna' });
});

test('matchAt: returns null for empty line or caret 0', () => {
  const idx = dictionary([{ typed: 'edna', spelling: 'Édna' }]);
  assert.equal(matchAt(idx, '', 0), null);
  assert.equal(Number.isNaN(matchAt(idx, 'edna', 0)), false);
  assert.equal(Boolean(matchAt(idx, '', 'nope') === null), true);
});

// ── correctPastedText ───────────────────────────────────────────────────

const pasteDict = () => dictionary([
  { typed: 'edna', spelling: 'Édna' },
  { typed: 'val de sol', spelling: 'Vál de sÓl' },
  { typed: 'o marlowe', spelling: 'Ó Marlówe' },
]);

test('correctPastedText: bare trigger word corrects', () => {
  assert.equal(correctPastedText(pasteDict(), 'edna'), 'Édna');
  assert.equal(correctPastedText(pasteDict(), 'EDNA'), 'Édna');
});

test('correctPastedText: multiple trigger words correct independently', () => {
  assert.equal(correctPastedText(pasteDict(), 'edna and o marlowe'), 'Édna and Ó Marlówe');
  assert.equal(correctPastedText(pasteDict(), 'edna edna'), 'Édna Édna');
});

test('correctPastedText: multi-word trigger corrects as one unit', () => {
  assert.equal(correctPastedText(pasteDict(), 'val de sol'), 'Vál de sÓl');
  assert.equal(correctPastedText(pasteDict(), 'the one she trusts is edna, in val de sol'),
    'the one she trusts is Édna, in Vál de sÓl');
});

test('correctPastedText: punctuation preserved byte-for-byte', () => {
  assert.equal(correctPastedText(pasteDict(), "edna's"), "Édna's");
  assert.equal(correctPastedText(pasteDict(), 'edna...'), 'Édna...');
  assert.equal(correctPastedText(pasteDict(), '(edna)'), '(Édna)');
  assert.equal(correctPastedText(pasteDict(), 'edna, edna!'), 'Édna, Édna!');
});

test('correctPastedText: mid-token text is not corrected', () => {
  assert.equal(correctPastedText(pasteDict(), 'ednax'), 'ednax');
  assert.equal(correctPastedText(pasteDict(), 'xedna'), 'xedna');
  assert.equal(correctPastedText(pasteDict(), 'ednaedna'), 'ednaedna');
  assert.equal(correctPastedText(pasteDict(), 'the ednax stayed'), 'the ednax stayed');
});

test('correctPastedText: already-correct text is unchanged', () => {
  assert.equal(correctPastedText(pasteDict(), 'Édna'), 'Édna');
  assert.equal(correctPastedText(pasteDict(), 'Édna Ó Marlówe'), 'Édna Ó Marlówe');
});

test('correctPastedText: no match returns input unchanged', () => {
  assert.equal(correctPastedText(pasteDict(), 'plain prose, nothing to see'), 'plain prose, nothing to see');
  assert.equal(correctPastedText(pasteDict(), ''), '');
  assert.equal(correctPastedText([], 'edna'), 'edna');
});

test('correctPastedText: trailing whitespace does not block or duplicate', () => {
  assert.equal(correctPastedText(pasteDict(), 'edna '), 'Édna ');
  assert.equal(correctPastedText(pasteDict(), ' edna'), ' Édna');
});

// ── seedEntries ─────────────────────────────────────────────────────────

test('seedEntries: mac title produces per-part entries, never the full title', () => {
  const { entries, added, skipped } = seedEntries(['Rosamunde mac Keárn']);
  assert.deepEqual(entries, [{ typed: 'kearn', spelling: 'Keárn' }]);
  assert.equal(added, 1);
  assert.equal(skipped, 0); // 'Rosamunde' lacks diacritics but the title produced a new entry
});

test('seedEntries: Ó title keeps the Ó in the family part', () => {
  const { entries } = seedEntries(['Édna Ó Marlówe']);
  assert.deepEqual(entries, [
    { typed: 'edna', spelling: 'Édna' },
    { typed: 'o marlowe', spelling: 'Ó Marlówe' },
  ]);
});

test('seedEntries: two-word person splits on the single space', () => {
  const { entries } = seedEntries(['Owen Veldúra']);
  assert.deepEqual(entries, [{ typed: 'veldura', spelling: 'Veldúra' }]); // 'Owen' has no diacritic
});

test('seedEntries: place titles derive one full-title entry', () => {
  const { entries } = seedEntries(['Vál de sÓl']);
  assert.deepEqual(entries, [{ typed: 'val de sol', spelling: 'Vál de sÓl' }]);
});

test('seedEntries: titles with no diacritics are ignored', () => {
  const { added, skipped } = seedEntries(['Kit', 'Walter mac Tove', 'The Baker']);
  assert.equal(added, 0);
  assert.equal(skipped, 3);
});

test('seedEntries: shared family across titles dedupes within the batch', () => {
  const { entries } = seedEntries(['Brothers Ó Marlówe', 'Clan Ó Marlówe']);
  assert.deepEqual(entries, [{ typed: 'o marlowe', spelling: 'Ó Marlówe' }]);
});

test('seedEntries: dedupe against already-present entries', () => {
  const existing = [{ typed: 'o marlowe', spelling: 'Ó Marlówe' }, { typed: 'edna', spelling: 'Édna' }];
  const { entries, added } = seedEntries(['Édna Ó Marlówe', 'Tobén Ó Marlówe'], existing);
  assert.deepEqual(entries, [{ typed: 'toben', spelling: 'Tobén' }]);
  assert.equal(added, 1);
});

test('seedEntries: the worked example — 11 titles → 9 entries, 4 ignored titles', () => {
  const titles = [
    'Édna Ó Marlówe', 'Jorgén Ó Marlówe', 'Brothers Ó Marlówe',
    'Clan Ó Marlówe', 'Clan Veldúra', 'Gilbert Veldúra',
    'Tobén Ó Marlówe', 'Rosamunde mac Keárn', 'Owen Veldúra',
    'Bernardín Ó Ashford', 'Vál de sÓl',
  ];
  const { entries, added, skipped } = seedEntries(titles);
  assert.deepEqual(new Set(entries.map((e) => e.typed)), new Set([
    'jorgen', 'edna', 'toben', 'veldura', 'o ashford', 'o marlowe', 'kearn', 'bernardin', 'val de sol',
  ]));
  assert.equal(added, 9);
  // Brothers, Clan Ó Marlówe, Gilbert Veldúra, Owen Veldúra contribute no new entry
  assert.equal(skipped, 4);
});

// ── helpers ─────────────────────────────────────────────────────────────

function countEntries(skippedEntry) { return skippedEntry.entries.length; }
function normalizeEntryTyped(typed) { return normalizeEntry({ typed, spelling: 'x' }); }
function normalizeSpelling(spelling) { return normalizeEntry({ typed: 'x', spelling }); }
