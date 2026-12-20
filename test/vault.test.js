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
  writeTextAtomic,
} from '../server/vault.js';
import { readManifest, buildProject, sceneRelPath } from '../server/project.js';

import { makeProjectFixture } from './helpers/fixture.js';

function tempFixture() {
  return makeProjectFixture({ prefix: 'studio-test-' }).project;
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
  const abs = resolveSafePath(dir, "Beats/Birth of a Flame.md");
  assert.ok(abs.endsWith(path.join("Beats", "Birth of a Flame.md")));
});

test('resolveSafePath allows paths inside the project', () => {
  const dir = tempFixture();
  const allowed = resolveSafePath(dir, 'Characters/Ulf.md');
  assert.ok(allowed.includes(path.join("Characters", "Ulf.md")));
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
  assert.ok(resolveLink("winter's fire", { index, ambiguous }).path?.endsWith("Plot/Winter's Fire.md") ||
    resolveLink("winter's fire", { index, ambiguous }).ambiguous === false);
  // Birth of a Flame resolves
  const flame = resolveLink("Birth of a Flame", { index, ambiguous });
  assert.ok(flame.path.endsWith('Beats/Birth of a Flame.md'));
});

test('compile joins scenes in manifest order', () => {
  const dir = tempFixture();
  const project = buildProject(dir);
  for (const scene of project.scenes) {
    // simulate full bodies like compile needs
    scene.body = '';
  }
  const manuscript = compile(project);
  assert.ok(manuscript.includes('## Birth of a Flame'));
  assert.equal(manuscript.indexOf('## Imbolc'), project.scenes.findIndex(s => s.title === 'Imbolc') >= 0 ? manuscript.indexOf('## Imbolc', manuscript.indexOf('## Birth of a Flame')) : -1);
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

// ---------------- Review-hardening tests: frontmatter integrity (H1–H5) ----------------

// R-H1: every scalar edit entry point refuses synopsis/status values with line breaks.
test('R-H1: editFrontmatter refuses newlines in scalar values', () => {
  for (const v of ['a\nb', 'a\rb', 'a\r\nb']) {
    assert.throws(() => editFrontmatter('synopsis: old\n', { synopsis: v }), (err) => {
      assert.equal(err.reason, 'invalid-value');
      return true;
    });
  }
  assert.throws(() => editFrontmatter('status: old\n', { status: 'x\ny' }), /line breaks/);
});

test('R-H1: writeNote refuses newlines and changes zero bytes', () => {
  const dir = tempFixture();
  const abs = writeFixtureNote(dir, 'test.md', 'Body.\n');
  const before = fs.readFileSync(abs);
  const mtime = fs.statSync(abs).mtimeMs;
  assert.throws(() => writeNote(abs, { synopsis: 'a\nb' }, mtime), /line breaks/);
  assert.throws(() => writeNote(abs, { status: 'a\r\nb' }, mtime), /line breaks/);
  assert.equal(fs.readFileSync(abs).toString(), before.toString());
});

// R-H2/H3 round-trip table: a save with body changed and synopsis/status
// equal to the parsed values leaves the frontmatter bytes identical.
const ROUNDTRIP_FIXTURES = [
  { name: 'LF', frontmatter: 'synopsis: Hello world\nstatus: draft\n' },
  { name: 'CRLF', frontmatter: 'synopsis: Hello world\r\nstatus: draft\r\n' },
  { name: 'single-quoted with internal quote', frontmatter: "synopsis: 'He said ''no'''\nstatus: draft\n" },
  { name: 'double-quoted with escapes', frontmatter: 'synopsis: "He said \\"no\\" \\\\ end"\nstatus: draft\n' },
  { name: 'bare', frontmatter: 'synopsis: Hello without quotes\nstatus: draft\n' },
  { name: 'block scalar', frontmatter: 'synopsis: |\n  line one\n  line two\nstatus: draft\n' },
  { name: 'missing synopsis key', frontmatter: 'status: draft\n' },
];

for (const fixture of ROUNDTRIP_FIXTURES) {
  test(`R-H2/H3 round-trip: ${fixture.name}`, () => {
    const dir = tempFixture();
    const abs = path.join(dir, 'test.md');
    const body = fixture.name === 'CRLF' ? 'Body line one\r\nBody line two\r\n' : 'Body\n';
    const fm = fixture.frontmatter;
    fs.writeFileSync(abs, `---\n${fm}---\n${body}`);
    const before = fs.readFileSync(abs);
    const mtime = fs.statSync(abs).mtimeMs;
    const note = readNote(abs);
    const newBody = body.endsWith('\n') ? body + 'New line.\n' : body + '\nNew line.\n';
    const result = writeNote(abs, { body: newBody, synopsis: note.frontmatter.synopsis, status: note.frontmatter.status }, mtime);
    assert.equal(result.ok, true, fixture.name);
    const after = fs.readFileSync(abs, 'utf8');
    const { frontmatterText: afterFm } = splitFrontmatter(after);
    // Raw frontmatter bytes — including line endings — must be identical.
    assert.equal(afterFm, (fm.replace(/\r?\n$/, '')), fixture.name);
    // Body must have changed (the save happened) while frontmatter bytes did not.
    assert.notEqual(after, before.toString(), fixture.name);
  });
}

// H3: an edited synopsis in CRLF frontmatter keeps CRLF on every line.
test('H3: edited synopsis in CRLF frontmatter keeps \\r\\n line endings', () => {
  const dir = tempFixture();
  const abs = path.join(dir, 'test.md');
  fs.writeFileSync(abs, '---\r\nsynopsis: old\r\nstatus: draft\r\n---\r\nBody\r\n');
  const mtime = fs.statSync(abs).mtimeMs;
  const result = writeNote(abs, { synopsis: 'new' }, mtime);
  assert.equal(result.ok, true);
  const text = fs.readFileSync(abs, 'utf8');
  assert.equal(text, '---\r\nsynopsis: new\r\nstatus: draft\r\n---\r\nBody\r\n');
});

// H2 concrete: five body-only saves leave the quotation line byte-identical.
test('H2: five unchanged saves leave synopsis bytes untouched', () => {
  const dir = tempFixture();
  const abs = path.join(dir, 'test.md');
  fs.writeFileSync(abs, '---\nsynopsis: "He said \\"no\\""\nstatus: draft\n---\nBody\n');
  const mtime0 = fs.statSync(abs).mtimeMs;
  const before = fs.readFileSync(abs);
  const note = readNote(abs);
  for (let i = 0; i < 5; i++) {
    const beforeI = fs.statSync(abs).mtimeMs;
    const result = writeNote(abs, { body: 'Body\n', synopsis: note.frontmatter.synopsis, status: note.frontmatter.status }, beforeI);
    assert.equal(result.ok, true);
  }
  assert.equal(fs.readFileSync(abs).toString(), before.toString());
});

// H4: a block synopsis does not block a body-only save; editing it refuses honestly.
test('H4: block synopsis allows body-only save; editing the field returns 400-like error', () => {
  const dir = tempFixture();
  const abs = path.join(dir, 'test.md');
  fs.writeFileSync(abs, '---\nsynopsis: |\n  folded line one\n  folded line two\nstatus: draft\n---\nBody\n');
  const before = fs.readFileSync(abs);
  const mtime = fs.statSync(abs).mtimeMs;
  const note = readNote(abs);
  const result = writeNote(abs, { body: 'Rewritten body\n' }, mtime);
  assert.equal(result.ok, true);
  assert.equal(note.blockKeys.includes('synopsis'), true);
  const afterBody = fs.readFileSync(abs, 'utf8');
  assert.ok(afterBody.includes('Rewritten body'));
  assert.ok(afterBody.includes('synopsis: |'), 'frontmatter bytes unchanged');

  const mtimeAfter = fs.statSync(abs).mtimeMs;
  assert.throws(() => writeNote(abs, { synopsis: 'new synopsis' }, mtimeAfter), /synopsis/);
  assert.equal(fs.readFileSync(abs).toString(), afterBody.toString(), 'zero bytes changed after refused edit');
});

// H5: readNote reports the new text and mtime together after an atomic rename write.
test('H5: readNote after atomic rename write returns matching text and mtime', () => {
  const dir = tempFixture();
  const abs = writeFixtureNote(dir, 'test.md', 'Original body\n');
  const before = readNote(abs);
  // Simulate an external atomic rename write by another process.
  const tmp = path.join(dir, `.tmp-${path.basename(abs)}.${process.pid}`);
  fs.writeFileSync(tmp, '---\nsynopsis: test note\nstatus: draft\n---\nRewritten body\n');
  fs.renameSync(tmp, abs);
  const after = readNote(abs);
  assert.equal(after.body, 'Rewritten body\n');
  assert.equal(after.mtimeMs, fs.statSync(abs).mtimeMs);
  assert.ok(after.mtimeMs >= before.mtimeMs);
});

test('writeTextAtomic onto a non-empty directory throws and leaves no temp file', () => {
  const dir = tempFixture();
  const target = path.join(dir, 'Blocked.md');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'keep.txt'), 'x');
  assert.throws(() => writeTextAtomic(target, 'new text'));
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('.tmp-')), []);
});

test('writeTextAtomic removes its temp file when the rename fails, and temp names differ', () => {
  const dir = tempFixture();
  const target = path.join(dir, 'Rename Fail.md');
  fs.writeFileSync(target, 'old');
  const realRename = fs.renameSync;
  const seen = [];
  fs.renameSync = (from) => {
    seen.push(path.basename(from));
    throw Object.assign(new Error('boom'), { code: 'EIO' });
  };
  try {
    assert.throws(() => writeTextAtomic(target, 'new one'), /boom/);
    assert.throws(() => writeTextAtomic(target, 'new two'), /boom/);
  } finally { fs.renameSync = realRename; }
  assert.equal(seen.length, 2);
  assert.notEqual(seen[0], seen[1]);
  for (const n of seen) assert.match(n, /^\.tmp-Rename Fail\.md\.\d+\.[0-9a-f]+$/);
  assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('.tmp-')), []);
  assert.equal(fs.readFileSync(target, 'utf8'), 'old');
});
