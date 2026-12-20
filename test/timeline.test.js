import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  TIMELINE_DIR, TIMELINE_FILE, VERSION, emptyTimeline, timelinePath,
  validateTimelineItems, validateTimelineActs, clampTimelineActs,
  evenThirdsActs, parseTimeline, serializeTimeline,
  getTimeline, putTimeline,
} from '../server/timeline.js';
import { seedTimeline } from '../web/timeline.js';

function tmpDir(tag = 'story-timeline') {
  return fs.mkdtempSync(path.join(os.tmpdir(), `${tag}-`));
}

function seedScenes(titles) {
  return titles.map((title) => ({ title, path: `${title}.md`, missing: false }));
}

function item(overrides = {}) {
  return {
    id: 'item-1',
    kind: 'scene',
    title: 'Birth of a Flame',
    x: 200,
    side: 'above',
    createdAt: null,
    ...overrides,
  };
}

test('seedTimeline alternates sides and walks x by 340', () => {
  const { items, acts } = seedTimeline(seedScenes(['Alpha', 'Beta', 'Gamma']));
  assert.deepEqual(acts, [1, 2]);
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((i) => i.x), [300, 640, 980]);
  assert.deepEqual(items.map((i) => i.side), ['above', 'below', 'above']);
  assert.equal(items[0].id, 'scene:alpha');
  assert.equal(items[1].kind, 'scene');
});

test('validateTimelineItems accepts a well-formed list', () => {
  const items = [item(), item({ id: 'n1', kind: 'note', text: 'remember this', side: 'below', x: -40 })];
  const result = validateTimelineItems(items);
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 2);
});

test('validateTimelineItems rejects bad sides and x', () => {
  assert.equal(validateTimelineItems([item({ side: 'middle' })]).ok, false);
  assert.equal(validateTimelineItems([item({ x: NaN })]).ok, false);
  assert.equal(validateTimelineItems([item({ x: 2_000_000 })]).ok, false);
  assert.equal(validateTimelineItems([item({ id: '' })]).ok, false);
});

test('validateTimelineItems rejects empty or oversized note text', () => {
  const empty = validateTimelineItems([item({ kind: 'note', text: '   ' })]);
  assert.equal(empty.ok, false);
  const oversized = validateTimelineItems([item({ kind: 'note', text: 'x'.repeat(501) })]);
  assert.equal(oversized.ok, false);
});

test('validateTimelineItems rejects duplicate scene titles (case-insensitive)', () => {
  const result = validateTimelineItems([item(), item({ id: 'item-2', title: 'birth of a flame' })]);
  assert.equal(result.ok, false);
});

test('parseTimeline distinguishes missing file and bad content', () => {
  const dir = tmpDir();
  const missingFile = parseTimeline(null);
  assert.equal(missingFile.ok, true);
  assert.deepEqual(missingFile.items, []);
  const parsed = parseTimeline('{"version":1,"items":[]}');
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.acts, []);
  const v2 = parseTimeline('{"version":2,"items":[],"acts":[]}');
  assert.equal(v2.ok, true);
  assert.deepEqual(v2.acts, []);
  const bad = parseTimeline('not json');
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'invalid-file');
  const wrongVersion = parseTimeline('{"version":3,"items":[]}');
  assert.equal(wrongVersion.ok, false);
  assert.equal(wrongVersion.reason, 'version-unsupported');
  const badActs = parseTimeline('{"version":2,"items":[],"acts":[1]}');
  assert.equal(badActs.ok, false);
});

test('serializeTimeline round-trips the sidecar shape byte-identically', () => {
  const doc = { version: VERSION, items: [item()], acts: [] };
  const raw = serializeTimeline(doc);
  assert.equal(raw.endsWith('\n'), true);
  assert.deepEqual(JSON.parse(raw), doc);
});

test('getTimeline returns missing-file on a clean directory', async () => {
  const dir = tmpDir();
  const result = await getTimeline(dir);
  assert.equal(result.ok, true);
  assert.deepEqual(result.items, []);
  assert.equal(result.mtimeMs, null);
});

test('putTimeline writes the sidecar and reports changed=true on first write', async () => {
  const dir = tmpDir();
  const doc = { version: VERSION, items: [item()], acts: [] };
  const result = await await putTimeline(dir, { items: doc.items, acts: doc.acts, expectedMtimeMs: null });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(timelinePath(dir), 'utf8')), doc);
  assert.ok(result.mtimeMs);
});

test('putTimeline writes a file whose re-serialization is byte-identical', async () => {
  const dir = tmpDir();
  const items = [item(), item({ id: 'item-2', kind: 'note', text: 'a note', side: 'below' })];
  await putTimeline(dir, { items, acts: [], expectedMtimeMs: null });
  const raw = fs.readFileSync(timelinePath(dir), 'utf8');
  // stable format: re-serializing the parsed contents reproduces the file exactly.
  assert.equal(serializeTimeline(JSON.parse(raw)), raw);
});

test('putTimeline reports changed=false on an identical rewrite', async () => {
  const dir = tmpDir();
  const items = [item()];
  await putTimeline(dir, { items, acts: [], expectedMtimeMs: null });
  const first = fs.readFileSync(timelinePath(dir), 'utf8');
  const mtimeMs = fs.statSync(timelinePath(dir)).mtimeMs;
  const again = await putTimeline(dir, { items, acts: [], expectedMtimeMs: mtimeMs });
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  assert.equal(fs.readFileSync(timelinePath(dir), 'utf8'), first);
});

test('putTimeline rejects a stale expectedMtimeMs', async () => {
  const dir = tmpDir();
  const items = [item()];
  await putTimeline(dir, { items, acts: [], expectedMtimeMs: null });
  const result = await putTimeline(dir, { items, acts: [], expectedMtimeMs: 12_345_678.9 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stale-mtime');
});

test('putTimeline requires a non-null expectedMtimeMs once the file exists', async () => {
  const dir = tmpDir();
  const items = [item()];
  await putTimeline(dir, { items, acts: [], expectedMtimeMs: null });
  const result = await await putTimeline(dir, { items, acts: [], expectedMtimeMs: null });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'expected-mtime-required');
});

test('putTimeline rejects an invalid item list without writing anything', async () => {
  const dir = tmpDir();
  const result = await putTimeline(dir, { items: [item({ side: 'middle' })], acts: [], expectedMtimeMs: null });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad-items');
  assert.equal(fs.existsSync(timelinePath(dir)), false);
});

test('getTimeline reflects the file written by putTimeline (round trip)', async () => {
  const dir = tmpDir();
  const items = [item(), item({ id: 'item-2', kind: 'note', text: 'a note', side: 'below', x: 700 })];
  await putTimeline(dir, { items, acts: [], expectedMtimeMs: null });
  const result = await getTimeline(dir);
  assert.equal(result.ok, true);
  // normalize items through the same path putTimeline does, then compare.
  const normalized = result.items.map((i) => ({ ...i }));
  assert.deepEqual(normalized, items.map((i) => ({
    ...i,
    title: i.kind === 'scene' ? i.title : undefined,
    text: i.kind === 'note' ? i.text : undefined,
  })).map((i) => { const o = {}; for (const [k, v] of Object.entries(i)) if (v !== undefined) o[k] = v; return o; }));
  assert.ok(result.mtimeMs);
});

test('timelinePath stays inside the project folder', () => {
  const dir = tmpDir();
  assert.equal(timelinePath(dir), path.join(dir, TIMELINE_DIR, TIMELINE_FILE));
});

test('evenThirdsActs follows the even-thirds rule', () => {
  assert.deepEqual(evenThirdsActs(0), []);
  assert.deepEqual(evenThirdsActs(1), []);
  assert.deepEqual(evenThirdsActs(2), [1]);
  assert.deepEqual(evenThirdsActs(5), [1, 3]);
  assert.deepEqual(evenThirdsActs(6), [2, 4]);
  assert.deepEqual(evenThirdsActs(3), [1, 2]);
});

test('validateTimelineActs accepts boundaries and rejects bad acts', () => {
  assert.equal(validateTimelineActs([], 0).ok, true);
  assert.equal(validateTimelineActs([], 1).ok, true);
  assert.equal(validateTimelineActs([1], 2).ok, true);
  assert.equal(validateTimelineActs([2, 4], 6).ok, true);
  assert.equal(validateTimelineActs([0], 3).ok, false);
  assert.equal(validateTimelineActs([3], 3).ok, false);
  assert.equal(validateTimelineActs([1, 1], 4).ok, false);
  assert.equal(validateTimelineActs([2, 1], 4).ok, false);
  assert.equal(validateTimelineActs([1.5], 3).ok, false);
  assert.equal(validateTimelineActs('1', 3).ok, false);
  assert.equal(validateTimelineActs([1], 1).ok, false);
  assert.equal(validateTimelineActs([1], 0).ok, false);
});

test('clampTimelineActs drops invalid and clamps out-of-range breaks', () => {
  assert.deepEqual(clampTimelineActs([1, 3], 6), [1, 3]);
  assert.deepEqual(clampTimelineActs([1, 9], 4), [1, 3]);
  assert.deepEqual(clampTimelineActs([0, 2], 4), [1, 2]);
  assert.deepEqual(clampTimelineActs(['x', 2], 4), [2]);
  assert.deepEqual(clampTimelineActs([1, 2], 1), []);
  assert.deepEqual(clampTimelineActs('nope', 4), []);
});

test('seedTimeline acts for 0/1/2/5/6 scenes', () => {
  assert.deepEqual(seedTimeline([]).acts, []);
  assert.deepEqual(seedTimeline(seedScenes(['A'])).acts, []);
  assert.deepEqual(seedTimeline(seedScenes(['A', 'B'])).acts, [1]);
  assert.deepEqual(seedTimeline(seedScenes(['A', 'B', 'C', 'D', 'E'])).acts, [1, 3]);
  assert.deepEqual(seedTimeline(seedScenes(['A', 'B', 'C', 'D', 'E', 'F'])).acts, [2, 4]);
});

test('v1 migration derives thirds acts and next PUT writes v2', async () => {
  const raw = JSON.stringify({
    version: 1,
    items: ['A', 'B', 'C', 'D', 'E', 'F'].map((t, i) => ({ id: `scene:${t.toLowerCase()}`, kind: 'scene', title: t, x: 300 + i * 340, side: i % 2 ? 'below' : 'above', createdAt: null })),
  });
  const parsed = parseTimeline(raw);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.acts, [2, 4]);
  const dir = tmpDir();
  const result = await putTimeline(dir, { items: parsed.items, acts: parsed.acts, expectedMtimeMs: null });
  assert.equal(result.ok, true);
  const written = JSON.parse(fs.readFileSync(timelinePath(dir), 'utf8'));
  assert.equal(written.version, 2);
  assert.deepEqual(written.acts, [2, 4]);
  const loaded = await getTimeline(dir);
  assert.deepEqual(loaded.acts, [2, 4]);
});

test('acts-only change writes; identical re-PUT with acts is a no-op', async () => {
  const dir = tmpDir();
  const items = ['A', 'B', 'C', 'D', 'E', 'F'].map((t, i) => ({ id: `scene:${t.toLowerCase()}`, kind: 'scene', title: t, x: 300 + i * 340, side: i % 2 ? 'below' : 'above', createdAt: null }));
  await putTimeline(dir, { items, acts: [2, 4], expectedMtimeMs: null });
  const mtime = fs.statSync(timelinePath(dir)).mtimeMs;
  const moved = await putTimeline(dir, { items, acts: [1, 3], expectedMtimeMs: mtime });
  assert.equal(moved.ok, true);
  assert.equal(moved.changed, true);
  const mtime2 = fs.statSync(timelinePath(dir)).mtimeMs;
  const again = await putTimeline(dir, { items, acts: [1, 3], expectedMtimeMs: mtime2 });
  assert.equal(again.changed, false);
});

test('putTimeline refuses bad acts without writing', async () => {
  const dir = tmpDir();
  const result = await putTimeline(dir, { items: [item()], acts: [1], expectedMtimeMs: null });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad-acts');
  assert.equal(fs.existsSync(timelinePath(dir)), false);
});

test('emptyTimeline is v2 with acts', () => {
  assert.deepEqual(emptyTimeline(), { version: 2, items: [], acts: [] });
});
