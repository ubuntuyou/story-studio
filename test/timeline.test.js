import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  TIMELINE_DIR, TIMELINE_FILE, VERSION, emptyTimeline, timelinePath,
  validateTimelineItems, parseTimeline, serializeTimeline,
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
  const items = seedTimeline(seedScenes(['Alpha', 'Beta', 'Gamma']));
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
  const bad = parseTimeline('not json');
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'invalid-file');
  const wrongVersion = parseTimeline('{"version":2,"items":[]}');
  assert.equal(wrongVersion.ok, false);
  assert.equal(wrongVersion.reason, 'version-unsupported');
});

test('serializeTimeline round-trips the sidecar shape byte-identically', () => {
  const doc = { version: VERSION, items: [item()] };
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
  const doc = { version: VERSION, items: [item()] };
  const result = await await putTimeline(dir, { items: doc.items, expectedMtimeMs: null });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(timelinePath(dir), 'utf8')), doc);
  assert.ok(result.mtimeMs);
});

test('putTimeline writes a file whose re-serialization is byte-identical', async () => {
  const dir = tmpDir();
  const items = [item(), item({ id: 'item-2', kind: 'note', text: 'a note', side: 'below' })];
  await putTimeline(dir, { items, expectedMtimeMs: null });
  const raw = fs.readFileSync(timelinePath(dir), 'utf8');
  // stable format: re-serializing the parsed contents reproduces the file exactly.
  assert.equal(serializeTimeline(JSON.parse(raw)), raw);
});

test('putTimeline reports changed=false on an identical rewrite', async () => {
  const dir = tmpDir();
  const items = [item()];
  await putTimeline(dir, { items, expectedMtimeMs: null });
  const first = fs.readFileSync(timelinePath(dir), 'utf8');
  const mtimeMs = fs.statSync(timelinePath(dir)).mtimeMs;
  const again = await putTimeline(dir, { items, expectedMtimeMs: mtimeMs });
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  assert.equal(fs.readFileSync(timelinePath(dir), 'utf8'), first);
});

test('putTimeline rejects a stale expectedMtimeMs', async () => {
  const dir = tmpDir();
  const items = [item()];
  await putTimeline(dir, { items, expectedMtimeMs: null });
  const result = await putTimeline(dir, { items, expectedMtimeMs: 12_345_678.9 });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stale-mtime');
});

test('putTimeline requires a non-null expectedMtimeMs once the file exists', async () => {
  const dir = tmpDir();
  const items = [item()];
  await putTimeline(dir, { items, expectedMtimeMs: null });
  const result = await await putTimeline(dir, { items, expectedMtimeMs: null });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'expected-mtime-required');
});

test('putTimeline rejects an invalid item list without writing anything', async () => {
  const dir = tmpDir();
  const result = await putTimeline(dir, { items: [item({ side: 'middle' })], expectedMtimeMs: null });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad-items');
  assert.equal(fs.existsSync(timelinePath(dir)), false);
});

test('getTimeline reflects the file written by putTimeline (round trip)', async () => {
  const dir = tmpDir();
  const items = [item(), item({ id: 'item-2', kind: 'note', text: 'a note', side: 'below', x: 700 })];
  await putTimeline(dir, { items, expectedMtimeMs: null });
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
