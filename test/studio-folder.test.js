import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { migrateStudioData, STUDIO_DIR, buildLinkIndex } from '../server/vault.js';
import { putTimeline, serializeTimeline, VERSION } from '../server/timeline.js';
import { recordDailyGoalWrite, readDailyGoal, createItem } from '../server/project.js';
import { createSnapshot, getSnapshot } from '../server/snapshots.js';
import { makeProjectFixture } from './helpers/fixture.js';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'studio-folder-'));
}

function writeOld(dir, rel, text) {
  const abs = path.join(dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
  return abs;
}

function assertSetup(dir, oldRel, newRel) {
  assert.equal(fs.existsSync(path.join(dir, oldRel)), true, `setup: old ${oldRel} exists`);
  assert.equal(fs.existsSync(path.join(dir, newRel)), false, `setup: new ${newRel} absent`);
}

const TIMELINE_DOC = serializeTimeline({
  version: VERSION,
  items: [{ id: 'note:1', kind: 'note', text: 'Opening image.', x: 380, side: 'above', createdAt: null }],
  acts: [],
});
const DAILY_GOAL_DOC = JSON.stringify({ date: '2026-12-20', wordsAdded: 42 }, null, 2) + '\n';
const SNAPSHOT_TEXT = '# Snapshot — Winter\'s Fire\nCreated: 2026-12-18T00:00:00.000Z\nScenes: 1\nWords: 4\nNote: old layout\n\n<!-- story-studio:payload -->\nW10=\n<!-- /story-studio:payload -->\n';

test('A-SF.1 timeline save writes Studio/timeline.json; no .story-studio appears', async () => {
  const dir = tmpDir();
  assert.equal(fs.existsSync(path.join(dir, STUDIO_DIR)), false, 'setup: no Studio/ yet');
  const res = await putTimeline(dir, {
    items: [{ id: 'note:1', kind: 'note', text: 'Opening image.', x: 380, side: 'above', createdAt: null }],
    acts: [], expectedMtimeMs: null,
  });
  assert.equal(res.ok, true);
  assert.equal(fs.existsSync(path.join(dir, 'Studio', 'timeline.json')), true);
  assert.equal(fs.existsSync(path.join(dir, '.story-studio')), false);
});

test('A-SF.2 daily goal record writes Studio/daily-goal.json and creates Studio/', () => {
  const dir = tmpDir();
  assert.equal(fs.existsSync(path.join(dir, STUDIO_DIR)), false, 'setup: no Studio/ yet');
  const res = recordDailyGoalWrite(dir, 5);
  assert.equal(res.ok, true);
  assert.equal(res.count, 5);
  assert.equal(fs.existsSync(path.join(dir, 'Studio', 'daily-goal.json')), true);
  assert.equal(readDailyGoal(dir).count, 5);
});

test('A-SF.3 new snapshot rel matches ^Studio/snapshots/.+\\.md$', () => {
  const dir = tmpDir();
  const project = path.join(dir, "Winter's Fire");
  fs.mkdirSync(path.join(project, 'Beats'), { recursive: true });
  fs.writeFileSync(path.join(project, "Winter's Fire Manuscript.md"), '---\nsceneFolder: Beats\nlongform:\n  scenes:\n    - Alpha\n---\n');
  fs.writeFileSync(path.join(project, 'Beats', 'Alpha.md'), '---\n---\n\nAlpha body.\n');
  const created = createSnapshot(project, { note: 'new layout' });
  assert.equal(created.ok, true);
  assert.match(created.path, /^Studio\/snapshots\/.+\.md$/);
});

test('A-SF.4 getSnapshot rejects old and malformed snapshot rels', () => {
  const dir = tmpDir();
  for (const rel of ['.snapshots/x.md', 'Studio/x.md', 'Studio/snapshots/../x.md']) {
    assert.throws(() => getSnapshot(dir, rel), /inside Studio\/snapshots\//, rel);
  }
});

test('A-SF.5 migration moves all three kinds with identical bytes', () => {
  const dir = tmpDir();
  writeOld(dir, '.story-studio/timeline.json', TIMELINE_DOC);
  writeOld(dir, '.daily-goal.json', DAILY_GOAL_DOC);
  writeOld(dir, '.snapshots/2026-12-18-000000.md', SNAPSHOT_TEXT);
  assertSetup(dir, '.story-studio/timeline.json', 'Studio/timeline.json');
  assertSetup(dir, '.daily-goal.json', 'Studio/daily-goal.json');
  assertSetup(dir, '.snapshots/2026-12-18-000000.md', 'Studio/snapshots/2026-12-18-000000.md');

  const result = migrateStudioData(dir);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.errors, []);
  assert.deepEqual([...result.moved].sort(), [
    '.daily-goal.json',
    '.snapshots/2026-12-18-000000.md',
    '.story-studio/timeline.json',
  ].sort());
  assert.equal(fs.readFileSync(path.join(dir, 'Studio', 'timeline.json'), 'utf8'), TIMELINE_DOC);
  assert.equal(fs.readFileSync(path.join(dir, 'Studio', 'daily-goal.json'), 'utf8'), DAILY_GOAL_DOC);
  assert.equal(fs.readFileSync(path.join(dir, 'Studio', 'snapshots', '2026-12-18-000000.md'), 'utf8'), SNAPSHOT_TEXT);
  assert.equal(fs.existsSync(path.join(dir, '.story-studio', 'timeline.json')), false);
  assert.equal(fs.existsSync(path.join(dir, '.daily-goal.json')), false);
  assert.equal(fs.existsSync(path.join(dir, '.snapshots', '2026-12-18-000000.md')), false);
});

test('A-SF.6 empty old folders are removed; a non-empty old folder stays', () => {
  const dir = tmpDir();
  writeOld(dir, '.story-studio/timeline.json', TIMELINE_DOC);
  writeOld(dir, '.snapshots/keep.txt', 'not a snapshot');
  const result = migrateStudioData(dir);
  assert.deepEqual(result.errors, []);
  assert.equal(fs.existsSync(path.join(dir, '.story-studio')), false, 'empty .story-studio removed');
  assert.equal(fs.existsSync(path.join(dir, '.snapshots', 'keep.txt')), true, 'non-empty .snapshots stays');
  assert.equal(fs.existsSync(path.join(dir, '.snapshots')), true);
});

test('A-SF.7 conflict keeps both files unchanged and names the old path', () => {
  const dir = tmpDir();
  writeOld(dir, '.story-studio/timeline.json', 'OLD BYTES');
  writeOld(dir, 'Studio/timeline.json', 'NEW BYTES');
  assert.equal(fs.readFileSync(path.join(dir, '.story-studio', 'timeline.json'), 'utf8'), 'OLD BYTES');
  assert.equal(fs.readFileSync(path.join(dir, 'Studio', 'timeline.json'), 'utf8'), 'NEW BYTES');
  const result = migrateStudioData(dir);
  assert.deepEqual(result.conflicts, ['.story-studio/timeline.json']);
  assert.deepEqual(result.moved, []);
  assert.deepEqual(result.errors, []);
  assert.equal(fs.readFileSync(path.join(dir, '.story-studio', 'timeline.json'), 'utf8'), 'OLD BYTES');
  assert.equal(fs.readFileSync(path.join(dir, 'Studio', 'timeline.json'), 'utf8'), 'NEW BYTES');
});

test('A-SF.8 a second migration call is a no-op', () => {
  const dir = tmpDir();
  writeOld(dir, '.story-studio/timeline.json', TIMELINE_DOC);
  writeOld(dir, '.daily-goal.json', DAILY_GOAL_DOC);
  assert.equal(migrateStudioData(dir).moved.length, 2);
  assert.deepEqual(migrateStudioData(dir), { moved: [], conflicts: [], errors: [] });
});

test('A-SF.9 a project with no studio data gets no Studio/ folder', () => {
  const dir = tmpDir();
  assert.deepEqual(migrateStudioData(dir), { moved: [], conflicts: [], errors: [] });
  assert.equal(fs.existsSync(path.join(dir, STUDIO_DIR)), false);
});

test('A-SF.10 buildLinkIndex skips root Studio/ only; nested Beats/Studio/ is indexed', () => {
  const dir = tmpDir();
  writeOld(dir, 'Studio/snapshots/hidden.md', '# hidden\n');
  writeOld(dir, 'Beats/Studio/visible.md', '# visible\n');
  writeOld(dir, 'Beats/plain.md', '# plain\n');
  const { index } = buildLinkIndex(dir);
  assert.equal(index.has('hidden'), false, 'Studio/snapshots/ not indexed');
  assert.equal(index.get('visible'), path.join('Beats', 'Studio', 'visible.md'));
  assert.equal(index.get('plain'), path.join('Beats', 'plain.md'));
});

test('A-SF.10 markdownBasenames skips scan-root Studio/ only (via createItem scene check)', () => {
  const fixture = makeProjectFixture({ prefix: 'studio-folder-scan-' });
  try {
    const dir = fixture.project;
    fs.mkdirSync(path.join(dir, 'Beats', 'Studio'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'Beats', 'Studio', 'Skipped.md'), '# skipped\n');
    fs.mkdirSync(path.join(dir, 'Beats', 'Deep', 'Studio'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'Beats', 'Deep', 'Studio', 'Nested.md'), '# nested\n');
    assert.equal(createItem(dir, { kind: 'scene', title: 'Skipped' }).ok, true, 'scan-root Studio/ file does not block creation');
    assert.equal(createItem(dir, { kind: 'scene', title: 'Nested' }).reason, 'conflict', 'nested Studio/ file still blocks creation');
  } finally {
    fixture.cleanup();
  }
});

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

test('A-SF.11 API on an old-layout project returns old snapshots and timeline, files at new paths', async (t) => {
  const fixture = makeProjectFixture({ prefix: 'studio-folder-api-' });
  const dir = fixture.project;
  writeOld(dir, '.story-studio/timeline.json', TIMELINE_DOC);
  writeOld(dir, '.snapshots/2026-12-18-000000.md', SNAPSHOT_TEXT);
  writeOld(dir, '.daily-goal.json', DAILY_GOAL_DOC);
  assertSetup(dir, '.story-studio/timeline.json', 'Studio/timeline.json');
  assertSetup(dir, '.snapshots/2026-12-18-000000.md', 'Studio/snapshots/2026-12-18-000000.md');

  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, VAULT: fixture.root, PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fixture.cleanup(); });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/config`, { headers: { 'x-project-path': dir } });
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 100));
  }

  const snaps = await (await fetch(`${base}/api/snapshots`, { headers: { 'x-project-path': dir } })).json();
  assert.equal(snaps.snapshots.length, 1);
  assert.equal(snaps.snapshots[0].path, 'Studio/snapshots/2026-12-18-000000.md');
  assert.equal(snaps.snapshots[0].note, 'old layout');

  const timeline = await (await fetch(`${base}/api/timeline`, { headers: { 'x-project-path': dir } })).json();
  assert.equal(timeline.ok, true);
  assert.equal(timeline.items.length, 1);
  assert.equal(timeline.items[0].text, 'Opening image.');

  assert.equal(fs.existsSync(path.join(dir, 'Studio', 'timeline.json')), true);
  assert.equal(fs.existsSync(path.join(dir, 'Studio', 'snapshots', '2026-12-18-000000.md')), true);
  assert.equal(fs.existsSync(path.join(dir, 'Studio', 'daily-goal.json')), true);
  assert.equal(fs.existsSync(path.join(dir, '.story-studio')), false);
  assert.equal(fs.existsSync(path.join(dir, '.snapshots')), false);
});
