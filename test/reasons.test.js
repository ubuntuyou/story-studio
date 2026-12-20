import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { statusForReason, REASON_STATUS } from '../server/reasons.js';
import { makeProjectFixture } from './helpers/fixture.js';

test('A-M1.1: 409 reasons', () => {
  for (const r of ['stale-mtime', 'conflict', 'collision', 'manifest-append-failed', 'missing-scene', 'missing-scenes']) {
    assert.equal(statusForReason(r), 409, r);
  }
});

test('A-M1.2: 400 reasons', () => {
  for (const r of ['invalid-title', 'bad-path', 'unknown-item', 'expected-mtime-required', 'bad-kind', 'bad-order', 'bad-items', 'bad-acts', 'bad-request', 'bad-target', 'bad-note', 'bad-scope', 'bad-payload', 'invalid-location', 'invalid-preset', 'bad-mode', 'unknown-snapshot', 'no-previous']) {
    assert.equal(statusForReason(r), 400, r);
  }
});

test('S4: request-guard reasons map to 403 and 415', () => {
  assert.equal(statusForReason('forbidden-host'), 403);
  assert.equal(statusForReason('forbidden-origin'), 403);
  assert.equal(statusForReason('unsupported-media-type'), 415);
});

test('A-M1.3: not-found is 404, override makes it 400', () => {
  assert.equal(statusForReason('not-found'), 404);
  assert.equal(statusForReason('not-found', { 'not-found': 400 }), 400);
});

test('A-M1.4: unknown, undefined, and empty reasons map to 500', () => {
  assert.equal(statusForReason('no-such-reason'), 500);
  assert.equal(statusForReason(undefined), 500);
  assert.equal(statusForReason(''), 500);
});

test('A-M1.5: REASON_STATUS is frozen', () => {
  assert.equal(Object.isFrozen(REASON_STATUS), true);
  assert.equal(REASON_STATUS['stale-mtime'], 409);
  assert.equal(REASON_STATUS['not-found'], 404);
});

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
    srv.on('error', reject);
  });
}

async function withServer(t, fn) {
  const fx = makeProjectFixture({ prefix: 'reasons-test-' });
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, VAULT: fx.root, PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fx.cleanup(); });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  for (;;) {
    try { const res = await fetch(`${base}/api/config`); if (res.ok) break; } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 100));
  }
  await fn({ base, project: fx.project, root: fx.root });
}

function jsonHeaders(project) {
  return { 'content-type': 'application/json', 'x-project-path': project };
}

// A-M1.6: one status pin per former chain route. Most routes already have
// status pins in their own suites; these cover the routes that had none.
test('A-M1.6: scene-ensure not-found answers 400 (per-route override), success 200', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const ok = await fetch(`${base}/api/scene-ensure`, {
      method: 'POST', headers: jsonHeaders(project),
      body: JSON.stringify({ title: 'Imbolc', path: 'Beats/Imbolc.md' }),
    });
    assert.equal(ok.status, 200);
    fs.rmSync(path.join(project, 'Beats', 'Imbolc.md'));
    const res = await fetch(`${base}/api/scene-ensure`, {
      method: 'POST', headers: jsonHeaders(project),
      body: JSON.stringify({ title: 'Imbolc', path: 'Beats/Imbolc.md' }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).reason, 'not-found');
  });
});

test('A-M1.6: PUT /api/timeline bad-items answers 400 with projected body', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const res = await fetch(`${base}/api/timeline`, {
      method: 'PUT', headers: jsonHeaders(project),
      body: JSON.stringify({ items: [{ id: 'x', kind: 'scene', side: 'middle', x: 1 }], acts: [], expectedMtimeMs: 1 }),
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.ok, false);
    assert.equal(data.reason, 'bad-items');
    assert.equal(typeof data.message, 'string');
  });
});

test('A-M1.6: POST /api/snapshots bad-note answers 400', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const res = await fetch(`${base}/api/snapshots`, {
      method: 'POST', headers: jsonHeaders(project), body: JSON.stringify({ note: 'x'.repeat(201) }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).reason, 'bad-note');
  });
});

test('A-M1.6: restore bad-scope answers 400', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const created = await (await fetch(`${base}/api/snapshots`, {
      method: 'POST', headers: jsonHeaders(project), body: '{}',
    })).json();
    assert.equal(created.ok, true);
    const res = await fetch(`${base}/api/snapshots/restore`, {
      method: 'POST', headers: jsonHeaders(project),
      body: JSON.stringify({ path: created.path, sceneMtimes: {}, scenes: ['Beats/Nope.md'] }),
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).reason, 'bad-scope');
  });
});

test('A-M1.6: DELETE /api/item not-found (missing plot note) answers 404', async (t) => {
  await withServer(t, async ({ base, project }) => {
    fs.rmSync(path.join(project, 'Plot', "Winter's Fire.md"));
    const res = await fetch(`${base}/api/item?path=${encodeURIComponent("Plot/Winter's Fire.md")}`, {
      method: 'DELETE', headers: jsonHeaders(project), body: '{}',
    });
    assert.equal(res.status, 404);
    assert.equal((await res.json()).reason, 'not-found');
  });
});
