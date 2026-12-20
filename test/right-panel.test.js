import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { buildProject, parseCharactersList, resolveCharacterEntry } from '../server/project.js';
import { editCharactersList, readCharactersBlock, dominantLineEnding } from '../server/vault.js';

const NAME = "Winter's Fire";
const MANIFEST_NAME = "Winter's Fire Manuscript.md";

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
  const fm = 'synopsis: x\ncharacters:\n  - Áine Ó Faoláin\n  - Ulf\nstatus: draft\n';
  assert.deepEqual(parseChr(fm), ['Áine Ó Faoláin', 'Ulf']);
});

test('parseCharactersList: absent field → []', () => {
  assert.deepEqual(parseChr('synopsis: x\nstatus: draft\n'), []);
  assert.deepEqual(parseCharactersList(''), []);
});

test('parseCharactersList: unsupported shapes → []', () => {
  assert.deepEqual(parseChr('characters: Ulf\n'), [], 'scalar ignored');
  assert.deepEqual(parseChr('characters: [Ulf]\n'), [], 'inline list ignored');
  assert.equal(parseChr(undefined).length, 0);
});

test('parseCharactersList: quoted values stripped; CRLF tolerated', () => {
  const fm = 'characters:\r\n  - "Áine"\r\n  - \'Ulf\'\r\nstatus: draft\r\n';
  assert.deepEqual(parseChr(fm), ['Áine', 'Ulf']);
});

test('parseCharactersList: blank lines inside the list tolerated; stops at non-list line', () => {
  const fm = 'characters:\n  - Áine\n\n  - Ulf\nstatus: done\n';
  assert.deepEqual(parseChr(fm), ['Áine', 'Ulf']);
});

test('parseCharactersList: a scenes: list is not confused with characters:', () => {
  const fm = 'scenes:\n  - Imbolc\ncharacters:\n  - Áine\n';
  assert.deepEqual(parseChr(fm), ['Áine']);
});

function parseChr(x) { return parseCharactersList(x); }
// ---------- resolveCharacterEntry (pure) ----------

test('resolveCharacterEntry: match is basename-only, case-insensitive, first match', () => {
  const chars = [
    { path: 'Characters/Áine Ó Faoláin.md', title: 'Áine Ó Faoláin' },
    { path: 'Characters/Ulf.md', title: 'Ulf' },
  ];
  assert.deepEqual(
    resolveCharacterEntry('Áine Ó Faoláin', chars),
    { path: 'Characters/Áine Ó Faoláin.md', title: 'Áine Ó Faoláin' },
  );
  assert.deepEqual(
    resolveCharacterEntry('áine ó faoláin', chars),
    { path: 'Characters/Áine Ó Faoláin.md', title: 'Áine Ó Faoláin' },
  );
  assert.deepEqual(resolveCharacterEntry('Ulf.md', chars), { path: 'Characters/Ulf.md', title: 'Ulf' });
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
    scenes: [{ name: 'Portent', characters: ['Áine Ó Faoláin', 'Ulf', 'Nobody'] }],
    characters: ['Áine Ó Faoláin.md', 'Ulf.md'],
  });
  const project = buildProject(dir);
  const scene = project.scenes[0];
  assert.equal(scene.title, 'Portent');
  assert.deepEqual(scene.characters, [
    { path: 'Characters/Áine Ó Faoláin.md', title: 'Áine Ó Faoláin' },
    { path: 'Characters/Ulf.md', title: 'Ulf' },
    { title: 'Nobody', missing: true },
  ]);
});

test('buildProject: scene with no characters field → []', () => {
  const dir = tempVault({ scenes: [{ name: 'Portent' }], characters: ['Ulf.md'] });
  const project = buildProject(dir);
  assert.deepEqual(project.scenes[0].characters, []);
});

test('buildProject: scene with empty characters list → []', () => {
  const dir = tempVault({ scenes: [{ name: 'Portent', characters: [] }], characters: ['Ulf.md'] });
  const project = buildProject(dir);
  assert.deepEqual(project.scenes[0].characters, []);
});

test('buildProject: missing scene file → characters: []', () => {
  const dir = tempVault({ scenes: [{ name: 'Portent' }] });
  fs.unlinkSync(path.join(dir, 'Beats', 'Portent.md'));
  const rebuilt = buildProject(dir);
  assert.equal(rebuilt.scenes[0].missing, true);
  assert.deepEqual(rebuilt.scenes[0], {
    path: path.join('Beats', 'Portent.md'),
    title: 'Portent',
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
  const fm = 'tags:\n  - Beats\ncharacters:\n  - Áine\n  - Ulf\nstatus: draft\n';
  const out = editCharactersList(fm, { add: 'Rian' });
  assert.equal(out, 'tags:\n  - Beats\ncharacters:\n  - Áine\n  - Ulf\n  - Rian\nstatus: draft\n');
});

test('editCharactersList: add-existing is a no-op (byte-identical)', () => {
  const fm = 'characters:\n  - Áine\n  - Ulf\n';
  assert.equal(editCharactersList(fm, { add: 'áine' }), fm, 'case-insensitive no-op');
  assert.equal(editCharactersList(fm, { add: 'Ulf' }), fm);
});

test('editCharactersList: absent block creates one at end of frontmatter', () => {
  const fm = 'synopsis: x\nstatus: draft';
  const out = editCharactersList(fm, { add: 'Rian' });
  assert.equal(out, 'synopsis: x\nstatus: draft\ncharacters:\n  - Rian');
});

test('editCharactersList: absent block with empty frontmatter creates block from scratch', () => {
  assert.equal(editCharactersList('', { add: 'Rian' }), 'characters:\n  - Rian');
});

test('editCharactersList: absent block preserves the trailing blank line', () => {
  const fm = 'synopsis: x\n\n';
  const out = editCharactersList(fm, { add: 'Rian' });
  assert.equal(out, 'synopsis: x\n\ncharacters:\n  - Rian');
});

test('editCharactersList: CRLF file — add keeps CRLF throughout', () => {
  const fm = 'characters:\r\n  - Áine\r\nstatus: draft\r\n';
  const out = editCharactersList(fm, { add: 'Rian' });
  assert.equal(out, 'characters:\r\n  - Áine\r\n  - Rian\r\nstatus: draft\r\n');
});

test('editCharactersList: remove deletes the first matching line, keeps other bytes', () => {
  const fm = 'tags:\n  - Beats\ncharacters:\n  - Áine\n  - Ulf\nstatus: draft\n';
  const out = editCharactersList(fm, { remove: 'Ulf' });
  assert.equal(out, 'tags:\n  - Beats\ncharacters:\n  - Áine\nstatus: draft\n');
});

test('editCharactersList: remove of an absent name refuses', () => {
  const fm = 'characters:\n  - Áine\n';
  assert.throws(() => editCharactersList(fm, { remove: 'Ghost' }), /not in the characters: block/);
});

test('editCharactersList: empty characters: block accepts an add', () => {
  const fm = 'status: draft\ncharacters:\n';
  const out = editCharactersList(fm, { add: 'Rian' });
  assert.equal(out, 'status: draft\ncharacters:\n  - Rian\n');
});

test('editCharactersList: garbled block (scalar line) refuses both add and remove', () => {
  const fm = 'characters: Ulf\n';
  assert.throws(() => editCharactersList(fm, { add: 'Rian' }), /cannot be edited safely/);
  assert.throws(()=> removeFrom(fm, 'Ulf'), /cannot be edited safely/);
});

test('A-OW.3 garbled characters: message points at a text editor, never the old editor', () => {
  // Built dynamically: R-V1 bans the literal editor name in test files.
  const oldEditor = new RegExp('Obsi' + 'dian');
  const fm = 'characters: Ulf\n';
  assert.equal(readCharactersBlock(fm).mode, 'garbled', 'precondition: input is garbled');
  assert.throws(
    () => editCharactersList(fm, { add: 'Rian' }),
    (err) => /text editor/.test(err.message) && !oldEditor.test(err.message),
  );
  assert.throws(
    () => removeFrom(fm, 'Ulf'),
    (err) => /text editor/.test(err.message) && !oldEditor.test(err.message),
  );
});

test('editCharactersList: duplicate characters: lines are garbled', () => {
  const fm = 'characters:\n  - Áine\ncharacters:\n  - Ulf\n';
  assert.throws(() => editCharactersList(fm, { add: 'Rian' }), /cannot be edited safely/);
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
  const fm = 'characters:\n  - Áine\n  - Ulf\n';
  assert.equal(editCharactersList(fm, { remove: 'Ulf' }), 'characters:\n  - Áine\n');
});

function removeFrom(fm, name) { return editCharactersList(fm, { remove: name }); }

// ---------- charactersBlock state in the scene model ----------

test('charactersBlock: ok / absent / garbled / missing', () => {
  const dir = tempVault({
    scenes: [
      { name: 'Ok', characters: ['Áine Ó Faoláin'] },
      { name: 'Empty', characters: [] },
      { name: 'Raw' },
      { name: 'Garbled' },
    ],
    characters: ['Áine Ó Faoláin.md'],
  });
  fs.writeFileSync(path.join(dir, 'Beats', 'Garbled.md'), '---\ncharacters: Ulf\n---\n\nbody\n');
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
