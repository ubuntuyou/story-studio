import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { makeProjectFixture } from './helpers/fixture.js';
import {
  DICTIONARY_DIR, DICTIONARY_FILE, VERSION, dictionaryPath,
  parseDictionary, validateEntries, serializeDictionary,
  getDictionary, putDictionary,
} from '../server/dictionary.js';

function tmpDir(tag = 'story-dictionary') {
  return fs.mkdtempSync(path.join(os.tmpdir(), `${tag}-`));
}

const ENTRY = { typed: 'aine', spelling: 'Áine' };

test('A-DP.1 parseDictionary: missing file is an empty dictionary', () => {
  assert.deepEqual(parseDictionary(null), { ok: true, entries: [] });
});

test('A-DP.1 parseDictionary: garbled JSON, array top level, wrong version, non-array entries', () => {
  assert.equal(parseDictionary('{oops').reason, 'invalid-file');
  assert.equal(parseDictionary('[]').reason, 'invalid-file');
  assert.equal(parseDictionary(JSON.stringify({ version: 2, entries: [] })).reason, 'version-unsupported');
  assert.equal(parseDictionary(JSON.stringify({ version: 1, entries: {} })).reason, 'invalid-file');
  assert.equal(parseDictionary('{oops').ok, false);
});

test('A-DP.2 parseDictionary drops invalid entries; first per folded trigger wins', () => {
  const raw = JSON.stringify({
    version: 1,
    entries: [
      ENTRY,
      { typed: 'AINE', spelling: 'Aine' }, // same folded trigger — drops
      { typed: '', spelling: 'x' },        // invalid — drops
      { typed: 'ulf', spelling: 'Ulf' },
    ],
  });
  const result = parseDictionary(raw);
  assert.equal(result.ok, true);
  assert.deepEqual(result.entries, [ENTRY, { typed: 'ulf', spelling: 'Ulf' }]);
});

test('A-DP.3 validateEntries accepts a clean list, normalizing whitespace', () => {
  const result = validateEntries([{ typed: '  tir   na nog ', spelling: 'Tír na nÓg' }]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.entries, [{ typed: 'tir na nog', spelling: 'Tír na nÓg' }]);
});

test('A-DP.3 validateEntries refuses bad input with bad-entries', () => {
  assert.equal(validateEntries('not an array').reason, 'bad-entries');
  assert.equal(validateEntries([{ typed: '', spelling: 'x' }]).reason, 'bad-entries');
  assert.equal(validateEntries([{ typed: 'aine', spelling: 'Áine' }, { typed: 'AINE', spelling: 'Aine' }]).reason, 'bad-entries');
  assert.equal(validateEntries([{ typed: 'aine', spelling: 'Áine' }, { typed: 'aine', spelling: 'Áine' }]).ok, false);
});

test('A-DP.3 empty folded trigger is refused (whitespace-only typed)', () => {
  assert.equal(validateEntries([{ typed: '   ', spelling: 'x' }]).reason, 'bad-entries');
});

test('serializeDictionary writes version and entries in key order', () => {
  const text = serializeDictionary([ENTRY]);
  assert.equal(text, '{\n  "version": 1,\n  "entries": [\n    {\n      "typed": "aine",\n      "spelling": "Áine"\n    }\n  ]\n}\n');
});

test('A-DP.4 getDictionary on a project with no Studio folder is empty and creates nothing', async () => {
  const dir = tmpDir();
  const result = await getDictionary(dir);
  assert.deepEqual(result, { ok: true, entries: [], mtimeMs: null });
  assert.equal(fs.existsSync(path.join(dir, DICTIONARY_DIR)), false);
});

test('A-DP.4 putDictionary creates Studio/dictionary.json', async () => {
  const dir = tmpDir();
  const result = await putDictionary(dir, { entries: [ENTRY], expectedMtimeMs: null });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(typeof result.mtimeMs, 'number');
  assert.deepEqual(JSON.parse(fs.readFileSync(dictionaryPath(dir), 'utf8')), { version: VERSION, entries: [ENTRY] });
  const got = await getDictionary(dir);
  assert.deepEqual(got.entries, [ENTRY]);
  assert.equal(got.mtimeMs, result.mtimeMs);
});

test('A-DP.5 identical re-save is a no-op; wrong mtime is stale and leaves bytes unchanged', async () => {
  const dir = tmpDir();
  const first = await putDictionary(dir, { entries: [ENTRY], expectedMtimeMs: null });
  assert.equal(first.ok, true);
  const before = fs.readFileSync(dictionaryPath(dir), 'utf8');
  const again = await putDictionary(dir, { entries: [ENTRY], expectedMtimeMs: first.mtimeMs });
  assert.deepEqual(again, { ok: true, changed: false, entries: [ENTRY], mtimeMs: first.mtimeMs });
  const stale = await putDictionary(dir, { entries: [{ typed: 'ulf', spelling: 'Ulf' }], expectedMtimeMs: first.mtimeMs + 1000 });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, 'stale-mtime');
  assert.equal(fs.readFileSync(dictionaryPath(dir), 'utf8'), before);
});

test('A-DP.6 PUT without a mtime refuses against an existing file, succeeds against a missing one', async () => {
  const dir = tmpDir();
  const first = await putDictionary(dir, { entries: [ENTRY] }); // no expectedMtimeMs, no file
  assert.equal(first.ok, true);
  const refused = await putDictionary(dir, { entries: [] });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'expected-mtime-required');
});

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

async function withServer(t, fn) {
  const { root, project } = makeProjectFixture({ prefix: 'studio-dict-api-' });
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, VAULT: root, PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => { child.kill('SIGTERM'); fs.rmSync(root, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/config`, { headers: { 'x-project-path': project } });
      if (res.ok) break;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise(r => setTimeout(r, 100));
  }
  await fn({ base, project });
}

const putDict = (base, project, body, headers = {}) => fetch(`${base}/api/dictionary`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json', 'x-project-path': project, ...headers },
  body: JSON.stringify(body),
});

test('A-DP.7 API round-trip: header guard, bad-entries, stale, PUT then GET', async (t) => {
  await withServer(t, async ({ base, project }) => {
    const noHeader = await fetch(`${base}/api/dictionary`);
    assert.equal(noHeader.status, 400);

    const dup = await putDict(base, project, { entries: [ENTRY, { typed: 'AINE', spelling: 'Aine' }], expectedMtimeMs: null });
    assert.equal(dup.status, 400);
    assert.equal((await dup.json()).reason, 'bad-entries');

    const first = await putDict(base, project, { entries: [ENTRY], expectedMtimeMs: null });
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.equal(firstBody.changed, true);

    const stale = await putDict(base, project, { entries: [], expectedMtimeMs: firstBody.mtimeMs + 1000 });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).reason, 'stale-mtime');

    const got = await (await fetch(`${base}/api/dictionary`, { headers: { 'x-project-path': project } })).json();
    assert.deepEqual(got.entries, [ENTRY]);
    assert.equal(got.mtimeMs, firstBody.mtimeMs);
  });
});

test('putDictionary refuses duplicates without writing', async () => {
  const dir = tmpDir();
  const result = await putDictionary(dir, { entries: [ENTRY, { typed: 'AINE', spelling: 'Aine' }], expectedMtimeMs: null });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'bad-entries');
  assert.equal(fs.existsSync(dictionaryPath(dir)), false);
});
