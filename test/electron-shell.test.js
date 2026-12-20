import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_PORT, appUrl, isAppUrl, navigationAction } from '../electron/shell-rules.js';
import { startServer } from '../server/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('A-EW.1 isAppUrl accepts the app origin', () => {
  assert.equal(APP_PORT, 4600);
  assert.equal(appUrl(), 'http://127.0.0.1:4600/');
  assert.equal(isAppUrl('http://127.0.0.1:4600/'), true);
  assert.equal(isAppUrl('http://127.0.0.1:4600/api/version'), true);
});

test('A-EW.2 isAppUrl rejects look-alikes and non-app URLs', () => {
  assert.equal(isAppUrl('http://localhost:4600/'), false);
  assert.equal(isAppUrl('http://127.0.0.1:4599/'), false);
  assert.equal(isAppUrl('https://127.0.0.1:4600/'), false);
  assert.equal(isAppUrl('http://127.0.0.1:4600.evil.test/'), false);
  assert.equal(isAppUrl('file:///etc/passwd'), false);
  assert.equal(isAppUrl(''), false);
  assert.equal(isAppUrl(null), false);
});

test('A-EW.3 navigationAction allows, externalizes, and denies', () => {
  assert.equal(navigationAction('http://127.0.0.1:4600/'), 'allow');
  assert.equal(navigationAction('https://example.com/'), 'external');
  assert.equal(navigationAction('http://example.com/'), 'external');
  assert.equal(navigationAction('file:///etc/passwd'), 'deny');
  assert.equal(navigationAction('javascript:alert(1)'), 'deny');
  assert.equal(navigationAction(''), 'deny');
  assert.equal(navigationAction(null), 'deny');
});

test('A-EW.4 startServer({ port: 0 }) serves /api/version', async (t) => {
  const { server, port } = await startServer({ port: 0 });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  assert.ok(port > 0, 'setup: server should report a real port');
  assert.equal(server.listening, true, 'setup: server should be listening');
  const res = await fetch(`http://127.0.0.1:${port}/api/version`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(typeof body.version, 'string');
});

test('A-EW.5 a second startServer on the same port rejects with EADDRINUSE', async (t) => {
  const first = await startServer({ port: 0 });
  t.after(() => new Promise((resolve) => first.server.close(resolve)));
  assert.ok(first.port > 0, 'setup: first server should report a real port');
  assert.equal(first.server.listening, true, 'setup: first server should be listening');
  await assert.rejects(
    startServer({ port: first.port }),
    (err) => err && err.code === 'EADDRINUSE',
  );
});

test('A-EW.6 importing server/index.js starts no server', async () => {
  const result = await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--input-type=module', '-e', "await import('./server/index.js')"],
      { cwd: ROOT, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('child did not exit within 5 seconds'));
    }, 5000);
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, output }); });
  });
  assert.equal(result.code, 0, `setup: child should exit 0, output: ${result.output}`);
  assert.equal(result.output.includes('listening on'), false, 'importing must not start the server');
});
