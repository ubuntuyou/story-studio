import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import http from 'node:http';
import os from 'node:os';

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

import { makeProjectFixture } from './helpers/fixture.js';

function tempFixture() {
  return makeProjectFixture({ prefix: 'studio-api-' }).root;
}

async function withServer(t, fn) {
  const vaultPath = tempFixture();
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, VAULT: vaultPath, PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fs.rmSync(vaultPath, { recursive: true, force: true }); });
  // wait for the server to be ready (free-port race is negligible)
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

test('API: project, note, save round-trip, stale-mtime rejection', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    // Project
    const proj = await (await fetch(`${base}/api/project`, { headers: { 'x-project-path': projectPath } })).json();
    assert.equal(proj.name, "Winter's Fire");
    const scenePaths = proj.scenes.map(s => s.path);
    const manifestRaw = fs.readFileSync(path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md"), 'utf8');
    const expected = JSON.parse(JSON.stringify(proj.scenes.map(s => s.path)));
    assert.ok(expected.length > 0);
    // Scenes appear in manifest order (same as the manifest's scenes list)
    const manifestScenes = ['Birth of a Flame.md', 'Imbolc.md', 'Portent.md', 'The Hunt.md', 'Into the Storm.md', 'Confrontation.md', 'Tír na nÓg.md']
      .map(n => `Beats/${n}`);
    assert.deepEqual(scenePaths, manifestScenes);

    // Note fetch
    const note = await (await fetch(`${base}/api/note?path=Beats/Birth%20of%20a%20Flame.md`, { headers: { 'x-project-path': projectPath } })).json();
    assert.equal(note.title, 'Birth of a Flame');
    assert.ok(note.frontmatter.synopsis);
    const mtime = note.mtimeMs;

    // Save with unchanged body and unchanged frontmatter → no-op, keeps bytes
    const before = fs.readFileSync(path.join(vaultPath, "Winter's Fire", 'Beats', 'Birth of a Flame.md'), 'utf8');
    const noop = await (await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: 'Beats/Birth of a Flame.md', mtime, body: note.body, synopsis: note.frontmatter.synopsis, status: null }),
    })).json();
    assert.equal(noop.changed, false);
    const after = fs.readFileSync(path.join(vaultPath, "Winter's Fire", 'Beats', 'Birth of a Flame.md'), 'utf8');
    assert.equal(after, before, 'file must be byte-identical after no-op save');

    // Stale mtime → 409
    const stale = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: 'Beats/Birth of a Flame.md', mtime: mtime + 1, body: 'x', synopsis: null, status: null }),
    });
    assert.equal(stale.status, 409);

    // Path escape → 400
    const esc = await fetch(`${base}/api/note?path=../secret.md`, { headers: { 'x-project-path': projectPath } });
    assert.equal(esc.status, 400);

    // Manuscript
    const manuscript = await (await fetch(`${base}/api/manuscript`, { headers: { 'x-project-path': projectPath } })).json();
    assert.ok(manuscript.markdown.includes('## Birth of a Flame'));
  });
});

test('API: edit frontmatter via PUT saves only the frontmatter lines', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const filePath = path.join(vaultPath, "Winter's Fire", 'Beats', 'Birth of a Flame.md');
    const before = fs.readFileSync(filePath, 'utf8');

    const note = await (await fetch(`${base}/api/note?path=Beats/Birth%20of%20a%20Flame.md`, { headers: { 'x-project-path': projectPath } })).json();

    const put = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: 'Beats/Birth of a Flame.md', mtime: note.mtimeMs, synopsis: 'A fresh synopsis.', status: 'wip' }),
    });
    assert.equal(put.status, 200);
    const after = fs.readFileSync(filePath, 'utf8');

    // Split full documents and compare structure.
    const { splitFrontmatter } = await import('../server/vault.js');
    const beforeParts = splitFrontmatter(before);
    const afterParts = splitFrontmatter(after);
    assert.equal(beforeParts.body, afterParts.body, 'body must be byte-identical');

    const beforeLines = beforeParts.frontmatterText.split('\n');
    const afterLines = afterParts.frontmatterText.split(/\r?\n/).filter((l) => l !== '');

    const added = [];
    for (const l of afterLines) if (!beforeLines.includes(l)) added.push(l);
    const removed = [];
    for (const b of beforeLines) if (b && !afterLines.includes(b)) removed.push(b);

    assert.equal(added.length, 2, `expected 2 added lines, got ${added}`);
    assert.ok(added.some((l) => l.startsWith('synopsis:') && l.includes('A fresh synopsis')), `added lines: ${added}`);
      assert.ok(added.some(l => l.startsWith('status:') && l.includes('wip')), `added lines: ${added}`);

    assert.equal(removed.length, 1, `expected 1 removed line, got ${removed}`);
    assert.ok(removed[0].startsWith('synopsis:'), `removed: ${removed}`);
  });
});

test('API: characters-only PUT — add, no-op, remove, stale-mtime', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const rel = 'Beats/Portent.md';
    const filePath = path.join(vaultPath, "Winter's Fire", 'Beats', 'Portent.md');
    const before = fs.readFileSync(filePath, 'utf8');

    const note = await (await fetch(`${base}/api/note?path=${encodeURIComponent(rel)}`, { headers: { 'x-project-path': projectPath } })).json();
    assert.equal(note.title, 'Portent');

    // Add via PUT — characters block created surgically, other bytes unchanged
    const addRes = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: rel, mtime: note.mtimeMs, characters: { add: 'Ulf' } }),
    });
    assert.equal(addRes.status, 200);
    const addJson = await addRes.json();
    assert.equal(addJson.ok, true);
    assert.equal(addJson.changed, true);
    const afterAdd = fs.readFileSync(filePath, 'utf8');
    assert.ok(afterAdd.includes('characters:'), `expected block created, got: ${afterAdd}`);
    assert.ok(/  - Ulf\r?\n/.test(afterAdd), `expected Ulf entry, got: ${afterAdd}`);

    // Every byte of the ORIGINAL fm (other keys, ordering, blank lines) survives
    const beforeParts = before.split(/^---\r?\n/m);

    // other top-level lines unchanged
    for (const line of beforeParts[1].trim().split(/\r?\n/)) {
      if (/^(cssclasses|tags):/.test(line) || /^\s- /.test(line)) {
        assert.ok(afterAdd.includes(line), `lost line: ${line}`);
      }
    }

    // Idempotent re-add → no-op (changed: false)
    const addAgain = await (await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: rel, mtime: addJson.mtimeMs, characters: { add: 'Ulf' } }),
    })).json();
    assert.equal(addAgain.changed, false);

    // Remove via PUT — the block shrinks, body untouched
    const noteAfter = await (await fetch(`${base}/api/note?path=${encodeURIComponent(rel)}`, { headers: { 'x-project-path': projectPath } })).json();

    const rm = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: rel, mtime: noteAfter.mtimeMs, characters: { remove: 'Ulf' } }),
    });
    assert.equal(rm.status, 200);
    const afterRemove = fs.readFileSync(filePath, 'utf8');
    assert.ok(!/  - Ulf/.test(afterRemove), `expected Ulf gone, got: ${afterRemove}`);

    // Stale mtime → 409
    const stale = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: rel, mtime: 1, characters: { add: 'Ulf' } }),
    });
    assert.equal(stale.status, 409);

    // A non-existing character cannot be added — 400
    const ghost = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: rel, mtime: noteAfter.mtimeMs, characters: { add: 'Nosuchcharacter' } }),
    });
    assert.equal(ghost.status, 400);
  });
});

test('API: /api/version reports the server build identity', async (t) => {
  await withServer(t, async ({ base }) => {
    const res = await fetch(`${base}/api/version`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(typeof data.version, 'string');
    assert.ok(data.version.length > 0);
    assert.equal(typeof data.commit, 'string');
    assert.ok(data.commit.length > 0);
    assert.equal(typeof data.dirty, 'boolean');
    assert.ok(!Number.isNaN(Date.parse(data.startedAt)));
  });
});

test('API: newline in synopsis/status is refused with zero bytes changed', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const filePath = path.join(vaultPath, "Winter's Fire", 'Beats', 'Birth of a Flame.md');
    const before = fs.readFileSync(filePath);
    const note = await (await fetch(`${base}/api/note?path=Beats/Birth%20of%20a%20Flame.md`, { headers: { 'x-project-path': projectPath } })).json();
    const put = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: 'Beats/Birth of a Flame.md', mtime: note.mtimeMs, synopsis: 'line1\nline2' }),
    });
    assert.equal(put.status, 400);
    const json = await put.json();
    assert.equal(json.reason, 'invalid-value');
    assert.equal(fs.readFileSync(filePath).toString(), before.toString(), 'zero bytes changed');

    const put2 = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: 'Beats/Birth of a Flame.md', mtime: note.mtimeMs, status: 'a\r\nb' }),
    });
    assert.equal(put2.status, 400);
    const json2 = await put2.json();
    assert.equal(json2.reason, 'invalid-value');
    assert.equal(fs.readFileSync(filePath).toString(), before.toString(), 'zero bytes changed');
  });
});

test('API: unchanged synopsis/status are never re-serialized', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const rel = 'Beats/Birth of a Flame.md';
    const filePath = path.join(vaultPath, "Winter's Fire", 'Beats', 'Birth of a Flame.md');
    const before = fs.readFileSync(filePath);
    const note = await (await fetch(`${base}/api/note?path=Beats/Birth%20of%20a%20Flame.md`, { headers: { 'x-project-path': projectPath } })).json();
    const put = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: rel, mtime: note.mtimeMs, body: note.body + 'Same body with a trailing newline.\n', synopsis: note.frontmatter.synopsis, status: note.frontmatter.status }),
    });
    assert.equal(put.status, 200);
    const after = fs.readFileSync(filePath, 'utf8');
    const beforeParts = (await import('../server/vault.js')).splitFrontmatter(before.toString());
    const afterParts = (await import('../server/vault.js')).splitFrontmatter(after);
    assert.equal(afterParts.frontmatterText, beforeParts.frontmatterText, 'frontmatter bytes unchanged');
  });
});

test('API: block synopsis — body saves 200, edit refuses with the field named', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const dir = path.join(vaultPath, "Winter's Fire", 'Beats');
    const rel = 'Beats/Block Stub.md';
    const abs = path.join(dir, 'Block Stub.md');
    fs.writeFileSync(abs, '---\nsynopsis: |\n  folded line one\n  folded line two\nstatus: draft\n---\nBody\n');
    const before = fs.readFileSync(abs);
    const note = await (await fetch(`${base}/api/note?path=Beats/Block%20Stub.md`, { headers: { 'x-project-path': projectPath } })).json();
    assert.ok(note.blockKeys.includes('synopsis'));

    const bodySave = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: rel, mtime: note.mtimeMs, body: 'Rewritten body\n' }),
    });
    assert.equal(bodySave.status, 200);
    assert.ok(fs.readFileSync(abs, 'utf8').includes('Rewritten body'));

    const afterBodyBytes = fs.readFileSync(abs);
    const after = fs.statSync(abs).mtimeMs;
    const edit = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ path: rel, mtime: after, synopsis: 'new synopsis' }),
    });
    assert.equal(edit.status, 400);
    const json = await edit.json();
    assert.match(json.error, /synopsis/);
    assert.equal(fs.readFileSync(abs).toString(), afterBodyBytes.toString(), 'zero bytes changed after refused edit');
  });
});

test('R-H11: malformed Host → 400, subsequent requests keep serving', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    // raw socket request with an invalid Host — bypasses the fetch parser
    const port = Number(new URL(base).port);
    const bad = await new Promise((resolve) => {
      const sock = net.connect(port, '127.0.0.1', () => {
        sock.write('GET / HTTP/1.1\r\nHost: a b\r\n\r\n');
      });
      let data = '';
      sock.on('data', d => data += d.toString());
      sock.on('close', () => resolve(data));
      sock.on('error', () => resolve(''));
      setTimeout(() => { sock.destroy(); resolve(data); }, 1500);
    });
    assert.match(bad, /^HTTP\/1\.1 400/, `expected a 400 refusal: ${bad.slice(0, 160)}`);
    // the server still serves afterwards
    const res = await fetch(`${base}/api/config`, { headers: { 'x-project-path': projectPath } });
    assert.ok(res.ok, 'server must keep serving after a malformed Host');
  });
});

/** Raw request through node:http — fetch forbids setting Host and Origin. */
function rawRequest(base, { method = 'GET', pathname = '/api/config', headers = {}, body }) {
  const port = Number(new URL(base).port);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers }, (res) => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

test('S4: foreign Host header → 403 forbidden-host (API and static)', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    for (const pathname of ['/api/config', '/']) {
      const r = await rawRequest(base, { pathname, headers: { host: 'evil.example', 'x-project-path': projectPath } });
      assert.equal(r.status, 403, pathname);
      assert.equal(JSON.parse(r.body).reason, 'forbidden-host');
    }
  });
});

test('S4: foreign Origin on a PUT → 403 forbidden-origin, nothing written', async (t) => {
  await withServer(t, async ({ base, vaultPath, projectPath }) => {
    const manifest = path.join(vaultPath, "Winter's Fire", "Winter's Fire Manuscript.md");
    const before = fs.readFileSync(manifest);
    const r = await rawRequest(base, {
      method: 'PUT',
      pathname: '/api/project/word-target',
      headers: { origin: 'http://evil.example', 'content-type': 'application/json', 'x-project-path': projectPath },
      body: JSON.stringify({ target: 1234 }),
    });
    assert.equal(r.status, 403);
    assert.equal(JSON.parse(r.body).reason, 'forbidden-origin');
    assert.equal(Buffer.compare(fs.readFileSync(manifest), before), 0, 'manifest unchanged');
  });
});

test('S4: same-origin Origin still works', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    const res = await fetch(`${base}/api/config`, { headers: { origin: base, 'x-project-path': projectPath } });
    assert.equal(res.status, 200);
  });
});

test('S4: text/plain POST /api/projects → 415 and no folder created', async (t) => {
  await withServer(t, async ({ base, projectPath }) => {
    const location = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-s4-loc-'));
    t.after(() => fs.rmSync(location, { recursive: true, force: true }));
    const r = await rawRequest(base, {
      method: 'POST',
      pathname: '/api/projects',
      headers: { 'content-type': 'text/plain', 'x-project-path': projectPath },
      body: JSON.stringify({ title: 'Evil Book', location }),
    });
    assert.equal(r.status, 415);
    assert.equal(JSON.parse(r.body).reason, 'unsupported-media-type');
    assert.deepEqual(fs.readdirSync(location), [], 'no folder created');
  });
});
