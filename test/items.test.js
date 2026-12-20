import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import net from 'node:net';
import {
  sanitizeTitle,
  editScenesListAppend,
  editScenesListRemove,
  editScenesListOrder,
  createItem,
  deleteItem,
  manifestMtimeMs,
  plotRelPath,
  ensureSceneListed,
} from '../server/project.js';

import { makeProjectFixture } from './helpers/fixture.js';

const MANIFEST_NAME = "Winter's Fire Manuscript.md";

function tempFixture() {
  return makeProjectFixture({ prefix: 'studio-items-' }).root;
}

function manifestAbs(dir) {
  return path.join(dir, "Winter's Fire Manuscript.md");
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

function baseManifest() {
  return '---\nlongform:\n  scenes:\n    - Imbolc\n    - Portent\n  sceneFolder: Beats\n---\n\n# body\n';
}

// ---------- sanitizeTitle (pure) ----------

test('sanitizeTitle: required; collapses whitespace; trims', () => {
  assert.equal(sanitizeTitle(undefined).ok, false);
  assert.equal(sanityTitle('').ok, false, 'empty');
  const s = sanityTitle('  My   Scene Title\n');
  assert.ok(s.ok);
  assert.equal(s.title, 'My Scene Title');
});

test('sanitizeTitle: over-long rejected; forbidden chars rejected; trailing dot; control chars', () => {
  assert.ok(sanitizeTitle('a'.repeat(80)).ok, '80 chars allowed');
  assert.equal(sanityTitle('a'.repeat(81)).ok, false, '81 chars rejected');
  for (const ch of ['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
    assert.equal(sanitizeTitle(`bad${ch}title`).ok, false, `must reject ${ch}`);
  }
  assert.equal(sanitizeTitle('bad\x01title').ok, false, 'control chars rejected');
  assert.equal(sanityTitle('endsWithDot.').ok, false, 'trailing dot rejected');
});

function sanityTitle(x) {
  return sanitizeTitle(x ?? '');
}

// ---------- editScenesListAppend / Remove (pure) ----------

test('editScenesListAppend: appends, preserves bytes', () => {
  const before = baseManifest();
  const after = editScenesListAppend(before, 'The Hunt');
  assert.ok(after.includes('- The Hunt'));
  // every line written before the insertion is byte-identical
  const insertIdx = after.split('\n').findIndex((l) => l.includes('- The Hunt') && l.trim().startsWith('- '));
  assert.ok(insertIdx > 0);
  const beforeLines = before.split('\n');
  const kept = after.split('\n').filter((_, i) => i < insertIdx);
  assert.deepEqual(kept, beforeLines.slice(0, kept.length));
});

test('editScenesListAppend: throws when no scenes block', () => {
  assert.throws(() => editScenesListAppend('# just a doc\n', 'X'), /no scenes list/);
});

test('editScenesListRemove: removes case-insensitively, throws when absent or block missing', () => {
  const before = baseManifest();
  const after = editScenesListRemove(before, 'imbolc'); // case-insensitive match
  assert.ok(!after.includes('- Imbolc'));
  assert.ok(after.includes('- Portent'));

  assert.throws(() => editScenesListRemove(before, 'Never existed'), /not in the manifest/);
  assert.throws(() => editScenesRemoveMissingBlock(), /no scenes list/);
});

function editScenesRemoveMissingBlock() {
  return editScenesListRemove('# just a doc\n', 'x');
}

test('editScenesListRemove + append round-trip keeps the remaining items', () => {
  const before = baseManifest();
  const after = editScenesListAppend(editScenesListRemove(before, 'Portent'), 'Portent');
  assert.ok(after.includes('- Imbolc'));
  assert.equal(after.match(/- Portent/g)?.length, 1);
});

test('editScenesListAppend: inline empty marker converts to block form', () => {
  const before = '---\nlongform:\n  format: scenes\n  title: "P"\n  sceneFolder: Beats\n  scenes: []\n  ignoredFiles: []\n---\n\n# body\n';
  const after = editScenesListAppend(before, 'First Scene');
  assert.ok(after.includes('  scenes:\n    - First Scene\n'));
  assert.ok(!after.includes('scenes: []'));
  assert.ok(after.includes('  ignoredFiles: []'), 'every other byte preserved');
});

test('editScenesListAppend: non-empty inline list is refused honestly', () => {
  assert.throws(() => editScenesListAppend('---\nlongform:\n  scenes: [Beat One]\n---\n', 'X'), /no scenes list/);
});

test('remove/order on an inline empty marker throw honestly (nothing to act on)', () => {
  const inline = '---\nlongform:\n  scenes: []\n---\n\n# body\n';
  assert.throws(() => editScenesListRemove(inline, 'X'), /not in the manifest/);
  assert.throws(() => editScenesListOrder(inline, ['X']), /no scene entries/);
});

// ---------- createItem (integration) ----------

test('createItem: scene creates manifest entry + file', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const result = createItem(dir, { kind: 'scene', title: 'QA New Scene' });
    assert.equal(result.ok, true);
    assert.ok(fs.existsSync(path.join(dir, result.path)));
    const manifestText = fs.readFileSync(manifestAbs(dir), 'utf8');
    assert.ok(manifestText.includes('- QA New Scene'));

    const dup = createItem(dir, { kind: 'scene', title: 'QA New Scene' });
    assert.equal(dup.ok, false);
    assert.ok(dup.reason === 'conflict');

    const bad = createItem(dir, { kind: 'scene', title: 'Bad/Title' });
    assert.equal(bad.ok, false);
    assert.ok(bad.reason === 'invalid-title');

    const badKind = createItem(dir, { kind: 'thing', title: 'X' });
    assert.equal(badKind.ok, false);
    assert.ok(badKind.reason === 'bad-kind');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createItem: scene appends onto a manifest with inline empty scenes list', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    fs.writeFileSync(manifestAbs(dir), '---\nlongform:\n  format: scenes\n  title: "Winter\'s Fire"\n  sceneFolder: Beats\n  scenes: []\n  ignoredFiles: []\n---\n\n# body\n');
    const result = createItem(dir, { kind: 'scene', title: 'QA Inline Scene' });
    assert.equal(result.ok, true);
    const text = fs.readFileSync(manifestAbs(dir), 'utf8');
    assert.ok(text.includes('  scenes:\n    - QA Inline Scene'));
    assert.ok(fs.existsSync(path.join(dir, result.path)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createItem: scene file-create-failed leaves manifest honest (missing)', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    // block the file by making the would-be file a directory
    fs.mkdirSync(path.join(dir, 'Beats', 'QA Fake Scene.md'));
    const result = createItem(dir, { kind: 'scene', title: 'QA Fake Scene' });
    assert.equal(result.ok, false);
    assert.ok(result.reason === 'file-create-failed');
    const manifestText = fs.readFileSync(manifestAbs(dir), 'utf8');
    assert.ok(manifestText.includes('- QA Fake Scene'), 'manifest keeps the entry honestly');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('createItem: plot and character conflicts; character creates root file', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const plotDup = createItem(dir, { kind: 'plot', title: 'ignored' });
    assert.equal(plotDup.ok, false);
    assert.ok(plotDup.reason === 'conflict');

    const ch = createItem(dir, { kind: 'character', title: 'QA New Char' });
    assert.equal(ch.ok, true);
    assert.ok(fs.existsSync(path.join(dir, ch.path)));

    const dup = createItem(dir, { kind: 'character', title: 'QA New Char' });
    assert.equal(dup.ok, false);
    assert.ok(dup.reason === 'conflict');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- deleteItem (integration) ----------

test('deleteItem: scene — stale mtime refuses BEFORE deletion; fresh mtime removes file and entry', async () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const added = createItem(dir, { kind: 'scene', title: 'QA Remove Me' });
    assert.equal(added.ok, true);
    const filePath = path.join(dir, added.path);

    const manifestMtime = manifestMtimeMs(dir);
    // change the manifest mtime so the guard trips
    fs.appendFileSync(manifestAbs(dir), '\n');
    await new Promise((r) => setTimeout(r, 5));

    const stale = deleteItem(dir, added.path, { expectedMtimeMs: manifestMtime });
    assert.equal(stale.ok, false);
    assert.ok(stale.reason === 'stale-mtime');
    assert.ok(fs.existsSync(filePath), 'file must NOT be deleted on refusal');

    const good = deleteItem(dir, added.path, { expectedMtimeMs: manifestMtimeMs(dir) });
    assert.equal(good.ok, true);
    assert.ok(good.removedFile);
    assert.ok(!fs.existsSync(filePath), 'file must be deleted');
    const manifestText = fs.readFileSync(manifestAbs(dir), 'utf8');
    assert.ok(!manifestText.includes('- QA Remove Me'), 'manifest entry must be removed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteItem: scene without expectedMtimeMs refuses before any deletion', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const scenePath = 'Beats/Birth of a Flame.md';
    const abs = path.join(dir, scenePath);
    assert.ok(fs.existsSync(abs));
    const result = deleteItem(dir, scenePath, {});
    assert.equal(result.ok, false);
    assert.ok(result.reason === 'expected-mtime-required');
    assert.ok(fs.existsSync(abs), 'file must NOT be deleted');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- deleteItem V2: scoped to the manifest list ----------

test('deleteItem: manifest path is refused (Beats layout), manifest hash unchanged', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const before = hashTree(dir);
    const result = deleteItem(dir, "Winter's Fire Manuscript.md", { expectedMtimeMs: manifestMtimeMs(dir) });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'unknown-item');
    assert.equal(hashTree(dir), before, 'manifest must be untouched');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteItem: manifest path is refused in a sceneFolder: . project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-root-scenes-'));
  try {
    fs.writeFileSync(path.join(dir, 'X Manuscript.md'), '---\nlongform:\n  format: scenes\n  title: "X"\n  sceneFolder: .\n  scenes:\n    - One\n---\n');
    fs.writeFileSync(path.join(dir, 'One.md'), '---\ncssclasses: [indent]\n---\n\nbody\n');
    const manifestBefore = fs.readFileSync(path.join(dir, 'X Manuscript.md'), 'utf8');
    const result = deleteItem(dir, 'X Manuscript.md', { expectedMtimeMs: manifestMtimeMs(dir) });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'unknown-item');
    assert.equal(fs.readFileSync(path.join(dir, 'X Manuscript.md'), 'utf8'), manifestBefore);
    // a listed root scene still deletes
    const good = deleteItem(dir, 'One.md', { expectedMtimeMs: manifestMtimeMs(dir) });
    assert.equal(good.ok, true);
    assert.ok(!fs.existsSync(path.join(dir, 'One.md')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteItem: unlisted and nested files in the scene folder are refused, files kept', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    fs.writeFileSync(path.join(dir, 'Beats', 'notlisted.md'), 'orphan\n');
    fs.mkdirSync(path.join(dir, 'Beats', 'sub'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'Beats', 'sub', 'x.md'), 'nested\n');
    for (const rel of ['Beats/notlisted.md', 'Beats/sub/x.md']) {
      const result = deleteItem(dir, rel, { expectedMtimeMs: manifestMtimeMs(dir) });
      assert.equal(result.ok, false, rel);
      assert.equal(result.reason, 'unknown-item', rel);
      assert.ok(fs.existsSync(path.join(dir, rel)), `${rel} must still exist`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteItem: unknown scene folder is rejected', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const result = deleteItem(dir, 'WrongFolder/Stuff.md', { expectedMtimeMs: 1 });
    assert.equal(result.ok, false);
    assert.ok(result.reason === 'unknown-item');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deleteItem: plot and character delete only the file', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const addChar = createItem(dir, { kind: 'character', title: 'QA Remove Char' });
    assert.equal(addChar.ok, true);
    const chDelete = deleteItem(dir, addChar.path);
    assert.ok(chDelete.ok && chDelete.removedFile);
    assert.ok(!fs.existsSync(path.join(dir, addChar.path)));

    const plotDelete = deleteItem(dir, plotRelPath("Winter's Fire"));
    assert.ok(plotDelete.ok && plotDelete.removedFile);
    assert.ok(!fs.existsSync(path.join(dir, plotRelPath("Winter's Fire"))));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('delete → re-add the same name succeeds (the reported round-trip)', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    // scene: create → delete → re-create must succeed.
    const scene = createItem(dir, { kind: 'scene', title: 'QA Round Trip' });
    assert.ok(scene.ok);
    const del = deleteItem(dir, scene.path, { expectedMtimeMs: manifestMtimeMs(dir) });
    assert.ok(del.ok);
    const sceneReAdd = createItem(dir, { kind: 'scene', title: 'QA Round Trip' });
    assert.ok(sceneReAdd.ok, 'scene re-add after delete must succeed');

    // character: create → delete → re-create must succeed.
    const char = createItem(dir, { kind: 'character', title: 'QA Round Trip Char' });
    assert.ok(char.ok);
    assert.ok(deleteItem(dir, char.path).ok);
    const charReAdd = createItem(dir, { kind: 'character', title: 'QA Round Trip Char' });
    assert.ok(charReAdd.ok, 'character re-add after delete must succeed');

    // plot: delete → re-create must succeed.
    assert.ok(deleteItem(dir, plotRelPath("Winter's Fire")).ok, 'plot delete');
    const plotReAdd = createItem(dir, { kind: 'plot' });
    assert.ok(plotReAdd.ok, 'plot re-add after delete must succeed');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- API round-trip ----------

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

test('API: POST /api/item — create, conflict, invalid-title, bad-kind', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const goodRes = await fetch(`${base}/api/item`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ kind: 'scene', title: 'QA API Scene' }),
    });
    assert.equal(goodRes.status, 200);
    const good = await goodRes.json();
    assert.ok(good.ok);
    assert.ok(fs.existsSync(path.join(vaultPath, "Winter's Fire", good.path)));

    const dup = await fetch(`${base}/api/item`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ kind: 'scene', title: 'QA API Scene' }),
    });
    assert.equal(dup.status, 409);
    assert.ok((await dup.json()).reason === 'conflict');

    const bad = await fetch(`${base}/api/item`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ kind: 'scene', title: 'Bad/Title' }),
    });
    assert.equal(bad.status, 400);

    const badKind = await fetch(`${base}/api/item`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ title: 'X' }),
    });
    assert.equal(badKind.status, 400);
  });
});

test('API: DELETE /api/item — ok, stale-mtime (409), unknown-item (400)', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const proj = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    const expectedMtimeMs = proj.manifestMtimeMs;
    assert.ok(typeof expectedMtimeMs === 'number');

    const scenePath = 'Beats/Birth of a Flame.md';
    const ok = await fetch(`${base}/api/item?path=${encodeURIComponent(scenePath)}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ expectedMtimeMs }),
    });
    assert.equal(ok.status, 200);
    assert.ok(!fs.existsSync(path.join(vaultPath, "Winter's Fire", scenePath)));

    // stale mtime on a still-listed scene → 409, file and manifest stay consistent
    const stale = await fetch(`${base}/api/item?path=${encodeURIComponent('Beats/Imbolc.md')}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ expectedMtimeMs: expectedMtimeMs + 999 }),
    });
    assert.equal(stale.status, 409);
    assert.ok(fs.existsSync(path.join(vaultPath, "Winter's Fire", 'Beats', 'Imbolc.md')));

    // the manifest itself → 400, manifest untouched
    const manifestBefore = fs.readFileSync(path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md"), 'utf8');
    const manifestDelete = await fetch(`${base}/api/item?path=${encodeURIComponent("Winter's Fire Manuscript.md")}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ expectedMtimeMs: 1 }),
    });
    assert.equal(manifestDelete.status, 400);
    assert.equal(fs.readFileSync(path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md"), 'utf8'), manifestBefore);

    // unknown scene folder → 400
    const unknown = await fetch(`${base}/api/item?path=${encodeURIComponent('WrongFolder/Stuff.md')}`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ expectedMtimeMs: 1 }),
    });
    assert.equal(unknown.status, 400);
  });
});

test('ensureSceneListed: stitches a missing scene back into the manifest (block form)', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  // Simulate the Longform-style clobber: rewrite the manifest as inline empty.
  const fmPath = manifestAbs(dir);
  fs.writeFileSync(fmPath, `---\nlongform:\n  format: scenes\n  title: Winter's Fire\n  sceneFolder: Beats\n  scenes: []\n  ignoredFiles: []\n---\n`);
  const huntPath = 'Beats/The Hunt.md';
  const result = ensureSceneListed(dir, { title: 'The Hunt', path: huntPath });
  assert.equal(result.ok, true);
  assert.equal(result.restored, true);
  const text = fs.readFileSync(fmPath, 'utf8');
  assert.match(text, /scenes:\n(?=\s*- The Hunt\n)/);
  assert.match(text, /scenes:\n(?!\s*\[)/); // no inline empty form
  // Idempotent: already listed → restored=false, no change.
  const again = ensureSceneListed(dir, { title: 'The Hunt', path: huntPath });
  assert.deepEqual(again, { ok: true, restored: false });
});

test('ensureSceneListed: refuses empty title honestly', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  const result = ensureSceneListed(dir, { title: '   ', path: 'Beats/The Hunt.md' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'invalid-title');
});
// ── R-H7: deleteItem path-hygiene corpus (ticket H7) ───────────────────
function hashTree(dir) {
  const hash = crypto.createHash('sha256');
  const walk = (cur) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = path.join(cur, entry.name);
      if (entry.isDirectory()) walk(abs);
      else hash.update(`${path.relative(dir, abs)}:${fs.readFileSync(abs).toString('hex')}\n`);
    }
  };
  walk(dir);
  return hash.digest('hex');
}

test('R-H7: traversal corpus — refused before any write (whole-tree hash unchanged)', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const before = hashTree(dir);
    const mtime = manifestMtimeMs(dir);
    const manifest = fs.readFileSync(manifestAbs(dir), 'utf8');
    const manifestName = "Winter's Fire Manuscript.md";
    const corpus = [
      '../x.md',
      `Characters/../${manifestName}`,
      'Plot/../Beats/Birth of a Flame.md',
      '/absolute/path.md',
      'Beats/../Beats/Birth of a Flame.md',
      'Plot/Not the Manifest.md',
      'Characters/Nested/Deep.md',
      'Characters/not-a-note.txt',
      '%2e%2e/x.md',
      'Plot/../Beats/%2e%2e/Birth of a Flame.md',
    ];
    for (const rel of corpus) {
      const res = deleteItem(dir, rel, { expectedMtimeMs: mtime });
      assert.ok(!res.ok, `must refuse ${JSON.stringify(rel)}: ${JSON.stringify(res)}`);
    }
    const after = hashTree(dir);
    assert.equal(after, before, 'no input may write anything');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ── R-H9: ensureSceneListed contract (ticket H9) ───────────────────────
test('R-H9: rejects an unsanitizable title with 400-class refusal', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  try {
    const res = ensureSceneListed(dir, { title: 'bad\x01title', path: 'Beats/bad.md' });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'invalid-title');
    // A title whose newlines collapse to a space is accepted by the shared title
    // contract — the refusal that matters here comes from the path check below.
    const fm = fs.readFileSync(manifestAbs(dir), 'utf8');
    assert.ok(!fm.includes('bad\x01title'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('R-H9: refuses a path that is not this title\'s scene in the scene folder', () => {
  const dir = path.join(tempFixture(), "Winter's Fire");
  const before = hashTree(dir);
  try {
    // Title sanitizes fine, path resolves to a different scene file.
    let res = ensureSceneListed(dir, { title: 'The Hunt', path: 'Beats/Portent.md' });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'unknown-item');
    // A character note opened via the editor is not stitched in either.
    res = ensureSceneListed(dir, { title: 'The Hunt', path: 'Characters/Alice.md' });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'unknown-item');
    // A correctly-resolved scene path whose file is missing refuses as not-found.
    const huntAbs = path.join(dir, 'Beats/The Hunt.md');
    const huntBackup = `${huntAbs}.bak`;
    fs.renameSync(huntAbs, huntBackup);
    try {
      res = ensureSceneListed(dir, { title: 'The Hunt', path: 'Beats/The Hunt.md' });
      assert.equal(res.ok, false);
      assert.equal(res.reason, 'not-found');
    } finally {
      fs.renameSync(huntBackup, huntAbs);
    }
    assert.equal(hashTree(dir), before, 'no writes may occur');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
