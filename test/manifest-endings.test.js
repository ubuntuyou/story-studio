import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  createItem,
  deleteItem,
  reorderScenes,
  manifestMtimeMs,
} from '../server/project.js';
import { makeProjectFixture } from './helpers/fixture.js';

// S2: scene add, remove, and reorder keep the manifest's own line endings.

const MANIFEST = "Winter's Fire Manuscript.md";
const SCENES = ['Birth of a Flame', 'Imbolc', 'Portent', 'The Hunt', 'Into the Storm', 'Confrontation', 'Tír na nÓg'];

function fixture(t, { crlf }) {
  const fx = makeProjectFixture({ prefix: 'studio-endings-' });
  t.after(() => fx.cleanup());
  const abs = path.join(fx.project, MANIFEST);
  if (crlf) fs.writeFileSync(abs, fs.readFileSync(abs, 'utf8').replace(/\n/g, '\r\n'));
  return { dir: fx.project, abs };
}

const read = (abs) => fs.readFileSync(abs, 'utf8');

test('S2: CRLF createItem changes only the list', (t) => {
  const { dir, abs } = fixture(t, { crlf: true });
  const before = read(abs);
  const r = createItem(dir, { kind: 'scene', title: 'Filler Scene' });
  assert.equal(r.ok, true);
  const expected = before.replace('    - Tír na nÓg\r\n', '    - Tír na nÓg\r\n    - Filler Scene\r\n');
  assert.notEqual(expected, before);
  assert.equal(read(abs), expected);
  assert.equal(/[^\r]\n/.test(read(abs)), false);
});

test('S2: CRLF deleteItem removes only the one list line', (t) => {
  const { dir, abs } = fixture(t, { crlf: true });
  const before = read(abs);
  const r = deleteItem(dir, 'Beats/Imbolc.md', { expectedMtimeMs: manifestMtimeMs(dir) });
  assert.equal(r.ok, true);
  assert.equal(r.removedManifestEntry, true);
  assert.equal(read(abs), before.replace('    - Imbolc\r\n', ''));
  assert.equal(/[^\r]\n/.test(read(abs)), false);
});

test('S2: CRLF no-op reorderScenes returns changed:false and does not write', (t) => {
  const { dir, abs } = fixture(t, { crlf: true });
  const before = read(abs);
  const mtime = manifestMtimeMs(dir);
  const r = reorderScenes(dir, { order: SCENES, expectedMtimeMs: mtime });
  assert.equal(r.ok, true);
  assert.equal(r.changed, false);
  assert.equal(read(abs), before);
  assert.equal(manifestMtimeMs(dir), mtime);
});

test('S2: CRLF reorderScenes moves only the list lines', (t) => {
  const { dir, abs } = fixture(t, { crlf: true });
  const before = read(abs);
  const order = [SCENES[1], SCENES[0], ...SCENES.slice(2)];
  const r = reorderScenes(dir, { order, expectedMtimeMs: manifestMtimeMs(dir) });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(read(abs), before.replace('    - Birth of a Flame\r\n    - Imbolc\r\n', '    - Imbolc\r\n    - Birth of a Flame\r\n'));
});

test('S2: LF add, remove, and reorder are byte-identical to the LF edit', (t) => {
  const { dir, abs } = fixture(t, { crlf: false });
  const original = read(abs);

  assert.equal(createItem(dir, { kind: 'scene', title: 'Filler Scene' }).ok, true);
  const added = original.replace('    - Tír na nÓg\n', '    - Tír na nÓg\n    - Filler Scene\n');
  assert.equal(read(abs), added);

  assert.equal(deleteItem(dir, 'Beats/Imbolc.md', { expectedMtimeMs: manifestMtimeMs(dir) }).ok, true);
  const removed = added.replace('    - Imbolc\n', '');
  assert.equal(read(abs), removed);

  const order = ['Portent', 'Birth of a Flame', ...SCENES.slice(3), 'Filler Scene'];
  const r = reorderScenes(dir, { order, expectedMtimeMs: manifestMtimeMs(dir) });
  assert.equal(r.ok, true);
  const lines = read(abs).split('\n').filter((l) => /^ {4}- /.test(l)).map((l) => l.slice(6));
  assert.deepEqual(lines, order);
  assert.equal(read(abs).includes('\r'), false);
});
