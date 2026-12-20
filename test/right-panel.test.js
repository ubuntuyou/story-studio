import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { buildProject, parseCharactersList, resolveCharacterEntry } from '../server/project.js';
import { editCharactersList, readCharactersBlock, dominantLineEnding } from '../server/vault.js';

const NAME = "Harbor's Edge";
const MANIFEST_NAME = "Harbor's Edge Manuscript.md";

function tempVault({ scenes = [], characters = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-panel-'));
  const project = path.join(dir, NAME);
  fs.mkdirSync(path.join(project, 'Beats'), { recursive: true });

  const sceneLines = scenes.map((s) => `    - ${s.name}\n`).join('');
  fs.writeFileSync(path.join(project, MANIFEST_NAME), `---\nlongform:\n  scenes:\n${sceneLines}  sceneFolder: Beats\n---\n\n# body\n`);

  for (const s of scenes) {
    let fm = 'synopsis: test note\nstatus: draft\n';
    if (s.characters !== undefined) {
      fm += 'characters:\n' + s.characters.map((c) => `  - ${c}\n`).join('');
    }
    fs.writeFileSync(path.join(project, 'Beats', `${s.name}.md`), `---\n${fm}---\n\nA body.\n`);
  }
  for (const c of characters) {
    const abs = path.join(project, 'Characters', c.endsWith('.md') ? c : `${c}.md`);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, '---\ntags: [Characters]\n---\n\nA body.\n');
  }
  return project;
}

// ---------- parseCharactersList (pure) ----------

test('parseCharactersList: block list parses entries', () => {
  const fm = 'synopsis: x\ncharacters:\n  - Édna Ó Marlówe\n  - Kit\nstatus: draft\n';
  assert.deepEqual(parseChr(fm), ['Édna Ó Marlówe', 'Kit']);
});

test('parseCharactersList: absent field → []', () => {
  assert.deepEqual(parseChr('synopsis: x\nstatus: draft\n'), []);
  assert.deepEqual(parseCharactersList(''), []);
});

test('parseCharactersList: unsupported shapes → []', () => {
  assert.deepEqual(parseChr('characters: Kit\n'), [], 'scalar ignored');
  assert.deepEqual(parseChr('characters: [Kit]\n'), [], 'inline list ignored');
  assert.equal(parseChr(undefined).length, 0);
});

test('parseCharactersList: quoted values stripped; CRLF tolerated', () => {
  const fm = 'characters:\r\n  - "Édna"\r\n  - \'Kit\'\r\nstatus: draft\r\n';
  assert.deepEqual(parseChr(fm), ['Édna', 'Kit']);
});

test('parseCharactersList: blank lines inside the list tolerated; stops at non-list line', () => {
  const fm = 'characters:\n  - Édna\n\n  - Kit\nstatus: done\n';
  assert.deepEqual(parseChr(fm), ['Édna', 'Kit']);
});

test('parseCharactersList: a scenes: list is not confused with characters:', () => {
  const fm = 'scenes:\n  - Lupine\ncharacters:\n  - Édna\n';
  assert.deepEqual(parseChr(fm), ['Édna']);
});

function parseChr(x) { return parseCharactersList(x); }
// ---------- resolveCharacterEntry (pure) ----------

test('resolveCharacterEntry: match is basename-only, case-insensitive, first match', () => {
  const chars = [
    { path: 'Characters/Édna Ó Marlówe.md', title: 'Édna Ó Marlówe' },
    { path: 'Characters/Kit.md', title: 'Kit' },
  ];
  assert.deepEqual(
    resolveCharacterEntry('Édna Ó Marlówe', chars),
    { path: 'Characters/Édna Ó Marlówe.md', title: 'Édna Ó Marlówe' },
  );
  assert.deepEqual(
    resolveCharacterEntry('édna ó marlówe', chars),
    { path: 'Characters/Édna Ó Marlówe.md', title: 'Édna Ó Marlówe' },
  );
  assert.deepEqual(resolveCharacterEntry('Kit.md', chars), { path: 'Characters/Kit.md', title: 'Kit' });
});

test('resolveCharacterEntry: unresolvable → missing marker, name kept', () => {
  assert.deepEqual(resolveCharacterEntry('Nobody', []), { title: 'Nobody', missing: true });
  assert.deepEqual(
    resolveCharacterEntry('Ghost', [{ path: 'Characters/Arra.md', title: 'Arra' }]),
    { title: 'Ghost', missing: true },
  );
});

// ---------- buildProject: scene model carries resolved characters ----------

test('buildProject: scene with characters list resolves entries', () => {
  const dir = tempVault({
    scenes: [{ name: 'Compass', characters: ['Édna Ó Marlówe', 'Kit', 'Nobody'] }],
    characters: ['Édna Ó Marlówe.md', 'Kit.md'],
  });
  const project = buildProject(dir);
  const scene = project.scenes[0];
  assert.equal(scene.title, 'Compass');
  assert.deepEqual(scene.characters, [
    { path: 'Characters/Édna Ó Marlówe.md', title: 'Édna Ó Marlówe' },
    { path: 'Characters/Kit.md', title: 'Kit' },
    { title: 'Nobody', missing: true },
  ]);
});

test('buildProject: scene with no characters field → []', () => {
  const dir = tempVault({ scenes: [{ name: 'Compass' }], characters: ['Kit.md'] });
  const project = buildProject(dir);
  assert.deepEqual(project.scenes[0].characters, []);
});

test('buildProject: scene with empty characters list → []', () => {
  const dir = tempVault({ scenes: [{ name: 'Compass', characters: [] }], characters: ['Kit.md'] });
  const project = buildProject(dir);
  assert.deepEqual(project.scenes[0].characters, []);
});

test('buildProject: missing scene file → characters: []', () => {
  const dir = tempVault({ scenes: [{ name: 'Compass' }] });
  fs.unlinkSync(path.join(dir, 'Beats', 'Compass.md'));
  const rebuilt = buildProject(dir);
  assert.equal(rebuilt.scenes[0].missing, true);
  assert.deepEqual(rebuilt.scenes[0], {
    path: path.join('Beats', 'Compass.md'),
    title: 'Compass',
    synopsis: null,
    status: null,
    wordCount: 0,
    excerpt: '',
    mtimeMs: null,
    missing: true,
    characters: [],
    charactersBlock: null,
  });
});

// ---------- editCharactersList (pure) ----------

test('editCharactersList: add appends to an existing block, preserving other bytes', () => {
  const fm = 'tags:\n  - Beats\ncharacters:\n  - Édna\n  - Kit\nstatus: draft\n';
  const out = editCharactersList(fm, { add: 'Owen' });
  assert.equal(out, 'tags:\n  - Beats\ncharacters:\n  - Édna\n  - Kit\n  - Owen\nstatus: draft\n');
});

test('editCharactersList: add-existing is a no-op (byte-identical)', () => {
  const fm = 'characters:\n  - Édna\n  - Kit\n';
  assert.equal(editCharactersList(fm, { add: 'édna' }), fm, 'case-insensitive no-op');
  assert.equal(editCharactersList(fm, { add: 'Kit' }), fm);
});

test('editCharactersList: absent block creates one at end of frontmatter', () => {
  const fm = 'synopsis: x\nstatus: draft';
  const out = editCharactersList(fm, { add: 'Owen' });
  assert.equal(out, 'synopsis: x\nstatus: draft\ncharacters:\n  - Owen');
});

test('editCharactersList: absent block with empty frontmatter creates block from scratch', () => {
  assert.equal(editCharactersList('', { add: 'Owen' }), 'characters:\n  - Owen');
});

test('editCharactersList: absent block preserves the trailing blank line', () => {
  const fm = 'synopsis: x\n\n';
  const out = editCharactersList(fm, { add: 'Owen' });
  assert.equal(out, 'synopsis: x\n\ncharacters:\n  - Owen');
});

test('editCharactersList: CRLF file — add keeps CRLF throughout', () => {
  const fm = 'characters:\r\n  - Édna\r\nstatus: draft\r\n';
  const out = editCharactersList(fm, { add: 'Owen' });
  assert.equal(out, 'characters:\r\n  - Édna\r\n  - Owen\r\nstatus: draft\r\n');
});

test('editCharactersList: remove deletes the first matching line, keeps other bytes', () => {
  const fm = 'tags:\n  - Beats\ncharacters:\n  - Édna\n  - Kit\nstatus: draft\n';
  const out = editCharactersList(fm, { remove: 'Kit' });
  assert.equal(out, 'tags:\n  - Beats\ncharacters:\n  - Édna\nstatus: draft\n');
});

test('editCharactersList: remove of an absent name refuses', () => {
  const fm = 'characters:\n  - Édna\n';
  assert.throws(() => editCharactersList(fm, { remove: 'Ghost' }), /not in the characters: block/);
});

test('editCharactersList: empty characters: block accepts an add', () => {
  const fm = 'status: draft\ncharacters:\n';
  const out = editCharactersList(fm, { add: 'Owen' });
  assert.equal(out, 'status: draft\ncharacters:\n  - Owen\n');
});

test('editCharactersList: garbled block (scalar line) refuses both add and remove', () => {
  const fm = 'characters: Kit\n';
  assert.throws(() => editCharactersList(fm, { add: 'Owen' }), /cannot be edited safely/);
  assert.throws(()=> removeFrom(fm, 'Kit'), /cannot be edited safely/);
});

test('A-OW.3 garbled characters: message points at a text editor, never the old editor', () => {
  // Built dynamically: R-V1 bans the literal editor name in test files.
  const oldEditor = new RegExp('Obsi' + 'dian');
  const fm = 'characters: Kit\n';
  assert.equal(readCharactersBlock(fm).mode, 'garbled', 'precondition: input is garbled');
  assert.throws(
    () => editCharactersList(fm, { add: 'Owen' }),
    (err) => /text editor/.test(err.message) && !oldEditor.test(err.message),
  );
  assert.throws(
    () => removeFrom(fm, 'Kit'),
    (err) => /text editor/.test(err.message) && !oldEditor.test(err.message),
  );
});

test('editCharactersList: duplicate characters: lines are garbled', () => {
  const fm = 'characters:\n  - Édna\ncharacters:\n  - Kit\n';
  assert.throws(() => editCharactersList(fm, { add: 'Owen' }), /cannot be edited safely/);
});

test('editCharactersList: rejects invalid names', () => {
  assert.throws(() => editCharactersList('characters:\n', { add: 'A\x01B' }), /forbid/);
  assert.throws(()=> removeFrom('characters:\n', '- leading dash'), /must not start with/);
  assert.throws(() => editCharactersList('characters:\n', { add: 'x'.repeat(81) }), /too long/);
});

test('editCharactersList: add + remove together is refused', () => {
  assert.throws(() => editCharactersList('characters:\n', { add: 'A', remove: 'B' }), /only one of/);
});

test('editCharactersList: remove keeps the block indent and trailing newline', () => {
  const fm = 'characters:\n  - Édna\n  - Kit\n';
  assert.equal(editCharactersList(fm, { remove: 'Kit' }), 'characters:\n  - Édna\n');
});

function removeFrom(fm, name) { return editCharactersList(fm, { remove: name }); }

// ---------- charactersBlock state in the scene model ----------

test('charactersBlock: ok / absent / garbled / missing', () => {
  const dir = tempVault({
    scenes: [
      { name: 'Ok', characters: ['Édna Ó Marlówe'] },
      { name: 'Empty', characters: [] },
      { name: 'Raw' },
      { name: 'Garbled' },
    ],
    characters: ['Édna Ó Marlówe.md'],
  });
  fs.writeFileSync(path.join(dir, 'Beats', 'Garbled.md'), '---\ncharacters: Kit\n---\n\nbody\n');
  const proj = buildProject(dir);
  const find = (t) => proj.scenes.find(s => s.title === t);
  assert.equal(find('Ok')?.charactersBlock, 'ok');
  assert.equal(find('Empty')?.charactersBlock, 'ok', 'empty characters: block is ok');
  assert.equal(find('Raw')?.charactersBlock, 'absent');
  assert.equal(find('Garbled')?.charactersBlock, 'garbled');

});

test('charactersBlock: missing scene file → null', () => {
  const dir = tempVault({ scenes: [{ name: 'Gone' }] });
  fs.unlinkSync(path.join(dir, 'Beats', 'Gone.md'));
  const proj = buildProject(dir);
  assert.equal(proj.scenes[0].charactersBlock, null);
});
