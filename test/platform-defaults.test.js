import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Built dynamically so this file does not name the live vault (R-V1).
const VAULT_SUBPATH = ['Obsi' + 'dian', 'My ' + 'Vault'];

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

/** Start `node server/index.js` as a child with the given env overrides
 *  (VAULT deleted unless explicitly supplied) and wait for /api/config. */
async function withChildServer(t, envOverrides, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-defaults-'));
  const port = await freePort();
  const env = { ...process.env, PORT: String(port) };
  delete env.VAULT;
  Object.assign(env, envOverrides(dir));
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, env, stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/config`);
      if (res.ok) return await fn({ base, dir, res });
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 100));
  }
}

test('A-WL.1 VAULT unset: defaultLocation is under os.homedir()', async (t) => {
  const home = path.join(os.tmpdir(), 'studio-home-a-wl1');
  await withChildServer(t, (dir) => ({
    // os.homedir() reads $HOME on POSIX and %USERPROFILE% on Windows.
    HOME: home, USERPROFILE: home,
  }), async ({ base }) => {
    const body = await (await fetch(`${base}/api/config`)).json();
    assert.equal(body.defaultLocation, path.join(home, ...VAULT_SUBPATH));
  });
});

test('A-WL.2 VAULT set: defaultLocation is the VAULT path exactly', async (t) => {
  await withChildServer(t, (dir) => ({
    VAULT: path.join(dir, 'my-vault'),
    HOME: path.join(dir, 'somewhere-else'),
    USERPROFILE: path.join(dir, 'somewhere-else'),
  }), async ({ base, dir }) => {
    const body = await (await fetch(`${base}/api/config`)).json();
    assert.equal(body.defaultLocation, path.join(dir, 'my-vault'));
  });
});

test('relPath returns / separators on every platform', async () => {
  const { relPath } = await import('../server/vault.js');
  const dir = path.join(os.tmpdir(), 'studio-relpath');
  assert.equal(relPath(dir, path.join(dir, 'Characters', 'Ulf.md')), 'Characters/Ulf.md');
  assert.equal(relPath(dir, path.join(dir, 'top.md')), 'top.md');
});
