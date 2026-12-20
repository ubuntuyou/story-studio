import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { createSnapshot, comparePayloads, compareSnapshot } from '../server/snapshots.js';
import { countWords, splitFrontmatter } from '../server/vault.js';

function minimalFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-diff-'));
  const project = path.join(dir, 'Proj');
  fs.mkdirSync(path.join(project, 'Beats'), { recursive: true });
  fs.writeFileSync(path.join(project, 'Proj Manuscript.md'), "---\nsceneFolder: Beats\nlongform:\n  scenes:\n    - Alpha\n    - Beta\n---\n");
  fs.writeFileSync(path.join(project, 'Beats', 'Alpha.md'), "---\nsynopsis: a\nstatus: draft\ncharacters:\n\n---\n\nAlpha body text here.\n");
  fs.writeFileSync(path.join(project, 'Beats', 'Beta.md'), "---\nsynopsis: b\nstatus: draft\ncharacters:\n\n---\n\nBeta body text here.\n");
  return { dir, project };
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

async function withServer(t, fn) {
  const { dir, project } = minimalFixture();
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, VAULT: dir, PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/config`, { headers: { 'x-project-path': project } });
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise(r => setTimeout(r, 100));
  }
  await fn({ base, dir, project });
}

// ---- unit: comparePayloads (pure, no disk) ----

test('comparePayloads: grew/shrunk/unchanged, delta honest per row', () => {
  const payload = [
    { title: 'A', path: 'Beats/A.md', body: 'one two three' },
    { title: 'B', path: 'Beats/B.md', body: 'four five' },
    { title: 'C', path: 'Beats/C.md', body: 'six seven eight nine' },
  ];
  const baseline = [
    { title: 'A', path: 'Beats/A.md', words: 6 },  // grew
    { title: 'B', path: 'Beats/B.md', words: 2 },   // unchanged
    { title: 'C', path: 'Beats/C.md', words: 2 },   // shrunk
  ];
  const result = comparePayloads(payload, baseline);
  assert.equal(result.scenes[0].status, 'grew');
  assert.equal(result.scenes[0].delta, 3);
  assert.equal(result.scenes[1].status, 'unchanged');
  assert.equal(result.scenes[1].delta, 0);
  assert.equal(result.scenes[2].status, 'shrunk');
  assert.equal(result.scenes[2].delta, -2);
  assert.equal(result.total.snapshotWords, 9);
  assert.equal(result.total.currentWords, 10);
  assert.equal(result.total.delta, 1);
});

test('comparePayloads: missing file (current mode) and added scene (vs current)', () => {
  const payload = [
    { title: 'A', path: 'Beats/A.md', body: 'one two three four' },
    { title: 'B', path: 'Beats/B.md', body: 'five six seven eight nine ten' },
  ];
  const baseline = [
    { title: 'C', path: 'Beats/C.md', words: 9 }, // new scene since the snapshot
  ];
  const result = comparePayloads(payload, baseline, { mode: 'current' });
  assert.equal(result.scenes[0].status, 'missing');
  assert.equal(result.scenes[0].delta, null);
  assert.equal(result.scenes[1].status, 'missing');
  assert.equal(result.missing, 2);
  assert.equal(result.scenes[2].status, 'added');
  assert.equal(result.scenes[2].snapshotWords, 0);
  assert.equal(result.scenes[2].currentWords, 9);
  assert.equal(result.total.snapshotWords, 10);
  assert.equal(result.total.currentWords, 9);
});

test('comparePayloads: vs previous — snapshot-only scene is "added", not "missing"', () => {
  const payload = [
    { title: 'A', path: 'Beats/A.md', body: 'one two three four five six seven eight' },
    { title: 'B', path: 'Beats/B.md', body: 'nine ten' },
  ];
  const baseline = [
    { title: 'A', path: 'Beats/A.md', words: 4 },
  ];
  const result = comparePayloads(payload, baseline, { mode: 'previous' });
  assert.equal(result.scenes[0].status, 'grew'); // 8 vs 4
  assert.equal(result.scenes[1].status, 'added'); // new in this snapshot, absent from previous
  assert.equal(result.missing, 0);
});

// ---- unit: compareSnapshot against a real fixture ----

test('compareSnapshot: honest stats from a real snapshot file', () => {
  const { dir, project } = minimalFixture();
  try {
    const created = createSnapshot(project, { note: 'v1' });
    assert.equal(created.ok, true);

    // Rewrite Alpha with 5 extra words; build baseline from the current files.
    fs.writeFileSync(path.join(project, 'Beats', 'Alpha.md'), "---\nsynopsis: a\nstatus: draft\ncharacters:\n\n---\n\nAlpha body text here. Extra words here one two three.\n");
    const alphaNow = readFileWords(path.join(project, 'Beats', 'Alpha.md'));
    const betaNow = readFileWords(path.join(project, 'Beats', 'Beta.md'));
    const baseline = [
      { title: 'Alpha', path: 'Beats/Alpha.md', words: alphaNow },
      { title: 'Beta', path: 'Beats/Beta.md', words: betaNow },
    ];

    const result = compareSnapshot(project, created.path, { currentCounts: baseline });
    assert.equal(result.ok, true);
    const alpha = result.scenes.find((s) => s.title === 'Alpha');
    const beta = result.scenes.find((s) => s.title === 'Beta');
    assert.equal(alpha.status, 'grew');
    assert.equal(alpha.delta, 6);
    assert.equal(beta.status, 'unchanged');
    assert.equal(result.total.snapshotWords, alphaNow - 6 + betaNow);
    assert.equal(result.total.currentWords, alphaNow + betaNow);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- API round-trip ----

test('API /api/snapshots/diff: delta vs current after a file change; then honest missing', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const headers = { 'x-project-path': project, 'content-type': 'application/json' };
    const createRes = await fetch(`${base}/api/snapshots`, { method: 'POST', headers, body: JSON.stringify({ note: 'v1' }) });
    assert.equal(createRes.status, 200);
    const createData = await createRes.json();
    assert.equal(createData.ok, true);

    // Modify Alpha.md on disk (+6 words: "Extra words here one two three").
    fs.writeFileSync(path.join(project, 'Beats', 'Alpha.md'), "---\nsynopsis: a\nstatus: draft\ncharacters:\n\n---\n\nAlpha body text here. Extra words here one two three.\n");

    const diffRes = await fetch(`${base}/api/snapshots/diff?rel=${encodeURIComponent(createData.path)}`, { headers: { 'x-project-path': project } });
    assert.equal(diffRes.status, 200);
    const diff = await diffRes.json();
    assert.equal(diff.ok, true);
    assert.equal(diff.baseline.label, 'current');
    const alpha = diff.scenes.find((s) => s.title === 'Alpha');
    assert.equal(alpha.status, 'grew');
    assert.equal(alpha.delta, 6);
    const beta = diff.scenes.find((s) => s.title === 'Beta');
    assert.equal(beta.status, 'unchanged');
    assert.equal(beta.delta, 0);

    // Delete Beta.md — the snapshot had content; say so honestly.
    fs.rmSync(path.join(project, 'Beats', 'Beta.md'));
    const diff2 = await fetch(`${base}/api/snapshots/diff?rel=${encodeURIComponent(createData.path)}`, { headers: { 'x-project-path': project } });
    const diff2Data = await diff2.json();
    const beta2 = diff2Data.scenes.find((s) => s.title === 'Beta');
    assert.equal(beta2.status, 'missing');
    assert.equal(beta2.delta, null);
    assert.equal(diff2Data.missing, 1);
  });
});

test('API /api/snapshots/diff: vs previous — honest 400 on single-snapshot project', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const headers = { 'x-project-path': project, 'content-type': 'application/json' };
    const createRes = await fetch(`${base}/api/snapshots`, { method: 'POST', headers, body: JSON.stringify({}) });
    const createData = await createRes.json();
    const res = await fetch(`${base}/api/snapshots/diff?rel=${encodeURIComponent(createData.path)}&vs=previous`, { headers: { 'x-project-path': project } });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.ok(/No earlier snapshot/.test(data.message));
  });
});

test('API /api/snapshots/diff: vs previous on a two-snapshot project', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const headers = { 'x-project-path': project, 'content-type': 'application/json' };
    const res1 = await fetch(`${base}/api/snapshots`, { method: 'POST', headers, body: JSON.stringify({}) });
    const snap1 = await res1.json();
    // Second snapshot after a change — wait a beat so the stamp differs.
    await new Promise(r => setTimeout(r, 1100));
    fs.writeFileSync(path.join(project, 'Beats', 'Alpha.md'), "---\nsynopsis: a\nstatus: draft\ncharacters:\n\n---\n\nAlpha body text here. Extra words here one two three.\n");
    const res2 = await fetch(`${base}/api/snapshots`, { method: 'POST', headers, body: JSON.stringify({}) });
    assert.equal(res2.status, 200);
    const snap2 = await res2.json();
    assert.notEqual(snap1.path, snap2.path);

    const res = await fetch(`${base}/api/snapshots/diff?rel=${encodeURIComponent(snap2.path)}&vs=previous`, { headers: { 'x-project-path': project } });
    assert.equal(res.status, 200);
    const diff = await res.json();
    assert.equal(diff.baseline.label, 'previous');
    const alpha = diff.scenes.find((s) => s.title === 'Alpha');
    assert.equal(alpha.status, 'grew');
    assert.equal(alpha.delta, 6);
    assert.ok(diff.total.delta === 6);
  });
});

test('API /api/snapshots/diff: missing header is a 400', async (t) => {
  await withServer(t, async ({ base }) => {
    const res = await fetch(`${base}/api/snapshots/diff?rel=Studio/snapshots/whatever.md`);
    assert.equal(res.status, 400);
  });
});

test('API /api/snapshots/diff: unknown snapshot path is a 400 (no vault writes)', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const res = await fetch(`${base}/api/snapshots/diff?rel=Studio/snapshots/nope.md`, { headers: { 'x-project-path': project } });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.ok(data.ok === false);
  });
});

function readFileWords(file) {
  const { body } = splitFrontmatter(fs.readFileSync(file, 'utf8'));
  return countWords(body);
}
