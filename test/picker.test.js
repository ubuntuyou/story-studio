import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveStartDir, pathSegments, sortPickerEntries, filterPickerEntries } from '../web/picker.js';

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

test('A-T1 pathSegments splits POSIX paths root-first', () => {
  assert.deepEqual(pathSegments('/home/user/Library/Notes'), [
    { label: '/', path: '/' },
    { label: 'home', path: '/home' },
    { label: 'user', path: '/home/user' },
    { label: 'Library', path: '/home/user/Library' },
    { label: 'Notes', path: '/home/user/Library/Notes' },
  ]);
  assert.deepEqual(pathSegments('/'), [{ label: '/', path: '/' }]);
  assert.deepEqual(pathSegments('/home/user/'), [
    { label: '/', path: '/' },
    { label: 'home', path: '/home' },
    { label: 'user', path: '/home/user' },
  ]);
});

test('A-T1 pathSegments handles Windows drive paths', () => {
  assert.deepEqual(pathSegments('C:\\Users\\joe\\Vault'), [
    { label: 'C:', path: 'C:\\' },
    { label: 'Users', path: 'C:\\Users' },
    { label: 'joe', path: 'C:\\Users\\joe' },
    { label: 'Vault', path: 'C:\\Users\\joe\\Vault' },
  ]);
  assert.deepEqual(pathSegments(''), []);
  assert.deepEqual(pathSegments(null), []);
});

test('A-T2 sortPickerEntries puts projects first, alphabetical, no mutation', () => {
  const input = [
    { name: 'zeta', isProject: false },
    { name: 'Beta', isProject: true },
    { name: 'alpha', isProject: false },
    { name: 'Gamma', isProject: true },
  ];
  assert.deepEqual(sortPickerEntries(input).map((e) => e.name), ['Beta', 'Gamma', 'alpha', 'zeta']);
  assert.deepEqual(input.map((e) => e.name), ['zeta', 'Beta', 'alpha', 'Gamma']);
});

test('A-T3 filterPickerEntries matches name case-insensitively; blank returns all', () => {
  const entries = [{ name: 'Winter\'s Fire' }, { name: 'Beats' }, { name: 'winter notes' }];
  assert.deepEqual(filterPickerEntries(entries, 'WINTER').map((e) => e.name), ["Winter's Fire", 'winter notes']);
  assert.equal(filterPickerEntries(entries, '  '), entries);
  assert.deepEqual(filterPickerEntries(entries, 'zzz'), []);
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
