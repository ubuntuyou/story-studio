import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import {
  resolveSafePath,
  splitFrontmatter,
  joinNote,
  readNote,
  writeNote,
  editFrontmatter,
  countWords,
  excerpt,
  resolveLink,
  buildLinkIndex,
  compile,
} from '../server/vault.js';
import { readManifest, buildProject, sceneRelPath } from '../server/project.js';

const REAL_VAULT = path.join(process.env.HOME, 'Obsidian', 'My Vault');
const REAL_PROJECT = path.join(REAL_VAULT, "Harbor's Edge");

function tempFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  fs.cpSync(REAL_PROJECT, path.join(dir, "Harbor's Edge"), { recursive: true });
  return path.join(dir, "Harbor's Edge");
}

function writeFixtureNote(dir, rel, body, frontmatter = 'synopsis: test note\nstatus: draft\n') {
  const abs = path.join(dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `---\n${frontmatter}---\n${body}`);
  return abs;
}

test('splitFrontmatter keeps raw text', () => {
  const plain = '---\nsynopsis: hello\ntags:\n  - Beats\n---\nThe body\n';
  const parts = splitFrontmatter(plain);
  assert.equal(parts.hasFrontmatter, true);
  assert.ok(parts.frontmatterText.includes('synopsis: hello'));
  assert.equal(splitFrontmatter('no frontmatter\n').hasFrontmatter, false);
});

test('joinNote is byte-identical to the source text', () => {
  const raw = '---\nsynopsis: hello world\nstory-date:\n---\nBody line one\nBody line two\n';
  const parts = splitFrontmatter(raw);
  assert.equal(joinNote(parts.frontmatterText, parts.body), raw);
});

test('resolveSafePath rejects absolute and traversal paths', () => {
  const dir = tempFixture();
  assert.throws(() => resolveSafePath(dir, '../outside.md'), /escapes/);
  assert.throws(() => resolveSafePath(dir, '/tmp/evil.md'), /absolute/);
  const abs = resolveSafePath(dir, "Beats/Dream of a River.md");
  assert.ok(abs.endsWith(path.join("Beats", "Dream of a River.md")));
});

test('resolveSafePath allows paths inside the project', () => {
  const dir = tempFixture();
  const allowed = resolveSafePath(dir, 'Characters/Kit.md');
  assert.ok(allowed.includes("Characters/Kit.md"));
});

test('countWords strips markdown syntax and counts words', () => {
  assert.equal(countWords(''), 0);
  assert.equal(countWords(), 0);
  const words = countWords('**Bold** and [[wiki link]] and [link](url) and ![img](x) and `code`');
  assert.ok(words >= 7, `expected >= 7 words, got ${words}`);
});

test('excerpt cuts at a word boundary', () => {
  const body = 'The quick brown fox jumps over the lazy dog. '.repeat(20);
  const ex = excerpt(body, 80);
  assert.ok(ex.length <= 81, ex);
  assert.match(ex, /…$/);
  assert.equal(ex.trimEnd().endsWith('…'), true);
});

test('editFrontmatter edits only the target key line', () => {
  const fm = 'cssclasses:\n  - indent\nsynopsis: old value\nrelated:\ntags:\n  - Beats\nstatus: draft\n';
  const out = editFrontmatter(fm, { status: 'wip' });
  assert.ok(out.includes('status: wip'));
  assert.ok(!out.includes('status: draft'));
  // Other lines byte-identical
  assert.ok(out.split('\n')[0] === 'cssclasses:');
  assert.ok(out.includes('synopsis: old value'));
});

test('editFrontmatter clears a value and inserts a missing key', () => {
  const fm = 'status: draft\n';
  const cleared = editFrontmatter(fm, { status: null });
  assert.ok(cleared.includes('status:'));
  assert.ok(!cleared.includes('draft'));

  const inserted = editFrontmatter('tags:\n  - Beats\n', { status: 'done' });
  assert.equal(inserted.trim().split('\n').pop(), 'status: done');
});

test('editFrontmatter refuses block scalars and multi-line values', () => {
  const block = 'synopsis: |\n  folded\n  value\n';
  assert.throws(() => editFrontmatter(block, { synopsis: 'x' }), /block/);

  const multi = 'synopsis:\n  continuation\n';
  assert.throws(() => editFrontmatter(multi,  { synopsis: 'x' }), /multi-line/);
});

test('writeNote: no-op save is byte-identical', () => {
  const dir = tempFixture();
  const abs = writeFixtureNote(dir, 'test.md', 'The body text here.\n');
  const before = fs.readFileSync(abs);
  const mtime = fs.statSync(abs).mtimeMs;
  const result = writeNote(abs, { body: 'The body text here.\n' }, mtime);
  assert.equal(result.ok, true);
  assert.equal(fs.readFileSync(abs).toString(), before.toString(), 'file must be byte-identical');
  assert.deepEqual(result, { ok: true, changed: false, wordCount: 4, wordsAdded: 0 });
});

test('writeNote: body change writes only the body', () => {
  const dir = tempFixture();
  const abs = writeFixtureNote(dir, 'test.md', 'Original body line.\n');
  const mtime = fs.statSync(abs).mtimeMs;
  const before = fs.readFileSync(abs, 'utf8');
  const result = writeNote(abs, { body: 'Rewritten body.\n' }, mtime);
  assert.equal(result.ok, true);
  const after = fs.readFileSync(abs, 'utf8');
  const parts = splitFrontmatter(after);
  assert.deepEqual(splitFrontmatter(before).frontmatterText, parts.frontmatterText);
  assert.equal(parts.body, 'Rewritten body.\n');
});

test('writeNote: frontmatter edits only the target line', () => {
  const dir = tempFixture();
  const abs = writeFixtureNote(dir, 'test.md', 'Body unchanged.\n');
  const before = fs.readFileSync(abs, 'utf8');
  const mtime = fs.statSync(abs).mtimeMs;
  const result = writeNote(abs, { status: 'in progress' }, mtime);
  assert.equal(result.ok, true);
  const after = fs.readFileSync(abs, 'utf8');
  // Only the status line changed.
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  let changedLines = 0;
  for (let i = 0; i < Math.max(beforeLines.length, afterLines.length); i++) {
    const b = beforeLines[i] || '';
    const a = afterLines[i] || '';
    if (b !== a) {
      changedLines++;
      assert.match(b, /^status:/, `unexpected changed line: ${b}`);
      assert.equal(a, 'status: in progress');
    }
  }
  assert.equal(changedLines, 1, 'exactly one line must change');
  // Body untouched
  assert.ok(after.endsWith('Body unchanged.\n'));
});

test('writeNote: stale mtime is rejected', () => {
  const dir = tempFixture();
  const abs = writeFixtureNote(dir, 'test.md', 'Body.\n');
  const badMtime = fs.statSync(abs).mtimeMs + 1; // wrong
  const result = writeNote(abs, { body: 'Another body.\n' }, badMtime);
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(abs, 'utf8'), '---\nsynopsis: test note\nstatus: draft\n---\nBody.\n');
});

test('writeNote: expected mtime must be provided', () => {
  const dir = tempFixture();
  const abs = writeFixtureNote(dir, 'test.md', 'Body.\n');
  assert.throws(() => writeNote(abs, { body: 'x\n' }), /expectedMtimeMs/);
});

test('buildLinkIndex + resolveLink resolve names case-insensitively', () => {
  const dir = tempFixture();
  const { index, ambiguous } = buildLinkIndex(dir);
  assert.ok(resolveLink("harbor's edge", { index, ambiguous }).path?.endsWith("Plot/Harbor's Edge.md") ||
    resolveLink("harbor's edge", { index, ambiguous }).ambiguous === false);
  // Dream of a River resolves
  const river = resolveLink("Dream of a River", { index, ambiguous });
  assert.ok(river.path.endsWith('Beats/Dream of a River.md'));
});

test('compile joins scenes in manifest order', () => {
  const dir = tempFixture();
  const project = buildProject(dir);
  for (const scene of project.scenes) {
    // simulate full bodies like compile needs
    scene.body = '';
  }
  const manuscript = compile(project);
  assert.ok(manuscript.includes('## Dream of a River'));
  assert.equal(manuscript.indexOf('## Lupine'), project.scenes.findIndex(s => s.title === 'Lupine') >= 0 ? manuscript.indexOf('## Lupine', manuscript.indexOf('## Dream of a River')) : -1);
});


test('readManifest accepts a fresh manifest with inline empty scenes list', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-manifest-'));
  const manifest = [
    '---',
    'longform:',
    '  format: scenes',
    '  title: "Test Project"',
    '  sceneFolder: Beats',
    '  scenes: []',
    '  ignoredFiles: []',
    '---',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'Test Project Manuscript.md'), manifest);
  const parsed = readManifest(dir);
  assert.deepEqual(parsed.scenes, []);
  assert.equal(parsed.title, 'Test Project');
});

test('readManifest rejects an inline non-empty scenes list honestly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-manifest-'));
  const manifest = [
    '---',
    'longform:',
    '  format: scenes',
    '  scenes: [Beat One]',
    '---',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'Book Manuscript.md'), manifest);
  assert.throws(() => readManifest(dir), /inline scenes list/);
});

test('readManifest accepts block-form empty scenes list (fresh scaffold)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-manifest-'));
  const manifest = [
    '---',
    'longform:',
    '  format: scenes',
    '  title: "Fresh Project"',
    '  sceneFolder: Beats',
    '  scenes:',
    '---',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'Fresh Project Manuscript.md'), manifest);
  const parsed = readManifest(dir);
  assert.deepEqual(parsed.scenes, []);
});
