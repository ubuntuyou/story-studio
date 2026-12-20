import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveStartDir } from '../web/picker.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('A-P.1 resolveStartDir prefers a usable stored directory', () => {
  assert.equal(
    resolveStartDir({ stored: '/stored', defaultLocation: '/default', homeDir: '/home' }),
    '/stored',
  );
});

test('A-P.2 resolveStartDir skips unusable stored values', () => {
  for (const stored of ['', '   ', null, undefined, 42, {}]) {
    assert.equal(
      resolveStartDir({ stored, defaultLocation: '/default', homeDir: '/home' }),
      '/default',
      `stored=${JSON.stringify(stored)} should fall through to defaultLocation`,
    );
  }
});

test('A-P.3 resolveStartDir falls back to homeDir, then null', () => {
  assert.equal(
    resolveStartDir({ stored: null, defaultLocation: '', homeDir: '/home' }),
    '/home',
  );
  assert.equal(resolveStartDir({ stored: null, defaultLocation: null, homeDir: null }), null);
  assert.equal(resolveStartDir({}), null);
  assert.equal(resolveStartDir(), null);
});

test('A-P.5 GET /api/config reports homeDir equal to os.homedir()', async (t) => {
  const port = await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: 'ignore',
  });
  t.after(() => child.kill('SIGTERM'));
  const deadline = Date.now() + 8000;
  let body;
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/config`);
      assert.equal(res.ok, true, 'setup: /api/config should respond');
      body = await res.json();
      break;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(body.homeDir, os.homedir());
  assert.equal(typeof body.defaultLocation, 'string');
});
