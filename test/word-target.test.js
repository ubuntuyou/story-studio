import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { editWordTarget } from '../server/project.js';

// ── Pure unit tests: editWordTarget ───────────────────────────────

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

test('word-target: insert missing key — byte-identical except the inserted line', () => {
  const out = editWordTarget(FM, 50_000);
  assert.equal(out.changed, true);
  const lines = out.text.split('\n');
  // the inserted key lands right before the block end (after ignoredFiles)
  const idx = lines.indexOf('  wordTarget: 50000');
  assert.notEqual(idx, -1);
  assert.equal(lines[idx - 1], '  ignoredFiles: []');
  assert.equal(lines[idx + 1], ''); // trailing blank line preserved after the key
  // every other line survives verbatim
  const other = lines.filter((l) => !l.startsWith('  wordTarget:'));
  assert.deepEqual(other, FM.split('\n'));
});

test('word-target: insert preserves CRLF line endings byte-for-byte', () => {
  const fm = 'longform:\r\n  format: scenes\r\n  ignoredFiles: []\r\nend: true\r\n';
  const out = editWordTarget(fm, 42);
  assert.equal(out.changed, true);
  assert.ok(out.text.includes('  wordTarget: 42\r\n'), 'new line keeps CRLF');
  const beforeLines = fm.split('\n');
  const afterLines = out.text.split('\n');
  const without = (lines) => lines.filter((l) => !l.trim().startsWith('wordTarget:'));
  assert.deepEqual(without(afterLines), without(beforeLines));
});

test('word-target: replace in place — other bytes identical', () => {
  const fm = 'longform:\n  format: scenes\n  wordTarget: 40000\n  ignoredFiles: []\ntitle: "X"\n';
  const out = editWordTarget(fm, 55_000);
  assert.equal(out.changed, true);
  const lines = out.text.split('\n');
  assert.ok(lines.includes('  wordTarget: 55000'));
  assert.ok(!lines.some((l) => l.includes('40000')));
  const other = lines.filter((l) => !l.startsWith('  wordTarget:'));
  assert.deepEqual(other, ['longform:', '  format: scenes', '  ignoredFiles: []', 'title: "X"', '']);
});

test('word-target: unchanged target → changed:false, text identical', () => {
  const fm = 'longform:\n  wordTarget: 50000\n  ignoredFiles: []\n';
  const out = editWordTarget(fm, 50_000);
  assert.equal(out.changed, false);
  assert.equal(out.text, fm);
});

test('word-target: no key + null target → changed:false', () => {
  const out = editWordTarget(FM, null);
  assert.equal(out.changed, false);
  assert.equal(out.text, FM);
});

test('word-target: null clears an existing key — other lines preserved', () => {
  const fm = 'longform:\n  format: scenes\n  wordTarget: 50000\n  ignoredFiles: []\ntitle: "X"\n';
  const out = editWordTarget(fm, null);
  assert.equal(out.changed, true);
  const lines = out.text.split('\n');
  assert.ok(!lines.some((l) => l.includes('wordTarget')));
  const other = lines.filter((l) => l.trim() !== '');
  assert.deepEqual(other, ['longform:', '  format: scenes', '  ignoredFiles: []', 'title: "X"']);
});

test('word-target: a garbled existing value is replaced, not crashed on', () => {
  const fm = 'longform:\n  wordTarget: soon\n  ignoredFiles: []\n';
  const out = editWordTarget(fm, 7_000);
  assert.equal(out.changed, true);
  assert.ok(out.text.includes('  wordTarget: 7000\n'));
});

test('word-target: invalid values throw', () => {
  for (const bad of [0, -5, 1_000_001, 1.5, '50000', NaN, {}]) {
    assert.throws(() => editWordTarget(FM, bad), /positive integer/, `target ${bad}`);
  }
});

test('word-target: missing longform block throws', () => {
  assert.throws(() => editWordTarget('title: "X"\n', 50_000), /longform/);
});

test('word-target: duplicate wordTarget keys throw', () => {
  const fm = 'longform:\n  wordTarget: 1\n  wordTarget: 2\n';
  assert.throws(() => editWordTarget(fm, 50_000), /multiple wordTarget/);
});

// ── API round-trip tests ───────────────────────────────────────────────

const REAL_VAULT = path.join(process.env.HOME, 'Obsidian', 'My Vault');
const REAL_PROJECT = path.join(REAL_VAULT, "Winter's Fire");

function tempFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-word-target-'));
  fs.cpSync(REAL_PROJECT, path.join(dir, "Winter's Fire"), { recursive: true });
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

function manifestText(vaultPath) {
  return fs.readFileSync(path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md"), 'utf8');
}

function splitManifest(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)([\s\S]*)$/);
  if (!m) throw new Error('frontmatter not found');
  return { fm: m[1], body: m[3] };
}

test('API: GET /api/project carries totalWords and wordTarget (null when unset)', async (t) => {
  await withProject(t, async ({ proj, projectPath }) => {
    assert.equal(typeof proj.totalWords, 'number');
    assert.ok(proj.totalWords >= 0);
    const expected = proj.scenes.reduce((sum, s) => sum + (s.wordCount ?? 0), 0);
    assert.equal(proj.totalWords, expected);
    assert.equal(proj.wordTarget === null || typeof proj.wordTarget === 'number', true);
  });
});

test('API: set target → 200 changed:true; only the wordTarget line changes', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const res = await fetch(`${base}/api/project/word-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 50_000, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.changed, true);
    assert.equal(data.wordTarget, 50_000);

    const after = manifestText(vaultPath);
    assert.notEqual(after, before);
    assert.ok(after.includes('wordTarget: 50000'));
    // every other byte (body, all other frontmatter lines) identical
    const beforeLines = splitManifest(before).fm.split('\n');
    const afterLines = splitManifest(after).fm.split('\n');
    const withoutTarget = (lines) => lines.filter((l) => !l.trim().startsWith('wordTarget:'));
    assert.deepEqual(withoutTarget(afterLines), withoutTarget(beforeLines));
    assert.equal(splitManifest(after).body, splitManifest(before).body);
  });
});

test('API: unchanged target → 200 changed:false, file untouched', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    // first set it
    const setRes = await fetch(`${base}/api/project/word-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 42_000, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    assert.equal(setRes.status, 200);
    assert.equal((await setRes.json()).changed, true);
    const fresh = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    const before = manifestText(vaultPath);
    const res = await fetch(`${base}/api/project/word-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 42_000, expectedMtimeMs: fresh.manifestMtimeMs }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.changed, false);
    assert.equal(manifestText(vaultPath), before);
  });
});

test('API: invalid targets → 400 and no file change', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    for (const bad of [0, -1, 1_000_001, 12.5, 'nope']) {
      const res = await fetch(`${base}/api/project/word-target`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
        body: JSON.stringify({ target: bad, expectedMtimeMs: proj.manifestMtimeMs }),
      });
      assert.equal(res.status, 400, `target ${bad}`);
      const data = await res.json();
      assert.equal(data.ok, false);
      assert.equal(data.reason, 'bad-target');
    }
    assert.equal(manifestText(vaultPath), before);
  });
});

test('API: missing expectedMtimeMs → 400, no file change', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const res = await fetch(`${base}/api/project/word-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 10_000 }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.reason, 'expected-mtime-required');
    assert.equal(manifestText(vaultPath), before);
  });
});

test('API: stale-mtime → 409, no file change; target never lands', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const res = await fetch(`${base}/api/project/word-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 60_000, expectedMtimeMs: proj.manifestMtimeMs - 1 }),
    });
    assert.equal(res.status, 409);
    const data = await res.json();
    assert.equal(data.reason, 'stale-mtime');
    assert.equal(manifestText(vaultPath), before);
  });
});

test('API: clearing the target removes the key; other bytes identical', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    // set then clear
    const setRes = await fetch(`${base}/api/project/word-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 70_000, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    assert.equal((await setRes.json()).changed, true);

    const fresh = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    const setBefore = manifestText(vaultPath);
    const res = await fetch(`${base}/api/project/word-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: null, expectedMtimeMs: fresh.manifestMtimeMs }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.changed, true);
    assert.equal(data.wordTarget, null);

    const after = manifestText(vaultPath);
    assert.ok(!after.includes('wordTarget:'));
    // body and other frontmatter lines preserved
    const beforeLines = splitManifest(setBefore).fm.split('\n');
    const afterLines = splitManifest(after).fm.split('\n');
    assert.deepEqual(afterLines, beforeLines.filter((l) => !l.trim().startsWith('wordTarget:')));
    assert.equal(splitManifest(after).body, splitManifest(setBefore).body);
  });
});

test('API: clearing when no target is set → 200 changed:false, no write', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const res = await fetch(`${base}/api/project/word-target`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: null, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.changed, false);
    assert.equal(manifestText(vaultPath), before);
  });
});

