import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveGrowth } from '../web/growth.js';

test('derives totals, fill and honest empty state', () => {
  const g = deriveGrowth({ totalWords: 48_230, wordTarget: 80_000 }, []);
  assert.equal(g.total, 48_230);
  assert.equal(g.target, 80_000);
  assert.equal(g.hasTarget, true);
  assert.ok(Math.abs(g.fillPct - 0.602875) < 1e-6);
  assert.deepEqual(g.points, []);
  assert.equal(g.hasSnapshots, false);
  assert.equal(g.skipped, 0);
});

test('no target set → no fill, no fake target line', () => {
  const g = deriveGrowth({ totalWords: 3_000, wordTarget: null }, []);
  assert.equal(g.hasTarget, false);
  assert.equal(g.target, null);
  assert.equal(g.fillPct, null);
});

test('invalid targets are refused, not shown as a line', () => {
  for (const bad of [0, -5, 'eighty thousand', 2_000_000, 1.5]) {
    const g = deriveGrowth({ totalWords: 100, wordTarget: bad }, []);
    assert.equal(g.hasTarget, false, `target ${bad}`);
    assert.equal(g.fillPct, null);
  }
});

test('fillPct is clamped at 100%', () => {
  const g = deriveGrowth({ totalWords: 90_000, wordTarget: 80_000 }, []);
  assert.equal(g.fillPct, 1);
});

test('snapshot points are sorted by createdAt ascending and current is not invented', () => {
  const snapshots = [
    { createdAt: '2026-12-18T09:00:00.000Z', words: 40_000 },
    { createdAt: '2026-12-10T09:00:00.000Z', words: 10_000 },
    { createdAt: '2026-12-14T09:00:00.000Z', words: 30_000 },
  ];
  const g = deriveGrowth({ totalWords: 48_230, wordTarget: 80_000 }, snapshots);
  assert.deepEqual(g.points.map((p) => p.words), [10_000, 30_000, 40_000]);
  assert.equal(g.hasSnapshots, true);
});

test('unreadable / unparseable snapshots are skipped and counted, never charted', () => {
  const snapshots = [
    { createdAt: '2026-12-10T09:00:00.000Z', words: 10_000 },
    { createdAt: null, words: 12_000 },             // no timestamp
    { createdAt: 'not-a-date', words: 12_000 },     // unparseable
    { createdAt: '2026-12-18T09:00:00.000Z', words: null }, // no count
    { createdAt: '2026-12-15T09:00:00.000Z', words: 20_000, unreadable: true },
    null,
  ];
  const g = deriveGrowth({ totalWords: 48_230, wordTarget: 80_000 }, snapshots);
  assert.deepEqual(g.points.map((p) => p.words), [10_000]);
  assert.equal(g.skipped, 5);
});

test('snapshot word counts are floored and non-numeric totals are safe', () => {
  const g = deriveGrowth({ totalWords: '48230', wordTarget: 80_000 }, []);
  assert.equal(g.total, 48_230);
  assert.equal(deriveGrowth({}, null).total, 0);
  const withCount = deriveGrowth({ totalWords: NaN, wordTarget: 5_000 }, [{ createdAt: '2026-12-10T09:00:00.000Z', words: 10.9 }]);
  assert.equal(withCount.total, 0);
  assert.deepEqual(withCount.points.map((p) => p.words), [10]);
});
