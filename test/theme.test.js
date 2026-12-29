import test from 'node:test';
import assert from 'node:assert/strict';
import { THEME_STYLES, THEME_MODES, DEFAULT_THEME, isValidTheme, parseTheme, serializeTheme, resolveTheme } from '../web/theme.js';

test('defaults are nocturne + light (owner decision, 2026-12-19)', () => {
  assert.deepEqual(DEFAULT_THEME, { style: 'nocturne', mode: 'light' });
  assert.deepEqual(THEME_STYLES, ['corkboard', 'editorial', 'nocturne', 'classic', 'journal']);
  assert.deepEqual(THEME_MODES, ['light', 'dark', 'system']);
});

test('resolveTheme: explicit modes ignore the OS', () => {
  for (const style of THEME_STYLES) {
    assert.deepEqual(resolveTheme({ style, mode: 'light' }, true), { style, mode: 'light', resolved: 'light' });
    assert.deepEqual(resolveTheme({ style, mode: 'light' }, false), { style, mode: 'light', resolved: 'light' });
    assert.deepEqual(resolveTheme({ style, mode: 'dark' }, false), { style, mode: 'dark', resolved: 'dark' });
    assert.deepEqual(resolveTheme({ style, mode: 'dark' }, true), { style, mode: 'dark', resolved: 'dark' });
  }
});

test('resolveTheme: system follows the OS', () => {
  assert.equal(resolveTheme({ style: 'classic', mode: 'system' }, true).resolved, 'dark');
  assert.equal(resolveTheme({ style: 'classic', mode: 'system' }, false).resolved, 'light');
});

test('resolveTheme: invalid input falls back to the defaults', () => {
  assert.deepEqual(resolveTheme(null, true), { style: 'nocturne', mode: 'light', resolved: 'light' });
  assert.deepEqual(resolveTheme({ style: 'bauhaus', mode: 'dark' }, false), { ...DEFAULT_THEME, resolved: 'light' });
});

test('parseTheme: null / empty / bad JSON / wrong types → defaults', () => {
  for (const raw of [null, undefined, '', 'not json', '42', '"classic"', '[]', '{}']) {
    assert.deepEqual(parseTheme(raw), DEFAULT_THEME, JSON.stringify(raw));
  }
});

test('parseTheme: field-by-field fallback, extra keys ignored', () => {
  assert.deepEqual(parseTheme('{"style":"corkboard","mode":"dark"}'), { style: 'corkboard', mode: 'dark' });
  assert.deepEqual(parseTheme('{"style":"bauhaus","mode":"dark"}'), { style: 'nocturne', mode: 'dark' });
  assert.deepEqual(parseTheme('{"style":"editorial","mode":"sepia"}'), { style: 'editorial', mode: 'light' });
  assert.deepEqual(parseTheme('{"style":"classic","mode":"system","extra":1}'), { style: 'classic', mode: 'system' });
  assert.deepEqual(parseTheme('{"style":1,"mode":true}'), DEFAULT_THEME);
});

test('serializeTheme round-trips valid themes; invalid → defaults', () => {
  for (const style of THEME_STYLES) {
    for (const mode of THEME_MODES) {
      assert.deepEqual(parseTheme(serializeTheme({ style, mode })), { style, mode });
    }
  }
  assert.equal(serializeTheme({ style: 'nope', mode: 'nope' }), JSON.stringify(DEFAULT_THEME));
  assert.equal(serializeTheme(null), JSON.stringify(DEFAULT_THEME));
});

test('isValidTheme', () => {
  assert.equal(isValidTheme({ style: 'classic', mode: 'system' }), true);
  assert.equal(isValidTheme({ style: 'classic' }), false);
  assert.equal(isValidTheme({ style: 'classic', mode: 'dark', extra: 1 }), true);
  assert.equal(isValidTheme(null), false);
  assert.equal(isValidTheme('classic'), false);
});
