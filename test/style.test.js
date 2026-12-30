// Token rules for web/style.css that a screenshot can miss: every token is
// defined in every theme, shadows are translucent, and text pairs are readable.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(ROOT, 'web', 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const themes = [...css.matchAll(/:is\(html, \.theme-swatch\)\[data-theme-style="(\w+)"\]\[data-theme-mode="(\w+)"\] \{([^}]*)\}/g)]
  .map(([, style, mode, body]) => ({
    name: `${style} ${mode}`,
    vars: Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]])),
  }));

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (a, b, p) => a.map((v, i) => v * (1 - p) + b[i] * p);
const lum = (c) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('all ten theme blocks exist and define the same tokens', () => {
  assert.equal(themes.length, 10);
  const keys = Object.keys(themes[0].vars).sort();
  for (const t of themes) assert.deepEqual(Object.keys(t.vars).sort(), keys, t.name);
});

test('every var() without a fallback is defined', () => {
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((v) => !defined.has(v)), []);
});

test('theme shadows are translucent', () => {
  for (const t of themes) assert.doesNotMatch(t.vars['--shadow'], /rgb\(|rgba\((\s*\d+\s*,){2}\s*\d+\s*\)/, t.name);
});

test('text tokens reach 4.5:1 on the surfaces that carry them', () => {
  for (const { name, vars } of themes) {
    const c = (k) => rgb(vars[k]);
    const tint = mix(c('--chrome'), c('--accent'), 0.13);
    const ink = mix(c('--accent'), c('--text'), 0.2);
    const pairs = [
      ['muted on surface-2', c('--muted'), c('--surface-2')],
      ['muted on chrome', c('--muted'), c('--chrome')],
      ['muted on surface', c('--muted'), c('--surface')],
      ['text on tint', c('--text'), tint],
      ['accent-ink on tint', ink, tint],
      ['accent-ink on chrome', ink, c('--chrome')],
      ['accent-text on accent', c('--accent-text'), c('--accent')],
      ['done pill', c('--done-text'), c('--done-bg')],
    ];
    for (const [label, a, b] of pairs) {
      assert.ok(contrast(a, b) >= 4.5, `${name}: ${label} is ${contrast(a, b).toFixed(2)}`);
    }
  }
});
