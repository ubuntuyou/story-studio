import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');

// Shrink-only baseline. These server files import node:fs today because the
// filesystem boundary lives in vault.js/projects.js and these are the
// known exceptions. NEVER add a file here — the fix is to move the fs work
// behind vault.js/projects.js (or index.js's documented static-file serving).
const FS_ALLOWED = new Set(['index.js', 'project.js', 'projects.js', 'snapshots.js', 'vault.js']);

function filesImportingFs() {
  const importers = [];
  for (const file of fs.readdirSync(serverDir).filter(f => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(serverDir, file), 'utf8');
    if (/^\s*import\b[^'"]*?from\s*['"]node:fs['"]/m.test(src)) importers.push(file);
  }
  return importers;
}

test('only allowlisted server files import node:fs', () => {
  const unexpected = filesImportingFs().filter(f => !FS_ALLOWED.has(f));
  assert.deepEqual(unexpected, [], `unexpected node:fs importers — move the fs work behind vault.js/projects.js instead of adding to the allowlist: ${unexpected.join(', ')}`);
});

test('allowlist entries still need node:fs (baseline only shrinks)', () => {
  const importers = new Set(filesImportingFs());
  const stale = [...FS_ALLOWED].filter(f => !importers.has(f));
  assert.deepEqual(stale, [], `allowlist entries no longer import node:fs — remove them from FS_ALLOWED: ${stale.join(', ')}`);
});

test('R-H15: every per-project key in state is assigned by resetProjectState', () => {
  const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'app.js'), 'utf8');
  const stateStart = src.indexOf('const state = {');
  const stateEnd = src.indexOf('};', stateStart);
  assert.ok(stateStart !== -1 && stateEnd !== -1, 'could not locate the state declaration');
  const block = src.slice(stateStart, stateEnd);
  const lines = block.split('\n');
  const markerIdx = lines.findIndex(l => l.includes('// per-project keys'));
  assert.ok(markerIdx !== -1, 'state declaration has no "// per-project keys" marker line');
  const marked = [];
  for (const line of lines.slice(markerIdx + 1)) {
    const m = line.match(/^\s*([A-Za-z_$][\w$]*)\s*:/);
    if (m) marked.push(m[1]);
  }
  assert.ok(marked.length > 0, 'no per-project keys found after the marker');
  const fnStart = src.indexOf('function resetProjectState');
  const fnEnd = src.indexOf('\n}\n', fnStart);
  assert.ok(fnStart !== -1 && fnEnd !== -1, 'could not locate resetProjectState()');
  const fn = src.slice(fnStart, fnEnd);
  const missing = marked.filter(k => !fn.includes(`state.${k} =`));
  assert.deepEqual(missing, [], `per-project key(s) missing from resetProjectState(): ${missing.join(', ')} — add an assignment or remove the key from the per-project block`);
});
