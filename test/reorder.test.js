import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { editScenesListOrder } from '../server/project.js';

// ── Pure unit tests: editScenesListOrder ──────────────────────────────

const FM = [
  'longform:',
  '  scenes:',
  '    - Imbolc',
  '    - Portent',
  '    - The Hunt',
  '  sceneFolder: Beats',
  '',
  'title: "Winter\'s Fire"',
].join('\n');

function isItemLine(l) { return /^\s+-\s+/.test(l); }
function itemLines(fm) { return String(fm).split('\n').filter(isItemLine); }
function otherLines(fm) {
  return String(fm).split('\n').filter((l) => !isItemLine(l));
}

test('order: move-first-to-last keeps every other byte identical', () => {
  const before = itemLines(FM);
  assert.deepEqual(before, ['    - Imbolc', '    - Portent', '    - The Hunt']);

  const out = editScenesListOrder(FM, ['Portent', 'The Hunt', 'Imbolc']);
  assert.deepEqual(itemLines(out), ['    - Portent', '    - The Hunt', '    - Imbolc']);

  // every non-item line (other keys, the scenes header, blank lines, title) unchanged
  assert.deepEqual(otherLines(out), otherLines(FM));
});

test('order: move-last-to-first', () => {
  const out = editScenesListOrder(FM, ['The Hunt', 'Imbolc', 'Portent']);
  assert.deepEqual(itemLines(out), ['    - The Hunt', '    - Imbolc', '    - Portent']);
});

test('order: move-middle-to-front', () => {
  const out = editScenesListOrder(FM, ['Portent', 'Imbolc', 'The Hunt']);
  assert.deepEqual(itemLines(out), ['    - Portent', '    - Imbolc', '    - The Hunt']);
});

test('order: no-op returns the identical text', () => {
  const out = editScenesListOrder(FM, ['Imbolc', 'Portent', 'The Hunt']);
  assert.equal(out, FM);
});

test('order: emitted lines keep the manifest’s original bytes (case, indent, spacing)', () => {
  const fm = 'longform:\n  scenes:\n    -  imbolc\n    -   Portent  \n    -\tThe Hunt\ntitle: "X"\n';
  const out = editScenesListOrder(fm, ['Portent', 'imbolc', 'The Hunt']);
  assert.deepEqual(itemLines(out), ['    -   Portent  ', '    -  imbolc', '    -\tThe Hunt']);
});

test('order: blank lines inside the region stay at their positions', () => {
  const fm = 'longform:\n  scenes:\n    - A\n\n    - B\n    - C\ntitle: "X"\n';
  const out = editScenesListOrder(fm, ['B', 'C', 'A']);
  assert.deepEqual(itemLines(out), ['    - B', '    - C', '    - A']);
  // the blank line stays between the first and second item position
  assert.equal(out.split('\n')[3], '');
});

test('order: duplicate manifest entries survive with the same duplicates in the order', () => {
  const fm = 'longform:\n  scenes:\n    - A\n    - B\n    - A\ntitle: "X"\n';
  const out = editScenesListOrder(fm, ['A', 'A', 'B']);
  assert.deepEqual(itemLines(out), ['    - A', '    - A', '    - B']);
});

test('order: order with a duplicate entry is rejected (not a permutation)', () => {
  assert.throws(() => editScenesListOrder(FM, ['Portent', 'Portent', 'Imbolc']), /permutation/);
});

test('order: order missing a manifest scene is rejected', () => {
  assert.throws(() => editScenesListOrder(FM, ['Imbolc', 'Portent']), /permutation/);
});

test('order: order with an unknown scene is rejected', () => {
  assert.throws(() => editScenesListOrder(FM, ['Imbolc', 'Portent', 'Ghost']), /permutation/);
});

test('order: malformed order is rejected', () => {
  assert.throws(() => editScenesListOrder(FM, null), /non-empty/);
  assert.throws(() => i6(FM, ['Imbolc', '']), /non-empty/); // empty title
  assert.throws(() => editScenesListOrder(FM, [37, 'Portent', 'The Hunt']), /non-empty/);
});

test('order: non-array is rejected', () => {
  assert.throws(() => editScenesListOrder(FM, 'Imbolc, Portent, The Hunt'), /non-empty/);
});

test('order: missing scenes block throws', () => {
  assert.throws(() => editScenesListOrder('title: "X"\n', ['A']), /no scenes list/);
});

function i6(fm, order) {
  return editScenesListOrder(fm, [...order]);
}

// ── API round-trip tests ────────────────────────────────────────────────

const REAL_VAULT = path.join(process.env.HOME, 'Obsidian', 'My Vault');
const REAL_PROJECT = path.join(REAL_VAULT, "Winter's Fire");

function tempFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-reorder-'));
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

async function withServer(t, fn) {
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
  await fn({ base, vaultPath, projectPath });
}

function manifestText(vaultPath) {
  return fs.readFileSync(path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md"), 'utf8');
}

function splitManifest(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)([\s\S]*)$/);
  if (!m) throw new Error('frontmatter not found');
  return { fm: m[1], body: m[3] };
}

function apiBody(text) {
  return splitManifest(text).body;
}

async function withProject(t, fn) {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const proj = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    await fn({ base, vaultPath, projectPath, proj });
  });
}

test('API: reorder round-trip — reverse the scene list', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const titles = proj.scenes.map(s => s.title);
    const order = [...titles].reverse();
    const before = manifestText(vaultPath);

    const res = await fetch(`${base}/api/scenes/order`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ order, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(data, { ok: true, changed: true });

    const after = manifestText(vaultPath);
    assert.notEqual(after, before);
    const beforeItems = itemLines(splitManifest(before).fm);
    const afterItems = itemLines(splitManifest(after).fm);
    assert.deepEqual(afterItems, [...beforeItems].reverse());
    // body preserved byte-for-byte
    assert.equal(apiBody(after), apiBody(before));
  });
});

test('API: no-op reorder returns changed:false and leaves the file byte-identical', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const res = await fetch(`${base}/api/scenes/order`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ order: proj.scenes.map(s => s.title), expectedMtimeMs: proj.manifestMtimeMs }),
    });
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(data, { ok: true, changed: false });
    assert.equal(manifestText(vaultPath), before);
  });
});

test('API: stale-mtime → 409, no file change', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const res = await fetch(`${base}/api/scenes/order`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({
        order: [...proj.scenes.map(s => s.title)].reverse(),
        expectedMtimeMs: proj.manifestMtimeMs - 1,
      }),
    });
    assert.equal(res.status, 409);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.equal(data.reason, 'stale-mtime');
    assert.equal(manifestText(vaultPath), before);
  });
});

test('API: unknown scene in the order → 400, no file change', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const order = [...proj.scenes.map(s => s.title)];
    order[0] = 'Ghost Scene';
    const res = await fetch(`${base}/api/scenes/order`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ order, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.reason, 'bad-order');
    assert.equal(manifestText(vaultPath), before);
  });
});

test('API: duplicate entry in the order → 400, no file change', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const order = [...proj.scenes.map(s => s.title)];
    order[0] = order[0]; // unchanged shape
    order.splice(1, 0, order[0]); // duplicate a title
    const res = await fetch(`${base}/api/scenes/order`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ order, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    assert.equal(res.status, 400);
    assert.equal(manifestText(vaultPath), before);
  });
});

test('API: missing expectedMtimeMs → 400', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const res = await fetch(`${base}/api/scenes/order`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ order: proj.scenes.map(s => s.title) }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.reason, 'expected-mtime-required');
  });
});

test('API: non-array order → 400', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const res = await fetch(`${base}/api/scenes/order`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ order: 'not-an-array', expectedMtimeMs: proj.manifestMtimeMs }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.reason, 'bad-order');
  });
});

test('API: order missing a scene → 400', async (t) => {
  await withProject(t, async ({ base, vaultPath, projectPath, proj }) => {
    const before = manifestText(vaultPath);
    const order = proj.scenes.map(s => s.title).slice(1);
    const res = await fetch(`${base}/api/scenes/order`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ order, expectedMtimeMs: proj.manifestMtimeMs }),
    });
    assert.equal(res.status, 400);
    assert.equal(manifestText(vaultPath), before);
  });
});
