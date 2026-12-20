import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import net from 'node:net';
import {
  editManifestKey,
  setDailyTarget,
  readDailyGoal,
  recordDailyGoalWrite,
} from '../server/project.js';
import { countWords } from '../server/vault.js';

// ── Pure unit tests: surgical editManifestKey (dailyTarget) ───────

const FM = [
  'longform:',
  '  format: scenes',
  '  sceneFolder: Beats',
  '  scenes:',
  '    - Imbolc',
  '    - Portent',
  '  ignoredFiles: []',
  '',
  'title: "Winter\'s Fire"',
].join('\n');

test('dailyTarget: insert missing key — byte-identical except the inserted line', () => {
  const out = editManifestKey(FM, 'dailyTarget', 500);
  assert.equal(out.changed, true);
  const lines = out.text.split('\n');
  const idx = lines.indexOf('  dailyTarget: 500');
  assert.notEqual(idx, -1);
  assert.equal(lines[idx - 1], '  ignoredFiles: []');
  assert.equal(lines[idx + 1], '');
  const other = lines.filter((l) => !l.trim().startsWith('dailyTarget:'));
  assert.deepEqual(other, FM.split('\n'));
});

test('dailyTarget: insert preserves CRLF line endings byte-for-byte', () => {
  const fm = 'longform:\r\n  format: scenes\r\n  ignoredFiles: []\r\nend: true\r\n';
  const out = editManifestKey(fm, 'dailyTarget', 42);
  assert.ok(out.text.includes('  dailyTarget: 42\r\n'), 'new line keeps CRLF');
});

test('dailyTarget: replace in place — unchanged other bytes', () => {
  const fm = 'longform:\n  format: scenes\n  dailyTarget: 400\n  ignoredFiles: []\ntitle: "X"\n';
  const out = editManifestKey(fm, 'dailyTarget', 550);
  assert.equal(out.changed, true);
  const lines = out.text.split('\n');
  assert.ok(lines.includes('  dailyTarget: 550'));
  const other = lines.filter((l) => !l.trim().startsWith('dailyTarget:'));
  assert.deepEqual(other, fm.split('\n').filter((l) => !l.trim().startsWith('dailyTarget:')));
});

test('dailyTarget: unchanged target → changed:false', () => {
  const fm = 'longform:\n  dailyTarget: 400\n  ignoredFiles: []\n';
  const out = editManifestKey(fm, 'dailyTarget', 400);
  assert.equal(out.changed, false);
  assert.equal(out.text, fm);
});

test('dailyTarget: null clears the key (line removed)', () => {
  const fm = 'longform:\n  dailyTarget: 400\n  ignoredFiles: []\ntitle: "X"\n';
  const out = editManifestKey(fm, 'dailyTarget', null);
  assert.equal(out.changed, true);
  const lines = out.text.split('\n');
  assert.ok(!lines.some((l) => l.trim().startsWith('dailyTarget:')));
  assert.ok(lines.includes('  ignoredFiles: []'));
});

test('dailyTarget: garbled value is replaced, not trusted', () => {
  const fm = 'longform:\n  dailyTarget: soon\n  ignoredFiles: []\n';
  const out = editManifestKey(fm, 'dailyTarget', 700);
  assert.ok(out.text.includes('  dailyTarget: 700\n'));
});

test('dailyTarget: invalid target throws', () => {
  assert.throws(() => editManifestKey(FM, 'dailyTarget', 0), /positive integer/);
  assert.throws(() => editManifestKey(FM, 'dailyTarget', 1_000_001), /positive integer/);
  assert.throws(() => editManifestKey(FM, 'dailyTarget', 1.5), /positive integer/);
  assert.throws(() => editManifestKey(FM, 'dailyTarget', '500'), /positive integer/);
});

test('dailyTarget: missing longform block throws', () => {
  assert.throws(() => editManifestKey('just: text\n', 'dailyTarget', 500), /no longform block/);
});

test('dailyTarget: duplicate keys throw', () => {
  const fm = 'longform:\n  dailyTarget: 1\n  dailyTarget: 2\n';
  assert.throws(() => editManifestKey(fm, 'dailyTarget', 500), /multiple dailyTarget/);
});

// ── Pure unit tests: sidecar read/record ───────────────────────────────

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'studio-daily-goal-'));
}

function sidecarPath(dir) {
  const p = path.join(dir, 'Studio', 'daily-goal.json');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  return p;
}

function localToday() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

test('readDailyGoal: missing sidecar → 0 for today', () => {
  const dir = tmpDir();
  const goal = readDailyGoal(dir);
  assert.equal(goal.count, 0);
  assert.equal(goal.date, localToday());
});

test('readDailyGoal: corrupt JSON → 0 for today', () => {
  const dir = tmpDir();
  fs.writeFileSync(sidecarPath(dir), 'not json at all');
  const goal = readDailyGoal(dir);
  assert.equal(goal.count, 0);
  assert.equal(goal.date, localToday());
});

test('readDailyGoal: stale date → 0 for today (reset)', () => {
  const dir = tmpDir();
  fs.writeFileSync(sidecarPath(dir), JSON.stringify({ date: '2020-01-01', wordsAdded: 999 }));
  const goal = readDailyGoal(dir);
  assert.equal(goal.count, 0);
});

test('readDailyGoal: valid same-day sidecar → count', () => {
  const dir = tmpDir();
  fs.writeFileSync(sidecarPath(dir), JSON.stringify({ date: localToday(), wordsAdded: 42 }));
  assert.equal(readDailyGoal(dir).count, 42);
});

test('recordDailyGoalWrite: no-op when wordsAdded <= 0 (file not created)', () => {
  const dir = tmpDir();
  const out = recordDailyGoalWrite(dir, 0);
  assert.equal(out.ok, true);
  assert.equal(fs.existsSync(sidecarPath(dir)), false);
});

test('recordDailyGoalWrite: same-day deltas accumulate', () => {
  const dir = tmpDir();
  recordDailyGoalWrite(dir, 100);
  recordDailyGoalWrite(dir, 50);
  assert.equal(readDailyGoal(dir).count, 150);
});

test('recordDailyGoalWrite: stale date resets (not adds)', () => {
  const dir = tmpDir();
  fs.writeFileSync(sidecarPath(dir), JSON.stringify({ date: '2020-01-01', wordsAdded: 999 }));
  recordDailyGoalWrite(dir, 100);
  assert.equal(readDailyGoal(dir).count, 100);
});

test('recordDailyGoalWrite: corrupt existing sidecar resets', () => {
  const dir = tmpDir();
  fs.writeFileSync(sidecarPath(dir), 'garbage');
  recordDailyGoalWrite(dir, 30);
  assert.equal(readDailyGoal(dir).count, 30);
});

// ── API round-trip tests ───────────────────────────────────────────────

// Hermetic synthetic fixture — never the real vault (its live contents may
// legitimately hold a target or a sidecar from owner use, which must not leak
// into these tests).
function tempFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-daily-goal-api-'));
  const projectDir = path.join(dir, "Winter's Fire");
  fs.mkdirSync(path.join(projectDir, 'Beats'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, "Winter's Fire Manuscript.md"), [
    '---',
    'longform:',
    '  format: scenes',
    "  title: Winter's Fire",
    '  workflow: Submission DOCX',
    '  sceneFolder: Beats',
    '  scenes:',
    '    - Scene A',
    '    - Scene B',
    '---',
    "# Winter's Fire",
    '',
  ].join('\n'));
  const scene = (name, line) => [
    '---',
    'cssclasses:',
    '  - indent',
    'tags:',
    '  - Beats',
    '---',
    "[[Winter's Fire]]",
    `### ${name}`,
    '',
    line,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(projectDir, 'Beats', 'Scene A.md'), scene('Scene A', 'A small scene of a few words here.'));
  fs.writeFileSync(path.join(projectDir, 'Beats', 'Scene B.md'), scene('Scene B', 'Another small scene here.'));
  return dir;
}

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

async function withProject(t, fn) {
  const vaultPath = tempFixture();
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, VAULT: vaultPath, PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fs.rmSync(vaultPath, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  const projectPath = path.join(vaultPath, "Winter's Fire");
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/config`, { headers: { 'x-project-path': projectPath } });
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise(r => setTimeout(r, 100));
  }
  const proj = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
  await fn({ base, vaultPath, projectPath, proj });
}

function splitManifest(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)([\s\S]*)$/);
  if (!m) throw new Error('frontmatter not found');
  return { fm: m[1], body: m[3] };
}

function dailyTargetText(vaultPath) {
  return fs.readFileSync(path.join(vaultPath, "Winter's Fire", 'Studio', 'daily-goal.json'), 'utf8');
}

test('API: GET /api/project carries dailyGoal { target, count, date }', async (t) => {
  await withProject(t, async ({ proj, projectPath }) => {
    assert.ok(proj.dailyGoal, 'dailyGoal present in the project model');
    assert.equal(typeof proj.dailyGoal.count, 'number');
    assert.equal(proj.dailyGoal.date, localToday());
    assert.ok(proj.dailyGoal.target === null || typeof proj.dailyGoal.target === 'number');
  });
});

test('API: set daily target → 200 changed:true; only the dailyTarget line changes', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const manifestAbs = path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md");
    const before = fs.readFileSync(manifestAbs, 'utf8');
    const res = await fetch(`${base}/api/project/daily-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 500, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.changed, true);
    assert.equal(data.dailyTarget, 500);

    const after = fs.readFileSync(manifestAbs, 'utf8');
    assert.ok(after.includes('dailyTarget: 500'));
    const beforeLines = splitManifest(before).fm.split('\n');
    const afterLines = splitManifest(after).fm.split('\n');
    const withoutTarget = (lines) => lines.filter((l) => !l.trim().startsWith('dailyTarget:'));
    assert.deepEqual(withoutTarget(afterLines), withoutTarget(beforeLines));
    assert.equal(splitManifest(after).body, splitManifest(before).body);
  });
});

test('API: unchanged daily target → 200 changed:false, file untouched', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const setRes = await fetch(`${base}/api/project/daily-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 250, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    assert.equal(setRes.status, 200);
    const fresh = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    const manifestAbs = path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md");
    const before = fs.readFileSync(manifestAbs, 'utf8');
    const res = await fetch(`${base}/api/project/daily-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 250, expectedMtimeMs: fresh.manifestMtimeMs }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.changed, false);
    assert.equal(fs.readFileSync(manifestAbs, 'utf8'), before);
  });
});

test('API: invalid daily target → 400 and no file change', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const manifestAbs = path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md");
    const before = fs.readFileSync(manifestAbs, 'utf8');
    for (const bad of [0, 1_000_001, 1.5, '500']) {
      const res = await fetch(`${base}/api/project/daily-target`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
        body: JSON.stringify({ target: bad, expectedMtimeMs: proj.manifestMtimeMs }),
      });
      assert.equal(res.status, 400, `bad value ${JSON.stringify(bad)} rejected`);
    }
    assert.equal(fs.readFileSync(manifestAbs, 'utf8'), before);
  });
});

test('API: daily target → 409 stale-mtime (pre-write refusal)', async (t) => {
  await withProject(t, async ({ base, proj, projectPath }) => {
    const res = await fetch(`${base}/api/project/daily-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 500, expectedMtimeMs: proj.manifestMtimeMs + 1 }),
    });
    assert.equal(res.status, 409);
    const data = await res.json();
    assert.equal(data.reason, 'stale-mtime');
  });
});

// ── Save integration: sidecar records the delta ────────────────────────

test('API: successful scene save with a positive delta increments today\'s count', async (t) => {
  await withProject(t, async ({ base, proj, projectPath }) => {
    const scene = proj.scenes.find((s) => !s.missing && typeof s.body !== 'undefined') ?? null;
    // Fall back to any non-missing scene; we read its body from the API.
    const anyScene = scene ?? proj.scenes.find((s) => !s.missing);
    assert.ok(anyScene, 'fixture has a non-missing scene');

    const noteRes = await fetch(`${base}/api/note?path=${encodeURIComponent(anyScene.path)}`, { headers: { 'x-project-path': projectPath } });
    assert.equal(noteRes.status, 200);
    const note = await noteRes.json();
    const before = note.body;
    const added = 'A brand new sentence of several fresh words to count.';
    const newBody = before + '\n' + added;
    const staleTarget = null; // the target is irrelevant to the count

    const saveRes = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: anyScene.path, body: newBody, mtime: note.mtimeMs }),
    });
    assert.equal(saveRes.status, 200);
    const saveData = await saveRes.json();
    assert.equal(saveData.ok, true);
    assert.equal(saveData.changed, true);

    const after = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    const expectedDelta = countWords(newBody) - countWords(before);
    assert.ok(expectedDelta > 0, 'fixture appended words');
    assert.equal(after.dailyGoal.count, expectedDelta, 'today\'s tracked count equals the appended delta');
    assert.equal(after.dailyGoal.date, localToday());
  });
});

test('API: no-op save increments nothing', async (t) => {
  await withProject(t, async ({ base, proj, projectPath }) => {
    const scene = proj.scenes.find((s) => !s.missing);
    const noteRes = await fetch(`${base}/api/note?path=${encodeURIComponent(scene.path)}`, { headers: { 'x-project-path': projectPath } });
    const note = await noteRes.json();
    const saveRes = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: scene.path, body: note.body, mtime: note.mtimeMs }),
    });
    assert.equal(saveRes.status, 200);
    const after = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    assert.equal(after.dailyGoal.count, 0, 'no-op save adds zero words');
  });
});
