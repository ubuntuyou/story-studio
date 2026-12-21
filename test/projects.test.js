import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import net from 'node:net';
import {
  sanitizeTitle,
  parseLongformTitle,
  listManifests,
  findManifest,
  resolveProject,
  createProject,
  browseDir,
  manifestSeed,
  isWithinRoot,
} from '../server/projects.js';

function tempParent() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'studio-projects-'));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

async function withServer(t, fn, extraEnv = {}) {
  const loc = tempParent();
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, VAULT: loc, PORT: String(port), ...(extraEnv.rootIsLoc ? { PROJECT_ROOT: loc } : {}) },
    stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fs.rmSync(loc, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/config`);
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise(r => setTimeout(r, 100));
  }
  await fn({ base, loc });
}

// ---- sanitizeTitle (unit) ----

test('sanitizeTitle: same contract as item titles', () => {
  assert.ok(sanitizeTitle('My Project').ok);
  assert.equal(sanitizeTitle('').ok, false);
  assert.equal(sanitizeTitle(undefined).ok, false);
  assert.equal(sanitizeTitle('a'.repeat(81)).ok, false);
  assert.equal(sanitizeTitle('bad/name').ok, false);
  assert.equal(sanitizeTitle('trailingDot.').ok, false);
});

// ---- parseLongformTitle (unit) ----

test('parseLongformTitle: quoted and unquoted values', () => {
  assert.equal(parseLongformTitle('---\nlongform:\n  title: "My Novel"\n  scenes:\n---'), 'My Novel');
  assert.equal(parseLongformTitle('---\nlongform:\n  title: Plain Title\n---'), 'Plain Title');
  assert.equal(parseLongformTitle('---\nlongform:\n  scenes:\n    - A\n---'), null);
  assert.equal(parseLongformTitle('no frontmatter at all'), null);
});

// ---- listManifests / findManifest (unit) ----

test('listManifests: finds the single root manifest; ignores non-md, subfolder files', () => {
  const dir = tempParent();
  fs.writeFileSync(path.join(dir, 'Book Manuscript.md'), '---\nlongform:\n  scenes:\n    - A\n---\n');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a manifest');
  fs.writeFileSync(path.join(dir, 'plain.md'), 'no frontmatter here');
  fs.mkdirSync(path.join(dir, 'Plot'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Plot', 'Book.md'), '---\nlongform:\n  scenes:\n    - A\n---\n');
  const found = listManifests(dir);
  assert.equal(found.length, 1);
  assert.equal(found[0].name, 'Book Manuscript.md');
});

test('findManifest: throws honestly on 0 and multiple manifests', () => {
  const dir = tempParent();
  assert.throws(() => findManifest(dir), /no root \*\.md/i);
  fs.writeFileSync(path.join(dir, 'A.md'), '---\nlongform:\n  scenes:\n---\n');
  fs.writeFileSync(path.join(dir, 'B.md'), '---\nlongform:\n  scenes:\n---\n');
  assert.throws(() => findManifest(dir), /expected exactly one/i);
});

// ---- resolveProject (unit) ----

test('resolveProject: happy path carries dir, manifest, title', () => {
  const parent = tempParent();
  const project = path.join(parent, 'My Project');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'My Project Manuscript.md'), '---\nlongform:\n  title: "My Project"\n  scenes:\n---\n');
  const r = resolveProject(project);
  assert.equal(r.ok, true);
  assert.equal(r.title, 'My Project');
  assert.equal(r.manifestName, 'My Project Manuscript.md');
});

test('resolveProject: honest failures for bad path, relative path, no manifest', () => {
  assert.equal(resolveProject('').ok, false);
  assert.equal(resolveProject('relative/path').ok, false);
  assert.equal(resolveProject('/nonexistent/definitely-not').ok, false);
  const parent = tempParent();
  const plain = path.join(parent, 'plain');
  fs.mkdirSync(plain);
  assert.equal(resolveProject(plain).ok, false);
});

// ---- createProject (unit) ----

test('createProject: full scaffold — exclusive create, parseable manifest', () => {
  const parent = tempParent();
  const r = createProject({ title: 'My Project', location: parent });
  assert.equal(r.ok, true);
  const dir = path.join(parent, 'My Project');
  assert.equal(r.dir, fs.realpathSync(dir));
  assert.ok(fs.existsSync(path.join(dir, 'My Project Manuscript.md')));
  assert.ok(fs.existsSync(path.join(dir, 'Plot', 'My Project.md')));
  assert.ok(fs.statSync(path.join(dir, 'Characters')).isDirectory());
  assert.ok(fs.statSync(path.join(dir, 'Beats')).isDirectory());
  const fm = fs.readFileSync(path.join(dir, 'My Project Manuscript.md'), 'utf8');
  assert.match(fm, /scenes:\n---/);
  assert.equal(parseLongformTitle(fm), 'My Project');
});

test('createProject: refuses collision without overwriting', () => {
  const parent = tempParent();
  const r1 = createProject({ title: 'My Project', location: parent });
  assert.equal(r1.ok, true);
  const manifestAbs = path.join(parent, 'My Project', 'My Project Manuscript.md');
  fs.writeFileSync(manifestAbs, 'custom content\n');
  const r2 = createProject({ title: 'My Project', location: parent });
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'collision');
  assert.equal(fs.readFileSync(manifestAbs, 'utf8'), 'custom content\n');
});

test('createProject: invalid title and invalid location refused', () => {
  const parent = tempParent();
  assert.equal(createProject({ title: 'bad/title', location: parent }).reason, 'invalid-title');
  assert.equal(createProject({ title: 'Ok', location: 'relative' }).reason, 'invalid-location');
  assert.equal(createProject({ title: 'Ok', location: path.join(parent, 'nope') }).reason, 'invalid-location');
});

test('createProject: default location used when none given', () => {
  const parent = tempParent();
  const r = createProject({ title: 'Default Place', defaultLocation: parent });
  assert.equal(r.ok, true);
  assert.equal(r.dir, path.join(fs.realpathSync(parent), 'Default Place'));
});

// ---- createProject with a preset (unit) ----

test('createProject: preset writes wordTarget only — default path unchanged', () => {
  const parentA = tempParent();
  const parentB = tempParent();
  const plain = createProject({ title: 'Same Project', location: parentA });
  const withPreset = createProject({ title: 'Same Project', location: parentB, preset: { name: 'Novel', wordTarget: 80000 } });
  assert.equal(plain.ok, true);
  assert.equal(withPreset.ok, true);
  const plainManifest = fs.readFileSync(path.join(parentA, 'Same Project', 'Same Project Manuscript.md'), 'utf8');
  const presetManifest = fs.readFileSync(path.join(parentB, 'Same Project', 'Same Project Manuscript.md'), 'utf8');
  assert.ok(!plainManifest.includes('wordTarget'), 'default scaffold has no wordTarget line');
  assert.ok(presetManifest.includes('  wordTarget: 80000\n'), 'preset writes the wordTarget line');
  // byte-identical apart from the wordTarget line itself
  const plainLines = plainManifest.split('\n');
  const presetLines = presetManifest.split('\n');
  assert.equal(presetLines.length, plainLines.length + 1);
  const presetWithoutTarget = presetLines.filter((l) => l !== '  wordTarget: 80000');
  assert.deepEqual(presetWithoutTarget, plainLines);
  assert.equal(parseLongformTitle(presetManifest), 'Same Project');
});

test('createProject: invalid preset refused before the folder is created', () => {
  const parent = tempParent();
  assert.equal(createProject({ title: 'Bad Preset', location: parent, preset: { name: '', wordTarget: 80000 } }).reason, 'invalid-preset');
  assert.equal(createProject({ title: 'Bad Preset', location: parent, preset: { name: 'Novel', wordTarget: 0 } }).reason, 'invalid-preset');
  assert.equal(createProject({ title: 'Bad Preset', location: parent, preset: { name: 'Novel', wordTarget: '80000' } }).reason, 'invalid-preset');
  assert.equal(createProject({ title: 'Bad Preset', location: parent, preset: { name: 'Novel', wordTarget: 1_000_001 } }).reason, 'invalid-preset');
  assert.equal(createProject({ title: 'Bad Preset', location: parent, preset: { name: 'Novel' } }).reason, 'invalid-preset');
  assert.equal(createProject({ title: 'Bad Preset', location: parent, preset: 'Novel' }).reason, 'invalid-preset');
  assert.ok(!fs.existsSync(path.join(parent, 'Bad Preset')), 'refused create leaves no folder');
});

// ---- browseDir (unit) ----

test('browseDir: lists immediate child dirs only, sorted, hidden skipped', () => {
  const parent = tempParent();
  fs.mkdirSync(path.join(parent, 'Beta'));
  fs.mkdirSync(path.join(parent, 'Alpha'));
  fs.mkdirSync(path.join(parent, '.hidden'));
  fs.writeFileSync(path.join(parent, 'a-file.txt'), 'x');
  const r = browseDir(parent);
  assert.equal(r.ok, true);
  assert.deepEqual(r.entries.map(e => e.name), ['Alpha', 'Beta']);
  assert.equal(r.parent, path.dirname(fs.realpathSync(parent)));
});

test('browseDir: honest refusals', () => {
  assert.equal(browseDir(null).ok, false);
  assert.equal(browseDir('relative/path').ok, false);
  const parent = tempParent();
  assert.equal(browseDir(path.join(parent, 'missing')).ok, false);
  fs.writeFileSync(path.join(parent, 'file.txt'), 'x');
  assert.equal(browseDir(path.join(parent, 'file.txt')).ok, false);
});

// ---- API round-trip (spawned server) ----

test('API: config carries the default location', async (t) => {
  await withServer(t, async ({ base, loc }) => {
    const res = await fetch(`${base}/api/config`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.defaultLocation, loc);
  });
});

test('API: create + open round trip; collision refused', async (t) => {
  await withServer(t, async ({ base, loc }) => {
    const createRes = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'New Novel', location: loc }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.ok, true);
    assert.ok(created.title === 'New Novel');
    const openRes = await fetch(`${base}/api/projects/open?path=${encodeURIComponent(created.dir)}`);
    assert.equal(openRes.status, 200);
    const opened = await openRes.json();
    assert.equal(opened.ok, true);
    assert.equal(opened.title, 'New Novel');

    const collision = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'New Novel', location: loc }),
    });
    assert.equal(collision.status, 409);
  });
});

test('API: create with a preset writes wordTarget; invalid preset refused', async (t) => {
  await withServer(t, async ({ base, loc }) => {
    const createRes = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Preset Novel', location: loc, preset: { name: 'Novel', wordTarget: 80000 } }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.ok, true);
    const manifest = fs.readFileSync(path.join(created.dir, 'Preset Novel Manuscript.md'), 'utf8');
    assert.match(manifest, /^  wordTarget: 80000$/m);
    const openRes = await fetch(`${base}/api/projects/open?path=${encodeURIComponent(created.dir)}`);
    assert.equal(openRes.status, 200);

    const bad = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Bad Preset Novel', location: loc, preset: { name: 'Novel', wordTarget: 0 } }),
    });
    assert.equal(bad.status, 400);
    const badBody = await bad.json();
    assert.equal(badBody.reason, 'invalid-preset');
  });
});

test('API: open refuses unknown/invalid project folders honestly', async (t) => {
  await withServer(t, async ({ base, loc }) => {
    const missing = await fetch(`${base}/api/projects/open?path=${encodeURIComponent(path.join(loc, 'nope'))}`);
    assert.equal(missing.status, 400);
    // plain folder without manifest
    fs.mkdirSync(path.join(loc, 'plain'));
    const noManifest = await fetch(`${base}/api/projects/open?path=${encodeURIComponent(path.join(loc, 'plain'))}`);
    assert.equal(noManifest.status, 400);
    const body = await noManifest.json();
    assert.match(body.error, /not a project/i);
  });
});

test('API: browse lists child directories only', async (t) => {
  await withServer(t, async ({ base, loc }) => {
    fs.mkdirSync(path.join(loc, 'Alpha'));
    fs.mkdirSync(path.join(loc, 'Beta'));
    fs.writeFileSync(path.join(loc, 'a-file.txt'), 'x');
    const res = await fetch(`${base}/api/projects/browse?path=${encodeURIComponent(loc)}`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.current, fs.realpathSync(loc));
    assert.deepEqual(json.entries.map(e => e.name), ['Alpha', 'Beta']);
  });
});

// ---- project root confinement (QA server) ----

test('isWithinRoot: null root allows all; inside/equal allowed; sibling and prefix-trick refused', () => {
  const root = tempParent();
  try {
    const real = fs.realpathSync(root);
    fs.mkdirSync(path.join(real, 'inner'));
    assert.equal(isWithinRoot('/anything', null), true);
    assert.equal(isWithinRoot(real, root), true);
    assert.equal(isWithinRoot(path.join(real, 'inner'), root), true);
    assert.equal(isWithinRoot(path.dirname(real), root), false);
    assert.equal(isWithinRoot(real + '-evil', root), false);
    assert.equal(isWithinRoot(real, path.join(real, 'missing')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('resolveProject/createProject refuse folders outside the root (symlink escape included)', () => {
  const root = tempParent();
  const outside = tempParent();
  try {
    const inside = createProject({ title: 'In', location: root, root });
    assert.equal(inside.ok, true);
    assert.equal(resolveProject(inside.dir, { root }).ok, true);
    const out = createProject({ title: 'Out', location: outside });
    assert.equal(out.ok, true);
    const refused = resolveProject(out.dir, { root });
    assert.equal(refused.ok, false);
    assert.match(refused.error, /outside the allowed root/);
    fs.symlinkSync(out.dir, path.join(root, 'link'));
    assert.equal(resolveProject(path.join(root, 'link'), { root }).ok, false);
    const made = createProject({ title: 'Nope', location: outside, root });
    assert.equal(made.ok, false);
    assert.equal(made.reason, 'invalid-location');
    assert.equal(fs.existsSync(path.join(outside, 'Nope')), false);
    assert.equal(resolveProject(out.dir).ok, true, 'no root keeps the old behavior');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('API with PROJECT_ROOT: open, project routes, and create refuse outside folders', async (t) => {
  const outside = tempParent();
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const out = createProject({ title: 'Real', location: outside });
  assert.equal(out.ok, true);
  await withServer(t, async ({ base, loc }) => {
    const created = await fetch(`${base}/api/projects`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Fixture' }),
    });
    assert.equal(created.status, 201);
    const open = await fetch(`${base}/api/projects/open?path=${encodeURIComponent(out.dir)}`);
    assert.equal(open.status, 400);
    const proj = await fetch(`${base}/api/project`, { headers: { 'X-Project-Path': out.dir } });
    assert.equal(proj.status, 400);
    const bad = await fetch(`${base}/api/projects`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Escape', location: outside }),
    });
    assert.equal(bad.status, 400);
    assert.equal(fs.existsSync(path.join(outside, 'Escape')), false);
    const ok = await fetch(`${base}/api/projects/open?path=${encodeURIComponent(path.join(loc, 'Fixture'))}`);
    assert.equal(ok.status, 200);
  }, { rootIsLoc: true });
});
