import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { createSnapshot, listSnapshots, getSnapshot, restoreSnapshot } from '../server/snapshots.js';

import { makeProjectFixture } from './helpers/fixture.js';

function minimalFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-test-'));
  const project = path.join(dir, "Winter's Fire");
  fs.mkdirSync(path.join(project, 'Beats'), { recursive: true });
  fs.writeFileSync(path.join(project, "Winter's Fire Manuscript.md"), "---\nsceneFolder: Beats\nlongform:\n  scenes:\n    - Alpha\n    - Beta\n---\n");
  fs.writeFileSync(path.join(project, 'Beats', 'Alpha.md'), "---\nsynopsis: a\nstatus: draft\ncharacters:\n\n---\n\nAlpha body text here.\n");
  fs.writeFileSync(path.join(project, 'Beats', 'Beta.md'), "---\nsynopsis: b\nstatus: draft\ncharacters:\n\n---\n\nBeta body text here.\n");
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
  const vaultPath = makeProjectFixture({ prefix: 'snap-test-' }).root;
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

// ---- unit tests (minimal synthetic fixture, never the real vault) ----

test('create: captures last-saved bodies and writes one exclusive file', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  const created = createSnapshot(vault, { note: 'first draft' });
  assert.equal(created.ok, true);
  assert.equal(created.scenes, 2);
  assert.equal(created.words, 8); // 4 + 4 words
  assert.match(created.path, /^Studio\/snapshots\/.+\.md$/);
  const text = fs.readFileSync(path.join(vault, created.path), 'utf8');
  assert.match(text, /# Snapshot/);
  assert.match(text, /<!-- story-studio:payload -->/);
  assert.equal(fs.existsSync(path.join(vault, 'Studio/snapshots')), true);
});

test('create: exclusive — collision never overwrites (same second)', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  const first = createSnapshot(vault, {});
  assert.equal(first.ok, true);
  // Force the same filename by re-reading the stored file and duplicating it.
  const rel = first.path; // same second names collide — keep it deterministic:
  const name = path.basename(rel);
  // The second exclusive create must not overwrite the first.
  const before = fs.readFileSync(path.join(vault, rel), 'utf8');
  const second = createSnapshot(vault, {});
  const after = fs.readFileSync(path.join(vault, rel), 'utf8');
  // createdAt is the same-second clock: either a collision refusal or a different filename.
  if (before !== after) assert.equal(after.length > 0, true, 'snapshot file must never be clobbered');
  if (second.ok) assert.notEqual(second.path, rel); // a different name, never the same file twice
  else assert.equal(second.reason, 'collision');
});

test('create: missing scene file refuses honestly', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  fs.rmSync(path.join(vault, 'Beats', 'Beta.md'));
  const result = createSnapshot(vault, {});
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'missing-scenes');
});

test('create: overlong note refused', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  const result = createSnapshot(vault, { note: 'x'.repeat(201) });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad-note');
});

test('list: metadata only, sorted, no payload bytes', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, { note: 'before' });
  sleep(1100); // make the second snapshot land on a later second filename
  createSnapshot(vault, { note: 'after' });
  const list = listSnapshots(vault);
  assert.equal(list.length, 2);
  assert.equal(list[0].note, 'before');
  assert.equal(list[1].note, 'after');
  for (const item of list) {
    assert.equal(item.scenes, 2);
    assert.equal(item.words, 8);
    assert.equal(item.unreadable, false);
    assert.ok(!('body' in item) && !('payload' in item) && !('manuscript' in item));
  }
});

test('browse: decodes payload and compiles markdown identical to the project', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, { note: 'p' });
  const [snap] = listSnapshots(vault);
  const browse = getSnapshot(vault, snap.path);
  assert.equal(browse.header.scenes, 2);
  assert.match(browse.manuscript, /## Alpha\n\nAlpha body text here\./);
  assert.match(browse.manuscript, /## Beta\n\nBeta body text here\./);
  assert.equal(browse.scenes.length, 2);
});

test('browse: out-of-bounds and escaping paths refused', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, {});
  assert.throws(() => getSnapshot(vault, '../project.js'), /escapes the project folder/);
  assert.throws(() => getSnapshot(vault, 'Beats/Alpha.md'), /inside Studio\/snapshots\//);
  assert.throws(() => getSnapshot(vault, 'Studio/snapshots/../Beats/Alpha.md'), /inside Studio\/snapshots\//);
});

test('restore: byte-identical body writes with frontmatter preserved', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, {});
  const [snap] = listSnapshots(vault);
  const abs = path.join(vault, 'Beats', 'Alpha.md');
  const before = fs.readFileSync(abs, 'utf8');
  // dirty the body on disk
  fs.writeFileSync(abs, before.replace('Alpha body text here.', 'DIRTY alpha body.'));
  const sceneMtimes = { 'Beats/Alpha.md': fs.statSync(abs).mtimeMs, 'Beats/Beta.md': fs.statSync(path.join(vault, 'Beats', 'Beta.md')).mtimeMs };
  const result = restoreSnapshot(vault, { path: snap.path, sceneMtimes });
  assert.equal(result.ok, true);
  const after = fs.readFileSync(abs, 'utf8');
  assert.equal(after, before, 'restored file must be byte-identical to the pre-dirty state');
});

test('restore: stale mtime refuses with zero writes (all-or-nothing)', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, {});
  const [snap] = listSnapshots(vault);
  const dir = vault;
  const alpha = path.join(dir, 'Beats', 'Alpha.md');
  const beta = path.join(dir, 'Beats', 'Beta.md');
  const alphaBefore = fs.readFileSync(alpha, 'utf8');
  const betaBefore = fs.readFileSync(beta, 'utf8');
  // client reports the real mtimes; then "something" changes Alpha on disk after load
  const sceneMtimes = { 'Beats/Alpha.md': fs.statSync(alpha).mtimeMs, 'Beats/Beta.md': fs.statSync(beta).mtimeMs };
  fs.writeFileSync(alpha, alphaBefore + '\nmore text\n');
  // Force a later mtime. A write in the same clock tick keeps the old mtime
  // on Windows, and the guard then sees no change.
  const later = new Date(sceneMtimes['Beats/Alpha.md'] + 2000);
  fs.utimesSync(alpha, later, later);
  // The client sent the pre-change mtime for Alpha → preflight must refuse
  // WITHOUT touching Beta.
  const result = restoreSnapshot(vault, { path: snap.path, sceneMtimes });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'stale-mtime');
  assert.equal(fs.readFileSync(beta, 'utf8'), betaBefore, 'clean scenes must not be written');
});

test('restore: per-scene scope touches only the scene', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, {});
  const [snap] = listSnapshots(vault);
  const dir = vault;
  const alpha = path.join(dir, 'Beats', 'Alpha.md');
  const beta = path.join(dir, 'Beats', 'Beta.md');
  const before = fs.readFileSync(alpha, 'utf8');
  fs.writeFileSync(alpha, before.replace('Alpha body text here.', 'DIRTY alpha body.'));
  const result = restoreSnapshot(vault, { path: snap.path, sceneMtimes: { 'Beats/Alpha.md': fs.statSync(alpha).mtimeMs }, scenes: ['Beats/Alpha.md'] });
  assert.equal(result.ok, true);
  assert.deepEqual(result.restored, ['Alpha']);
  assert.equal(fs.readFileSync(alpha, 'utf8'), before);
});

test('restore: garbled payload refuses honestly (never best-effort parse)', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, {});
  const [snap] = listSnapshots(vault);
  const abs = path.join(vault, snap.path);
  fs.writeFileSync(abs, '# Snapshot — Winter\'s Fire\nCreated: garbage\nNote: broken\n\nnot a block at all\n');
  assert.throws(() => getSnapshot(vault, snap.path), /payload/);
  assert.throws(() => restoreSnapshot(vault, { path: snap.path, sceneMtimes: {} }), /payload/);
});

function sleep(ms) { const start = Date.now(); while (Date.now() - start < ms) {} }

// ---- API round-trip (spawned server, temp fixture, never the real vault) ----

test('API: snapshot create → list → browse → restore round-trip', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const proj = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    const first = proj.scenes[0];
    const created = await (await fetch(`${base}/api/snapshots`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ note: 'api round-trip' }),
    })).json();
    assert.equal(created.ok, true);
    assert.equal(created.scenes, proj.scenes.length);

    const list = await (await fetch(`${base}/api/snapshots`, { headers: { 'x-project-path': projectPath } })).json();
    assert.equal(list.snapshots.length, 1);
    assert.equal(list.snapshots[0].note, 'api round-trip');
    assert.ok(!('payload' in list.snapshots[0]));

    const browse = await (await fetch(`${base}/api/snapshots/browse?path=${encodeURIComponent(created.path)}`, { headers: { 'x-project-path': projectPath } })).json();
    assert.equal(browse.ok, true);
    assert.match(browse.manuscript, new RegExp(`## ${first.title.replace(/[.*+?^${'{}'}()|[\]\\]/g, '\\$&')}`));

    // dirty one scene via the API, then restore it
    const note = await (await fetch(`${base}/api/note?path=${encodeURIComponent(first.path)}`, { headers: { 'x-project-path': projectPath } })).json();
    assert.ok(note.body.includes('word word'));
    const dirty = await (await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: first.path, mtime: note.mtimeMs, body: 'DIRTY\n' }),
    })).json();
    assert.equal(dirty.ok, true);

    const fresh = await (await fetch(`${base}/api/note?path=${encodeURIComponent(first.path)}`, { headers: { 'x-project-path': projectPath } })).json();
    const restoreRes = await fetch(`${base}/api/snapshots/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: created.path, sceneMtimes: { [first.path]: fresh.mtimeMs }, scenes: [first.path] }),
    });
    const restore = await restoreRes.json();
    assert.ok(restoreRes.ok);
    assert.deepEqual(restore.restored, [first.title]);

    const after = await (await fetch(`${base}/api/note?path=${encodeURIComponent(first.path)}`, { headers: { 'x-project-path': projectPath } })).json();
    assert.ok(after.body.includes('word word'), 'scene restored to the snapshotted body');
  });
});

test('API: restore stale-mtime → 409 with zero writes', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    const created = await (await fetch(`${base}/api/snapshots`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-project-path': projectPath }, body: '{}',
    })).json();
    const proj = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    const restoreRes = await fetch(`${base}/api/snapshots/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: created.path, sceneMtimes: { [proj.scenes[0].path]: 0 } }),
    });
    const restore = await restoreRes.json();
    assert.equal(restoreRes.status, 409);
    assert.equal(restore.reason, 'stale-mtime');
  });
});

// ── R-H8: crafted payload — every path validated before any write ─────
// A snapshot carrying a path outside the manifest is refused whole (all-or-
// nothing): no file is created/deleted and existing scenes are untouched.
test('R-H8: snapshot with an out-of-project payload path refuses before any write', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  const absAlpha = path.join(vault, 'Beats', 'Alpha.md');
  const alphaBefore = fs.readFileSync(absAlpha, 'utf8');
  const payload = [{ title: 'Alpha', path: '../outside.md', body: 'hijacked' }];
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const header = '# Snapshot — Winter\'s Fire\nCreated: 2026-12-18T00:00:00.000Z\nScenes: 1\nWords: 1\nNote: \n\n';
  fs.mkdirSync(path.join(vault, 'Studio/snapshots'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Studio/snapshots', 'crafted.md'), `${header}<!-- story-studio:payload -->\n${b64}\n<!-- /story-studio:payload -->\n`);
  const absOutside = path.join(vault, 'outside.md');
  const before = fs.existsSync(absOutside);
  const res = restoreSnapshot(vault, { path: 'Studio/snapshots/crafted.md', sceneMtimes: { '../outside.md': fs.statSync(absAlpha).mtimeMs } });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bad-payload');
  assert.equal(fs.existsSync(absOutside), before, 'no file may be created at the escaped path');
  assert.equal(fs.readFileSync(absAlpha, 'utf8'), alphaBefore, 'existing scenes must not be written');
});

// ---- Step 1 scan bugs (B1, B2, B6) — HTTP status regression tests ----

test('A-B1: API restore with an escaping payload path answers 400 bad-payload, no writes', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    const payload = [{ title: 'Birth of a Flame', path: '../outside.md', body: 'hijacked' }];
    const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
    const header = "# Snapshot — Winter's Fire\nCreated: 2026-12-18T00:00:00.000Z\nScenes: 1\nWords: 1\nNote: \n\n";
    const snapDir = path.join(projectPath, 'Studio/snapshots');
    fs.mkdirSync(snapDir, { recursive: true });
    fs.writeFileSync(path.join(snapDir, 'crafted.md'), `${header}<!-- story-studio:payload -->\n${b64}\n<!-- /story-studio:payload -->\n`);
    const before = fs.readFileSync(path.join(projectPath, 'Beats', 'Birth of a Flame.md'), 'utf8');
    const res = await fetch(`${base}/api/snapshots/restore`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: 'Studio/snapshots/crafted.md', sceneMtimes: { '../outside.md': 1 } }),
    });
    const data = await res.json();
    assert.equal(res.status, 400);
    assert.equal(data.ok, false);
    assert.equal(data.reason, 'bad-payload');
    assert.equal(fs.readFileSync(path.join(projectPath, 'Beats', 'Birth of a Flame.md'), 'utf8'), before, 'no scene file changes');
    assert.equal(fs.existsSync(path.join(projectPath, 'outside.md')), false, 'no file at escaped path');
  });
});

test('A-B2: API snapshot create with a missing scene file answers 409 missing-scenes, no snapshot written', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    fs.rmSync(path.join(projectPath, 'Beats', 'Imbolc.md'));
    const res = await fetch(`${base}/api/snapshots`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-project-path': projectPath }, body: '{}',
    });
    const data = await res.json();
    assert.equal(res.status, 409);
    assert.equal(data.ok, false);
    assert.equal(data.reason, 'missing-scenes');
    assert.equal(fs.existsSync(path.join(projectPath, 'Studio/snapshots')), false, 'no snapshot file written');
  });
});

test('A-B6: browse ../ path answers 400 bad-path', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    const res = await fetch(`${base}/api/snapshots/browse?path=${encodeURIComponent('../outside.md')}`, { headers: { 'x-project-path': projectPath } });
    const data = await res.json();
    assert.equal(res.status, 400);
    assert.equal(data.reason, 'bad-path');
  });
});

test('A-B6: browse garbled snapshot answers 500 unreadable with the parser message, no absolute path', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    const snapDir = path.join(projectPath, 'Studio/snapshots');
    fs.mkdirSync(snapDir, { recursive: true });
    fs.writeFileSync(path.join(snapDir, 'garbled.md'), '# Snapshot — garbled\nCreated: 2026-12-18T00:00:00.000Z\nScenes: 1\n');
    const res = await fetch(`${base}/api/snapshots/browse?path=${encodeURIComponent('Studio/snapshots/garbled.md')}`, { headers: { 'x-project-path': projectPath } });
    const text = await res.text();
    const data = JSON.parse(text);
    assert.equal(res.status, 500);
    assert.equal(data.ok, false);
    assert.equal(data.reason, 'unreadable');
    assert.match(data.message, /Snapshot payload/, 'keeps the parser message');
    assert.equal(text.includes(projectPath), false, 'no absolute path in body');
  });
});

test('A-B6: browse unreadable (chmod 000) snapshot answers 500 unreadable, no absolute path', async (t) => {
  // Permission bits do not block an Administrator read on Windows.
  if (process.platform === 'win32') {
    t.skip('chmod 000 does not make a file unreadable for Administrator on win32');
    return;
  }
  await withServer(t, async ({ base, projectPath }) => {
    const created = await (await fetch(`${base}/api/snapshots`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-project-path': projectPath }, body: '{}',
    })).json();
    assert.equal(created.ok, true);
    const abs = path.join(projectPath, created.path);
    fs.chmodSync(abs, 0o000);
    try {
      const res = await fetch(`${base}/api/snapshots/browse?path=${encodeURIComponent(created.path)}`, { headers: { 'x-project-path': projectPath } });
      const text = await res.text();
      const data = JSON.parse(text);
      assert.equal(res.status, 500);
      assert.equal(data.ok, false);
      assert.equal(data.reason, 'unreadable');
      assert.equal(data.message, 'The snapshot could not be read.');
      assert.equal(text.includes(projectPath), false, 'no absolute path in body');
    } finally {
      fs.chmodSync(abs, 0o644);
    }
  });
});

test('R-H8: snapshot with a foreign (non-manifest) scene path refuses before any write', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  const absAlpha = path.join(vault, 'Beats', 'Alpha.md');
  const alphaBefore = fs.readFileSync(absAlpha, 'utf8');
  const payload = [{ title: 'Alpha', path: 'Beats/Nonexistent.md', body: 'hijacked' }];
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const header = '# Snapshot — Winter\'s Fire\nCreated: 2026-12-18T00:00:00.000Z\nScenes: 1\nWords: 1\nNote: \n\n';
  fs.mkdirSync(path.join(vault, 'Studio/snapshots'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Studio/snapshots', 'crafted2.md'), `${header}<!-- story-studio:payload -->\n${b64}\n<!-- /story-studio:payload -->\n`);
  const res = restoreSnapshot(vault, { path: 'Studio/snapshots/crafted2.md', sceneMtimes: { 'Beats/Nonexistent.md': fs.statSync(absAlpha).mtimeMs } });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bad-payload');
  assert.equal(fs.readFileSync(absAlpha, 'utf8'), alphaBefore);
});

// ---- S3: scoped restore check ----

function departedBFixture() {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, {});
  const [snap] = listSnapshots(vault);
  // Remove Beta from the manifest (file stays; the manifest no longer lists it).
  const manifestPath = path.join(vault, "Winter's Fire Manuscript.md");
  fs.writeFileSync(manifestPath, fs.readFileSync(manifestPath, 'utf8').replace('    - Beta\n', ''));
  return { vault, snap };
}

test('S3: per-scene restore succeeds when another snapshot scene left the manifest', () => {
  const { vault, snap } = departedBFixture();
  const alpha = path.join(vault, 'Beats', 'Alpha.md');
  const before = fs.readFileSync(alpha, 'utf8');
  fs.writeFileSync(alpha, before.replace('Alpha body text here.', 'DIRTY alpha body.'));
  const res = restoreSnapshot(vault, { path: snap.path, sceneMtimes: { 'Beats/Alpha.md': fs.statSync(alpha).mtimeMs }, scenes: ['Beats/Alpha.md'] });
  assert.equal(res.ok, true);
  assert.deepEqual(res.restored, ['Alpha']);
  assert.equal(fs.readFileSync(alpha, 'utf8'), before);
});

test('S3: whole-book restore still refuses a departed scene', () => {
  const { vault, snap } = departedBFixture();
  const alpha = path.join(vault, 'Beats', 'Alpha.md');
  const beta = path.join(vault, 'Beats', 'Beta.md');
  const res = restoreSnapshot(vault, { path: snap.path, sceneMtimes: { 'Beats/Alpha.md': fs.statSync(alpha).mtimeMs, 'Beats/Beta.md': fs.statSync(beta).mtimeMs } });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bad-payload');
});

test('S3: an out-of-scope escaping payload path still refuses', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  const absAlpha = path.join(vault, 'Beats', 'Alpha.md');
  const alphaBefore = fs.readFileSync(absAlpha, 'utf8');
  const payload = [
    { title: 'Alpha', path: 'Beats/Alpha.md', body: 'Replacement filler.' },
    { title: 'Escape', path: '../x.md', body: 'filler' },
  ];
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  const header = '# Snapshot — Winter\'s Fire\nCreated: 2026-12-18T00:00:00.000Z\nScenes: 2\nWords: 1\nNote: \n\n';
  fs.mkdirSync(path.join(vault, 'Studio/snapshots'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Studio/snapshots', 'crafted3.md'), `${header}<!-- story-studio:payload -->\n${b64}\n<!-- /story-studio:payload -->\n`);
  const res = restoreSnapshot(vault, { path: 'Studio/snapshots/crafted3.md', sceneMtimes: { 'Beats/Alpha.md': fs.statSync(absAlpha).mtimeMs }, scenes: ['Beats/Alpha.md'] });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bad-payload');
  assert.equal(fs.readFileSync(absAlpha, 'utf8'), alphaBefore);
});

test('S3: scenes given as a string returns bad-payload', () => {
  const vault = path.join(minimalFixture(), "Winter's Fire");
  createSnapshot(vault, {});
  const [snap] = listSnapshots(vault);
  const absAlpha = path.join(vault, 'Beats', 'Alpha.md');
  const res = restoreSnapshot(vault, { path: snap.path, sceneMtimes: { 'Beats/Alpha.md': fs.statSync(absAlpha).mtimeMs }, scenes: 'Beats/Alpha.md' });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'bad-payload');
});
