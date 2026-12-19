/**
 * growth.js — word-growth chart data derivation.
 *
 * Pure module: no DOM, no fs, no network. Inputs are the GET /api/project
 * fields ({ totalWords, wordTarget }) and the GET /api/snapshots list
 * ({ createdAt, words, unreadable }) — Option A, client-derived, zero server
 * changes. Honest by construction: snapshots that cannot be parsed or carry
 * no usable word count are skipped and counted, never invented.
 *
 * Output — one object the popover renders with:
 *   {
 *     total,          // integer words in the current manuscript (>= 0)
 *     target,         // integer target or null when unset/invalid
 *     hasTarget,      // target !== null
 *     fillPct,        // 0..1 fill of the target bar, or null when no target
 *     points,         // [{ createdAt, words }] — snapshot points, createdAt ascending
 *     skipped,        // count of snapshots excluded as unreadable/invalid
 *     hasSnapshots,   // points.length > 0
 *   }
 * Snapshot timestamps are used as-is (no calendar bucketing) — the studio
 * never invents a daily series beyond the single current day.
 */

function safeCount(value) {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

function safeTarget(value) {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 1_000_000) return null;
  return n;
}

export function deriveGrowth(project, snapshots) {
  const total = safeCount(project?.totalWords) ?? 0;
  const target = safeTarget(project?.wordTarget);
  const points = [];
  let skipped = 0;
  for (const snap of Array.isArray(snapshots) ? snapshots : []) {
    if (!snap || typeof snap !== 'object') { skipped++; continue; }
    if (snap.unreadable) { skipped++; continue; }
    const createdAt = typeof snap.createdAt === 'string' && snap.createdAt.trim() !== '' ? snap.createdAt.trim() : null;
    if (!createdAt || !Number.isFinite(new Date(createdAt).getTime())) { skipped++; continue; }
    const words = safeCount(snap.words);
    if (words === null) { skipped++; continue; }
    points.push({ createdAt, words });
  }
  points.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return {
    total,
    target,
    hasTarget: target !== null,
    fillPct: target !== null ? Math.min(1, total / target) : null,
    points,
    skipped,
    hasSnapshots: points.length > 0,
  };
}
