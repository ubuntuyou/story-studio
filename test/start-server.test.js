import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// startServer seam tests, moved from the retired Electron shell tests
// (A-EW.4–A-EW.6). The navigation rules now live in Rust
// (src-tauri/src/shell_rules.rs, A-RW.1).

test('A-RW.2 startServer({ port: 0 }) serves /api/version', async (t) => {
  const { server, port } = await startServer({ port: 0 });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  assert.ok(port > 0, 'setup: server should report a real port');
  assert.equal(server.listening, true, 'setup: server should be listening');
  const res = await fetch(`http://127.0.0.1:${port}/api/version`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(typeof body.version, 'string');
});

test('A-RW.2 a second startServer on the same port rejects with EADDRINUSE', async (t) => {
  const first = await startServer({ port: 0 });
  t.after(() => new Promise((resolve) => first.server.close(resolve)));
  assert.ok(first.port > 0, 'setup: first server should report a real port');
  assert.equal(first.server.listening, true, 'setup: first server should be listening');
  await assert.rejects(
    startServer({ port: first.port }),
    (err) => err && err.code === 'EADDRINUSE',
  );
});

test('A-RW.2 importing server/index.js starts no server', async () => {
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

/** Start server/index.js as a child with a stdin pipe; resolve once it listens. */
async function spawnServer(t, env) {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, env: { ...process.env, PORT: '0', ...env }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve({ code })));
  t.after(async () => { child.kill('SIGKILL'); await exited; });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => { if (String(chunk).includes('listening')) resolve(); });
    child.once('exit', () => reject(new Error('setup: server exited before it listened')));
  });
  const exitWithin = (ms) => Promise.race([
    exited, new Promise((resolve) => { setTimeout(() => resolve('running'), ms); }),
  ]);
  return { child, exitWithin };
}

test('a sidecar exits when the shell end of its stdin pipe closes', async (t) => {
  const { child, exitWithin } = await spawnServer(t, { EXIT_WITH_PARENT: '1' });
  assert.equal(await exitWithin(300), 'running', 'setup: an open pipe keeps the server up');
  child.stdin.end();
  assert.deepEqual(await exitWithin(5000), { code: 0 });
});

test('a server started without EXIT_WITH_PARENT ignores a closed stdin', async (t) => {
  const { child, exitWithin } = await spawnServer(t, { EXIT_WITH_PARENT: '' });
  child.stdin.end();
  assert.equal(await exitWithin(700), 'running');
});
