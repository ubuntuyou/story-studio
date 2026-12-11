import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';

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

const REAL_VAULT = path.join(process.env.HOME, 'Obsidian', 'My Vault');
const REAL_PROJECT = path.join(REAL_VAULT, "Winter's Fire");
function tempFixture() {
  const dir = fs.mkdtempSync(path.join('/tmp', 'studio-api-'));
  fs.cpSync(REAL_PROJECT, path.join(dir, "Winter's Fire"), { recursive: true });
  return dir;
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
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/project`);
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise(r => setTimeout(r, 100));
  }
  await fn({ base, vaultPath });
}

test('API: project, note, save round-trip, stale-mtime rejection', async (t) => {
  await withServer(t, async ({ base, vaultPath }) => {
    // Project
    const proj = await (await fetch(`${base}/api/project`)).json();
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
    const note = await (await fetch(`${base}/api/note?path=Beats/Birth%20of%20a%20Flame.md`)).json();
    assert.equal(note.title, 'Birth of a Flame');
    assert.ok(note.frontmatter.synopsis);
    const mtime = note.mtimeMs;

    // Save with unchanged body and unchanged frontmatter → no-op, keeps bytes
    const before = fs.readFileSync(path.join(vaultPath, "Winter's Fire", 'Beats', 'Birth of a Flame.md'), 'utf8');
    const noop = await (await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'Beats/Birth of a Flame.md', mtime, body: note.body, synopsis: note.frontmatter.synopsis, status: null }),
    })).json();
    assert.equal(noop.changed, false);
    const after = fs.readFileSync(path.join(vaultPath, "Winter's Fire", 'Beats', 'Birth of a Flame.md'), 'utf8');
    assert.equal(after, before, 'file must be byte-identical after no-op save');

    // Stale mtime → 409
    const stale = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'Beats/Birth of a Flame.md', mtime: mtime + 1, body: 'x', synopsis: null, status: null }),
    });
    assert.equal(stale.status, 409);

    // Path escape → 400
    const esc = await fetch(`${base}/api/note?path=../secret.md`);
    assert.equal(esc.status, 400);

    // Manuscript
    const manuscript = await (await fetch(`${base}/api/manuscript`)).json();
    assert.ok(manuscript.markdown.includes('## Birth of a Flame'));
  });
});

test('API: edit frontmatter via PUT saves only the frontmatter lines', async (t) => {
  await withServer(t, async ({ base, vaultPath }) => {
    const filePath = path.join(vaultPath, "Winter's Fire", 'Beats', 'Birth of a Flame.md');
    const before = fs.readFileSync(filePath, 'utf8');

    const note = await (await fetch(`${base}/api/note?path=Beats/Birth%20of%20a%20Flame.md`)).json();

    const put = await fetch(`${base}/api/note`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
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
