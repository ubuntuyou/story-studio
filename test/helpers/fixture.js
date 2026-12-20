import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Deterministic synthetic project fixture for tests (review V1).
 *
 * Writes a Winter's Fire-shaped project into a fresh mkdtempSync folder:
 * real file names and frontmatter keys, filler bodies only. No test reads
 * the live vault. Bodies are neutral `word` filler with the structural
 * `cssclasses: [indent]` frontmatter and `[[Winter's Fire]]` day marker.
 *
 * Shape: 7 scenes in Beats/ in manifest order; only Birth of a Flame has a
 * `synopsis:`; no scene has `status:`. Portent carries an empty
 * `characters:` block so the characters PUT has an editable block.
 * Plot/Winter's Fire.md and Characters/Ulf.md exist.
 *
 * Returns { root, project, cleanup } — root is the temp vault folder,
 * project is <root>/Winter's Fire. cleanup() removes root recursively.
 */
export function makeProjectFixture({ prefix = 'studio-fixture-' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const project = path.join(root, "Winter's Fire");
  const write = (rel, text) => {
    const abs = path.join(project, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  };

  const scenes = [
    'Birth of a Flame',
    'Imbolc',
    'Portent',
    'The Hunt',
    'Into the Storm',
    'Confrontation',
    'Tír na nÓg',
  ];
  const body = '[[Winter\'s Fire]]\n\nword word word word word word word word.\n';
  write("Winter's Fire Manuscript.md", [
    '---',
    'longform:',
    '  format: scenes',
    '  title: "Winter\'s Fire"',
    '  sceneFolder: Beats',
    '  scenes:',
    ...scenes.map((s) => `    - ${s}`),
    '  ignoredFiles: []',
    '---',
    '',
    '# Winter\'s Fire',
    '',
  ].join('\n'));

  for (const title of scenes) {
    const fm = ['---', 'cssclasses:', '  - indent'];
    if (title === 'Birth of a Flame') fm.push('synopsis: A fixture synopsis.');
    fm.push('tags:', '  - Beats');
    if (title === 'Portent') fm.push('characters:');
    fm.push('---', '');
    write(path.join('Beats', `${title}.md`), fm.join('\n') + '\n' + body);
  }
  write(path.join('Plot', "Winter's Fire.md"), '---\ntags: [Plot]\n---\n\nword word word.\n');
  write(path.join('Characters', 'Ulf.md'), '---\ntags: [Character]\n---\n\nword word word.\n');

  return {
    root,
    project,
    cleanup() { fs.rmSync(root, { recursive: true, force: true }); },
  };
}
