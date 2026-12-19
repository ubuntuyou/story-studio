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
  assert.equal(fold('Áine Ó Faoláin'), 'aine o faolain');
  assert.equal(fold("  Tir  na   nog  "), 'tir na nog');
});

test('fold: strips combining diacritics (NFD)', () => {
  assert.equal(fold('Muirgheal'), 'muirgheal');
  assert.equal(fold("Tír"), 'tir');
});

test('fold: normalizes quote and dash variants', () => {
  assert.equal(fold('‘aine’'), "'aine'");
  assert.equal(fold("aine’s"), "aine's");
  assert.equal(fold('–'), '-');
  assert.equal(fold('—'), '-'); // en and em dashes both normalize to '-'
});

test('fold: trims and drops trailing whitespace runs', () => {
  assert.equal(fold(' aine '), 'aine');
  assert.equal(fold(''), '');
  assert.equal(typeof fold(undefined), 'string');
});



// ── normalizeEntry ─────────────────────────────────────────────────────

test('normalizeEntry: trims and collapses whitespace', () => {
  const r = normalizeEntry({ typed: '  aine  ', spelling: 'Áine' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.entry, { typed: 'aine', spelling: 'Áine' });

  const r2 = normalizeEntry({ typed: 'tir  na\tnog', spelling: 'Tír na nÓg' });
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.entry, { typed: 'tir na nog', spelling: 'Tír na nÓg' }, 'collapse tabs');
});

test('normalizeEntry: rejects missing or empty typed/spelling', () => {
  assert.equal(normalizeEntry({ typed: '', spelling: 'Áine' }).ok, false);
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
    { typed: 'aine', spelling: 'Áine' },
    { typed: 'ÁINE', spelling: 'Áine2' }, // same folded trigger 'aine'
  ]);
  assert.equal(index.length, 0);
  assert.equal(skipped.length, 1);
  assert.deepEqual(skipped[0].reason, 'ambiguous-trigger');
  assert.equal(countEntries(skipped[0]), 2);
});

test('createDictionary: keeps unambiguous entries sorted longest-first', () => {
  const { index } = createDictionary([
    { typed: 'nog', spelling: 'nÓg' },
    { typed: 'tir na nog', spelling: 'Tír na nÓg' },
  ]);
  assert.equal(index.length, 2);
  assert.deepEqual(index[0].trigger, 'tir na nog'); // longer first
});

test('createDictionary: invalid entries are skipped without failing', () => {
  const { index, skipped } = createDictionary([null, { typed: 'x' }, { typed: 'aine', spelling: 'Áine' }]);
  assert.equal(index.length, 1);
  assert.ok(skipped.some((s) => s.reason === 'invalid-entry'));
});

// ── matchAt ─────────────────────────────────────────────────────────────

function dictionary(entries) {
  return createDictionary(entries).index;
}

test('matchAt: suffix match at caret, case-insensitively', () => {
  const idx = dictionary([{ typed: 'aine', spelling: 'Áine' }]);
  assert.deepEqual(matchAt(idx, 'aine', 4), { start: 0, end: 4, spelling: 'Áine' });
  const m2 = matchAt(idx, 'AINE', 4);
  assert.equal(m2.spelling, 'Áine'); // typed in caps → canonical spelling
});

test('matchAt: longer trigger beats shorter', () => {
  const idx = dictionary([
    { typed: 'faolain', spelling: 'Faoláin' },
    { typed: 'o faolain', spelling: 'Ó Faoláin' },
  ]);
  const m = matchAt(idx, 'o faolain', 9);
  assert.equal(m.spelling, 'Ó Faoláin');
});

test('matchAt: mid-token is rejected (boundary rule)', () => {
  const idx = dictionary([{ typed: 'ulf', spelling: 'Ulf' }]);
  // 'dulf' — 'u' inside 'dulf' is mid-token; the suffix match would be at
  // position 1 with a letter before it.
  assert.equal(matchAt(idx, 'dulf', 4), null);
  // Line-start is a boundary
  assert.deepEqual(matchAt(idx, 'ulf', 3), { start: 0, end: 3, spelling: 'Ulf' });
  // In context: 'she saw ulf' — the char before the match is a space
  const m = matchAt(idx, 'she saw ulf', 11);
  assert.deepEqual(m, { start: 8, end: 11, spelling: 'Ulf' });
});

test('matchAt: canonical no-op — already spelled correctly is untouched (D8)', () => {
  const idx = dictionary([{ typed: 'aine', spelling: 'Áine' }]);
  assert.equal(matchAt(idx, 'Áine', 4), null); // raw matched text equals spelling
});

test('matchAt: multi-word trigger', () => {
  const idx = dictionary([{ typed: 'tir na nog', spelling: 'Tír na nÓg' }]);
  const m = matchAt(idx, 'tir na nog', 10);
  assert.deepEqual(m, { start: 0, end: 10, spelling: 'Tír na nÓg' });
});

test('matchAt: possessive — at the apostrophe keydown the doc is the bare trigger', () => {
  // Firing happens on the apostrophe keypress; the doc then contains only
  // 'aine' (the apostrophe is inserted by the handler, not inserted by the user).
  const idx = dictionary([{ typed: 'aine', spelling: 'Áine' }]);
  assert.deepEqual(matchAt(idx, 'aine', 4), { start: 0, end: 4, spelling: 'Áine' });
});

test('matchAt: returns null for empty line or caret 0', () => {
  const idx = dictionary([{ typed: 'aine', spelling: 'Áine' }]);
  assert.equal(matchAt(idx, '', 0), null);
  assert.equal(Number.isNaN(matchAt(idx, 'aine', 0)), false);
  assert.equal(Boolean(matchAt(idx, '', 'nope') === null), true);
});

// ── correctPastedText ───────────────────────────────────────────────────

const pasteDict = () => dictionary([
  { typed: 'aine', spelling: 'Áine' },
  { typed: 'tir na nog', spelling: 'Tír na nÓg' },
  { typed: 'o faolain', spelling: 'Ó Faoláin' },
]);

test('correctPastedText: bare trigger word corrects', () => {
  assert.equal(correctPastedText(pasteDict(), 'aine'), 'Áine');
  assert.equal(correctPastedText(pasteDict(), 'AINE'), 'Áine');
});

test('correctPastedText: multiple trigger words correct independently', () => {
  assert.equal(correctPastedText(pasteDict(), 'aine and o faolain'), 'Áine and Ó Faoláin');
  assert.equal(correctPastedText(pasteDict(), 'aine aine'), 'Áine Áine');
});

test('correctPastedText: multi-word trigger corrects as one unit', () => {
  assert.equal(correctPastedText(pasteDict(), 'tir na nog'), 'Tír na nÓg');
  assert.equal(correctPastedText(pasteDict(), 'the one she trusts is aine, in tir na nog'),
    'the one she trusts is Áine, in Tír na nÓg');
});

test('correctPastedText: punctuation preserved byte-for-byte', () => {
  assert.equal(correctPastedText(pasteDict(), "aine's"), "Áine's");
  assert.equal(correctPastedText(pasteDict(), 'aine...'), 'Áine...');
  assert.equal(correctPastedText(pasteDict(), '(aine)'), '(Áine)');
  assert.equal(correctPastedText(pasteDict(), 'aine, aine!'), 'Áine, Áine!');
});

test('correctPastedText: mid-token text is not corrected', () => {
  assert.equal(correctPastedText(pasteDict(), 'ainex'), 'ainex');
  assert.equal(correctPastedText(pasteDict(), 'xaine'), 'xaine');
  assert.equal(correctPastedText(pasteDict(), 'aineaine'), 'aineaine');
  assert.equal(correctPastedText(pasteDict(), 'the ainex stayed'), 'the ainex stayed');
});

test('correctPastedText: already-correct text is unchanged', () => {
  assert.equal(correctPastedText(pasteDict(), 'Áine'), 'Áine');
  assert.equal(correctPastedText(pasteDict(), 'Áine Ó Faoláin'), 'Áine Ó Faoláin');
});

test('correctPastedText: no match returns input unchanged', () => {
  assert.equal(correctPastedText(pasteDict(), 'plain prose, nothing to see'), 'plain prose, nothing to see');
  assert.equal(correctPastedText(pasteDict(), ''), '');
  assert.equal(correctPastedText([], 'aine'), 'aine');
});

test('correctPastedText: trailing whitespace does not block or duplicate', () => {
  assert.equal(correctPastedText(pasteDict(), 'aine '), 'Áine ');
  assert.equal(correctPastedText(pasteDict(), ' aine'), ' Áine');
});

// ── seedEntries ─────────────────────────────────────────────────────────

test('seedEntries: mac title produces per-part entries, never the full title', () => {
  const { entries, added, skipped } = seedEntries(['Muirgheal mac Seáin']);
  assert.deepEqual(entries, [{ typed: 'seain', spelling: 'Seáin' }]);
  assert.equal(added, 1);
  assert.equal(skipped, 0); // 'Muirgheal' lacks diacritics but the title produced a new entry
});

test('seedEntries: Ó title keeps the Ó in the family part', () => {
  const { entries } = seedEntries(['Áine Ó Faoláin']);
  assert.deepEqual(entries, [
    { typed: 'aine', spelling: 'Áine' },
    { typed: 'o faolain', spelling: 'Ó Faoláin' },
  ]);
});

test('seedEntries: two-word person splits on the single space', () => {
  const { entries } = seedEntries(['Rian Mathúna']);
  assert.deepEqual(entries, [{ typed: 'mathuna', spelling: 'Mathúna' }]); // 'Rian' has no diacritic
});

test('seedEntries: place titles derive one full-title entry', () => {
  const { entries } = seedEntries(['Tír na nÓg']);
  assert.deepEqual(entries, [{ typed: 'tir na nog', spelling: 'Tír na nÓg' }]);
});

test('seedEntries: titles with no diacritics are ignored', () => {
  const { added, skipped } = seedEntries(['Ulf', 'Fintan mac Dair', 'The Dagda']);
  assert.equal(added, 0);
  assert.equal(skipped, 3);
});

test('seedEntries: shared family across titles dedupes within the batch', () => {
  const { entries } = seedEntries(['Brothers Ó Faoláin', 'Clan Ó Faoláin']);
  assert.deepEqual(entries, [{ typed: 'o faolain', spelling: 'Ó Faoláin' }]);
});

test('seedEntries: dedupe against already-present entries', () => {
  const existing = [{ typed: 'o faolain', spelling: 'Ó Faoláin' }, { typed: 'aine', spelling: 'Áine' }];
  const { entries, added } = seedEntries(['Áine Ó Faoláin', 'Lonán Ó Faoláin'], existing);
  assert.deepEqual(entries, [{ typed: 'lonan', spelling: 'Lonán' }]);
  assert.equal(added, 1);
});

test('seedEntries: the worked example — 11 titles → 9 entries, 4 ignored titles', () => {
  const titles = [
    'Áine Ó Faoláin', 'Aodhán Ó Faoláin', 'Brothers Ó Faoláin',
    'Clan Ó Faoláin', 'Clan Mathúna', 'Fachtna Mathúna',
    'Lonán Ó Faoláin', 'Muirgheal mac Seáin', 'Rian Mathúna',
    'Tighernán Ó Cuilinn', 'Tír na nÓg',
  ];
  const { entries, added, skipped } = seedEntries(titles);
  assert.deepEqual(new Set(entries.map((e) => e.typed)), new Set([
    'aodhan', 'aine', 'lonan', 'mathuna', 'o cuilinn', 'o faolain', 'seain', 'tighernan', 'tir na nog',
  ]));
  assert.equal(added, 9);
  // Brothers, Clan Ó Faoláin, Fachtna Mathúna, Rian Mathúna contribute no new entry
  assert.equal(skipped, 4);
});

// ── helpers ─────────────────────────────────────────────────────────────

function countEntries(skippedEntry) { return skippedEntry.entries.length; }
function normalizeEntryTyped(typed) { return normalizeEntry({ typed, spelling: 'x' }); }
function normalizeSpelling(spelling) { return normalizeEntry({ typed: 'x', spelling }); }
