import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Deterministic synthetic project fixture for tests (review V1).
 *
 * Writes a Harbor's Edge-shaped project into a fresh mkdtempSync folder:
 * invented file names, real frontmatter keys, filler bodies only. No test reads
 * the live vault. Bodies are neutral `word` filler with the structural
 * `cssclasses: [indent]` frontmatter and `[[Harbor's Edge]]` day marker.
 *
 * Shape: 7 scenes in Beats/ in manifest order; only Dream of a River has a
 * `synopsis:`; no scene has `status:`. Compass carries an empty
 * `characters:` block so the characters PUT has an editable block.
 * Plot/Harbor's Edge.md and Characters/Kit.md exist.
 *
 * Returns { root, project, cleanup } — root is the temp vault folder,
 * project is <root>/Harbor's Edge. cleanup() removes root recursively.
 */
export function makeProjectFixture({ prefix = 'studio-fixture-' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const project = path.join(root, "Harbor's Edge");
  const write = (rel, text) => {
    const abs = path.join(project, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
  };

  const scenes = [
    'Dream of a River',
    'Lupine',
    'Compass',
    'The Mill',
    'Past the Ridge',
    'Intersections',
    'Vál de sÓl',
  ];
  const body = '[[Harbor\'s Edge]]\n\nword word word word word word word word.\n';
  write("Harbor's Edge Manuscript.md", [
    '---',
    'longform:',
    '  format: scenes',
    '  title: "Harbor\'s Edge"',
    '  sceneFolder: Beats',
    '  scenes:',
    ...scenes.map((s) => `    - ${s}`),
    '  ignoredFiles: []',
    '---',
    '',
    '# Harbor\'s Edge',
    '',
  ].join('\n'));

  for (const title of scenes) {
    const fm = ['---', 'cssclasses:', '  - indent'];
    if (title === 'Dream of a River') fm.push('synopsis: A fixture synopsis.');
    fm.push('tags:', '  - Beats');
    if (title === 'Compass') fm.push('characters:');
    fm.push('---', '');
    write(path.join('Beats', `${title}.md`), fm.join('\n') + '\n' + body);
  }
  write(path.join('Plot', "Harbor's Edge.md"), '---\ntags: [Plot]\n---\n\nword word word.\n');
  write(path.join('Characters', 'Kit.md'), '---\ntags: [Character]\n---\n\nword word word.\n');

  return {
    root,
    project,
    cleanup() { fs.rmSync(root, { recursive: true, force: true }); },
  };
}
