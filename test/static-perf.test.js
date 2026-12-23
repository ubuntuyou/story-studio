import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function withServer(t) {
  const { server, port } = await startServer({ port: 0 });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${port}`;
}

/** Raw GET without transparent decompression (fetch would gunzip for us). */
function rawGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get(url, { headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

test('A-PERF.1 static .js is gzip-compressed when accepted, identity otherwise', async (t) => {
  const base = await withServer(t);
  const gz = await rawGet(`${base}/style.css`, { 'Accept-Encoding': 'gzip' });
  assert.equal(gz.status, 200);
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(gz.headers.vary, 'Accept-Encoding');
  const raw = gz.body;
  assert.equal(zlib.gunzipSync(raw).toString('utf8'),
    fs.readFileSync(path.join(ROOT, 'web', 'style.css'), 'utf8'));
  assert.ok(raw.byteLength < fs.statSync(path.join(ROOT, 'web', 'style.css')).size / 2,
    'gzip should at least halve the CSS');

  const plain = await fetch(`${base}/style.css`, { headers: { 'Accept-Encoding': 'identity' } });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.equal(await plain.text(), fs.readFileSync(path.join(ROOT, 'web', 'style.css'), 'utf8'));
});

test('A-PERF.2 matching If-None-Match answers 304 with no body', async (t) => {
  const base = await withServer(t);
  const first = await fetch(`${base}/app.js`);
  const etag = first.headers.get('etag');
  assert.ok(etag, 'setup: response should carry an ETag');
  assert.match(first.headers.get('cache-control'), /no-cache/);
  await first.arrayBuffer();

  const second = await fetch(`${base}/app.js`, { headers: { 'If-None-Match': etag } });
  assert.equal(second.status, 304);
  assert.equal(second.headers.get('etag'), etag);
  assert.equal((await second.arrayBuffer()).byteLength, 0);
});

test('A-PERF.3 editing a static file changes its ETag', async (t) => {
  const base = await withServer(t);
  const probe = path.join(ROOT, 'web', 'perf-probe.css');
  fs.writeFileSync(probe, '/* probe v1 */\n');
  t.after(() => fs.rmSync(probe, { force: true }));
  const first = await fetch(`${base}/perf-probe.css`);
  const etag1 = first.headers.get('etag');
  await first.text();
  const now = new Date(Date.now() + 2000);
  fs.writeFileSync(probe, '/* probe v2 — longer */\n');
  fs.utimesSync(probe, now, now);
  const second = await fetch(`${base}/perf-probe.css`, { headers: { 'If-None-Match': etag1 } });
  assert.equal(second.status, 200);
  assert.notEqual(second.headers.get('etag'), etag1);
  assert.equal(await second.text(), '/* probe v2 — longer */\n');
});

test('A-PERF.5 large JSON API responses are gzip-compressed when accepted', async (t) => {
  const base = await withServer(t);
  const small = await rawGet(`${base}/api/version`, { 'Accept-Encoding': 'gzip' });
  assert.equal(small.status, 200);
  assert.equal(small.headers['content-encoding'], undefined, 'small JSON stays identity');
  // Build the listing here: a real home directory can be too small to compress.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-gzip-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (let i = 0; i < 60; i += 1) fs.mkdirSync(path.join(dir, `folder-for-gzip-${i}`));
  const big = await rawGet(`${base}/api/projects/browse?path=${encodeURIComponent(dir)}`, { 'Accept-Encoding': 'gzip' });
  assert.equal(big.status, 200);
  assert.equal(big.headers['content-encoding'], 'gzip');
  const parsed = JSON.parse(zlib.gunzipSync(big.body).toString('utf8'));
  assert.equal(parsed.entries.length, 60);
});

test('A-PERF.4 HEAD returns headers only', async (t) => {
  const base = await withServer(t);
  const res = await fetch(`${base}/style.css`, { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.ok(Number(res.headers.get('content-length')) > 0);
  assert.equal((await res.arrayBuffer()).byteLength, 0);
});
