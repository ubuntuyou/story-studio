import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
const testDir = path.dirname(fileURLToPath(import.meta.url));

// Shrink-only baseline. These server files import node:fs — the filesystem
// boundary lives here. NEVER add a file here — the fix is to move the fs work
// behind vault.js/projects.js. The current baseline is exactly those two.
const FS_ALLOWED = new Set(['projects.js', 'vault.js']);

function filesImportingFs() {
  const importers = [];
  for (const file of fs.readdirSync(serverDir).filter(f => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(serverDir, file), 'utf8');
    if (/^\s*import\b[^'"]*?from\s*['"]node:fs['"]/m.test(src)) importers.push(file);
  }
  return importers;
}

function testJsFiles() {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.name.endsWith('.js')) found.push(abs);
    }
  };
  walk(testDir);
  return found;
}

test('R-V1: no test file names the live vault (tests use makeProjectFixture)', () => {
  const self = path.join(testDir, 'architecture.test.js');
  const offenders = testJsFiles().filter((file) => {
    if (file === self) return false;
    const src = fs.readFileSync(file, 'utf8');
    // Banned strings built dynamically so this rule itself stays grep-clean.
    return src.includes('Obsi' + 'dian') || src.includes('My ' + 'Vault');
  });
  assert.deepEqual(offenders, [], `test files must not reference the live vault — use test/helpers/fixture.js: ${offenders.join(', ')}`);
});

test('R-V2: resetProjectState destroys per-project UI and invalidates the timeline mount', () => {
  const src = fs.readFileSync(path.join(testDir, '..', 'web', 'app.js'), 'utf8');
  const fnStart = src.indexOf('function resetProjectState');
  const fnEnd = src.indexOf('\n}\n', fnStart);
  assert.ok(fnStart !== -1 && fnEnd !== -1, 'could not locate resetProjectState()');
  const fn = src.slice(fnStart, fnEnd);
  assert.ok(fn.includes('destroyEditor()'), 'resetProjectState() must call destroyEditor()');
  assert.ok(fn.includes('destroyTimelineInstance()'), 'resetProjectState() must call destroyTimelineInstance()');
  assert.ok(/timelineMountId\s*\+=|timelineMountId\s*\+\+/.test(fn), 'resetProjectState() must bump timelineMountId');
  assert.ok(fn.includes('timelineReady = null'), 'resetProjectState() must clear timelineReady');
});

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

// R-S2: every joinNote call in server/ passes the line ending (third argument),
// so a manifest or note edit never rewrites CRLF bytes outside its region.
function joinNoteCallsMissingEnding() {
  const bad = [];
  for (const file of fs.readdirSync(serverDir).filter(f => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(serverDir, file), 'utf8');
    const re = /(?<!function\s)\bjoinNote\(/g;
    let m;
    while ((m = re.exec(src))) {
      let depth = 1, i = m.index + m[0].length, commas = 0;
      for (; i < src.length && depth > 0; i++) {
        const c = src[i];
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) depth--;
        else if (c === ',' && depth === 1) commas++;
      }
      if (commas < 2) bad.push(`${file}:${src.slice(0, m.index).split('\n').length}`);
    }
  }
  return bad;
}

test('R-S2: every server joinNote call passes the line ending', () => {
  assert.deepEqual(joinNoteCallsMissingEnding(), [], 'pass dominantLineEnding(text) as the third joinNote argument');
});

test('R-S4: the request guard runs before routing', () => {
  const src = fs.readFileSync(path.join(serverDir, 'index.js'), 'utf8');
  assert.match(src, /import\s*\{\s*checkRequest\s*\}\s*from\s*'\.\/request-guard\.js'/, 'index.js must import checkRequest');
  const handler = src.slice(src.indexOf('http.createServer('));
  const guardAt = handler.indexOf('checkRequest(');
  assert.ok(guardAt !== -1, 'the createServer handler must call checkRequest');
  assert.ok(guardAt < handler.indexOf('handleApi(req'), 'checkRequest must run before handleApi');
  assert.ok(guardAt < handler.indexOf('serveStatic(res'), 'checkRequest must run before serveStatic');
});
