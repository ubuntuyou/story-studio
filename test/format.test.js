import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleWrap, tokenAt } from '../web/format.js';

// ── toggleWrap ─────────────────────────────────────────────────────────

test('toggleWrap: wraps an unwrapped selection', () => {
  const r = toggleWrap('word', '**', '**');
  assert.equal(r.text, '**word**');
  assert.deepEqual([r.innerStart, r.innerEnd], [2, 6]);
});

test('toggleWrap: unwraps an exactly-wrapped selection', () => {
  const r = toggleWrap('**word**', '**', '**');
  assert.equal(r.text, 'word');
  assert.deepEqual([r.innerStart, r.innerEnd], [0, 4]);
});

test('toggleWrap: italic over a bold selection — raw-edge toggle removes the outer literal pair', () => {
  // **bold** with italic: starts and ends with '*' → the OUTERMOST '*' layer is removed.
  // nested markup is not parsed (VS Code / Obsidian-style raw edge toggle) — documented.
  const r = toggleWrap('**bold**', '*', '*');
  assert.equal(r.text, '*bold*');
});

test('toggleWrap: bold over a bold+italic selection removes one bold layer', () => {
  const r = toggleWrap('***bold***', '**', '**');
  assert.equal(r.text, '*bold*');
});

test('toggleWrap: underline pair (asymmetric markers)', () => {
  const wrapped = toggleWrap('word', '<u>', '</u>');
  assert.equal(wrapped.text, '<u>word</u>');

  const unwrapped = toggleWrap('<u>word</u>', '<u>', '</u>');
  assert.equal(unwrapped.text, 'word');
  assert.deepEqual([unwrapped.innerStart, unwrapped.innerEnd], [0, 4]);
});

test('toggleWrap: multi-line selection is wrapped whole', () => {
  const r = toggleWrap('line one\nline two', '~~', '~~');
  assert.equal(r.text, '~~line one\nline two~~');
});

test('toggleWrap: empty text wraps to the bare markers', () => {
  const r = toggleWrap('', '**', '**');
  assert.equal(r.text, '****');
});

test('toggleWrap: pathological empty inner content is never destroyed', () => {
  const r = toggleWrap('****', '**', '**');
  assert.equal(r.text, '********'); // treated as un-wrapped (empty inner) → wrapped
});

test('toggleWrap: overlapping symmetric markers fall back to wrap', () => {
  const r = toggleWrap('***', '**', '**');
  assert.equal(r.text, '*******');
});

// ── tokenAt ────────────────────────────────────────────────────────────

test('tokenAt: caret inside a token returns the whole token', () => {
  assert.equal(tokenAt('aine', 2), 'aine');
});

test('tokenAt: caret past the last char returns the token', () => {
  // caret at end of line: the char to the right does not exist
  assert.equal(tokenAt('aine', 4), 'aine');
});

test('tokenAt: boundary caret returns the token to the left', () => {
  // the word just typed, directly left of the boundary character
  assert.equal(tokenAt('aine ', 4), 'aine');
});

test('tokenAt: caret at line start on a token returns the first token', () => {
  assert.equal(tokenAt('hello world', 0), 'hello');
});

test('tokenAt: boundary caret with no token to the left picks the first token to the right', () => {
  assert.equal(tokenAt('  hello', 1), 'hello');
});

test('tokenAt: an all-boundary line returns null', () => {
  assert.strictEqual(tokenAt('   ', 1), null);
});

test('tokenAt: caret beyond the end of the line returns null', () => {
	// char to the right does not exist; no token anywhere on the line
	assert.strictEqual(tokenAt('abc', 99), null);
});
