import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveContinuityIndex } from '../web/continuity.js';

function scene(path, title, entries) {
  return { path, title, characters: entries };
}

test('counts scenes per character, in manifest order', () => {
  const project = {
    characters: [
      { path: 'Characters/Áine Ó Faoláin.md', title: 'Áine Ó Faoláin' },
      { path: 'Characters/Ulf.md', title: 'Ulf' },
    ],
    scenes: [
      scene('Beats/First.md', 'First', [{ path: 'Characters/Áine Ó Faoláin.md', title: 'Áine Ó Faoláin' }]),
      scene('Beats/Second.md', 'Second', [
        { path: 'Characters/Ulf.md', title: 'Ulf' },
        { path: 'Characters/Áine Ó Faoláin.md', title: 'Áine Ó Faoláin' },
      ]),
      scene('Beats/Third.md', 'Third', [{ path: 'Characters/Ulf.md', title: 'Ulf' }]),
    ],
  };
  const index = deriveContinuityIndex(project);
  assert.equal(index.length, 2);
  const [aine, ulf] = index;
  assert.equal(aine.sceneCount, 2);
  assert.deepEqual(aine.scenesUsed.map((s) => s.title), ['First', 'Second']);
  assert.equal(ulf.sceneCount, 2);
  assert.deepEqual(ulf.scenesUsed.map((s) => s.title), ['Second', 'Third']);
  assert.equal(aine.totalScenes, 3);
});

test('zero-scene characters are present and honest, never dropped', () => {
  const project = {
    characters: [
      { path: 'Characters/Áine.md', title: 'Áine' },
      { path: 'Characters/Nobody.md', title: 'Nobody' },
    ],
    scenes: [
      scene('Beats/First.md', 'First', [{ path: 'Characters/Áine.md', title: 'Áine' }]),
    ],
  };
  const index = deriveContinuityIndex(project);
  assert.equal(index.length, 2);
  const nobody = index.find((r) => r.title === 'Nobody');
  assert.equal(nobody.sceneCount, 0);
  assert.deepEqual(nobody.scenesUsed, []);
  assert.equal(nobody.totalScenes, 1);
});

test('a scene listing the same character twice counts once', () => {
  const project = {
    characters: [{ path: 'Characters/Ulf.md', title: 'Ulf' }],
    scenes: [
      scene('Beats/First.md', 'First', [
        { path: 'Characters/Ulf.md', title: 'Ulf' },
        { path: 'Characters/Ulf.md', title: 'Ulf' },
      ]),
    ],
  };
  const [row] = deriveContinuityIndex(project);
  assert.equal(row.sceneCount, 1);
  assert.deepEqual(row.scenesUsed.map((s) => s.title), ['First']);
});

test('missing scenes count toward totals and carry the missing flag', () => {
  const project = {
    characters: [{ path: 'Characters/Áine.md', title: 'Áine' }],
    scenes: [
      { path: 'Beats/First.md', title: 'First', missing: true, characters: [] },
      scene('Beats/Second.md', 'Second', [{ path: 'Characters/Áine.md', title: 'Áine' }]),
    ],
  };
  const [row] = deriveContinuityIndex(project);
  assert.equal(row.totalScenes, 2);
  assert.equal(row.sceneCount, 1);
  assert.deepEqual(row.scenesUsed, [{ path: 'Beats/Second.md', title: 'Second', missing: false }]);
});

test('missing entries (raw names with no note) never claim a note', () => {
  const project = {
    characters: [{ path: 'Characters/Áine.md', title: 'Áine' }],
    scenes: [
      scene('Beats/First.md', 'First', [
        { title: 'Ghost', missing: true }, // raw name, no note
      ]),
    ],
  };
  const [row] = deriveContinuityIndex(project);
  assert.equal(row.sceneCount, 0);
});

test('empty characters and empty scenes are both safe', () => {
  assert.deepEqual(deriveContinuityIndex({}), []);
  const rows = deriveContinuityIndex({ characters: [{ path: 'Characters/A.md', title: 'A' }], scenes: [] });
  assert.equal(rows[0].sceneCount, 0);
  assert.equal(rows[0].totalScenes, 0);
});
