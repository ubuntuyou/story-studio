import test from 'node:test';
import assert from 'node:assert/strict';
import { splitManuscriptByScenes, assignBeats } from '../web/reading.js';

const scenes = [{ title: 'Alpha' }, { title: 'Beta' }, { title: 'Gamma' }];

test('splits the compiled manuscript into per-scene bodies in order', () => {
  const markdown = '## Alpha\n\nAlpha one.\nAlpha two.\n\n## Beta\n\nBeta one.\n\n## Gamma\n\nGamma one.\n';
  const bodies = splitManuscriptByScenes(markdown, scenes);
  assert.deepEqual(bodies, ['Alpha one.\nAlpha two.', 'Beta one.', 'Gamma one.']);
});

test('matches heading titles case-insensitively', () => {
  const markdown = '## alpha\n\nBody A.\n\n## BETA\n\nBody B.\n\n## GAMMA\n\nBody C.\n';
  const bodies = splitManuscriptByScenes(markdown, scenes);
  assert.deepEqual(bodies, ['Body A.', 'Body B.', 'Body C.']);
});

test('a mid-body heading that is not the next scene title stays in the body', () => {
  const markdown = '## Alpha\n\nAlpha text.\n\n## Alpha\n\nNot a real scene break.\n\n## Beta\n\nBeta text.\n\n## Gamma\n\nGamma text.\n';
  // The first "## Alpha" line is consumed as the divider; the second (inside
  // the body) must not be consumed as a scene boundary... wait, it does match
  // the NEXT expected title only if next is Alpha — it is Beta by then, so
  // the second heading stays in the body honestly.
  const bodies = splitManuscriptByScenes(markdown, scenes);
  assert.equal(bodies[0], 'Alpha text.\n\n## Alpha\n\nNot a real scene break.');
  assert.equal(bodies[1], 'Beta text.');
  assert.equal(bodies[2], 'Gamma text.');
});

test('missing scenes split with empty bodies (no fabricated prose)', () => {
  const markdown = '## Alpha\n\nAlpha one.\n\n## Beta\n\n\n\n## Gamma\n\nGamma one.\n';
  const bodies = splitManuscriptByScenes(markdown, scenes);
  assert.equal(bodies[1], '');
});

test('a scene whose heading is absent yields an empty body, not a guess', () => {
  const markdown = '## Beta\n\nBeta only.\n';
  const bodies = splitManuscriptByScenes(markdown, scenes);
  assert.equal(bodies[0], '');
  assert.equal(bodies[1], 'Beta only.');
  assert.equal(bodies[2], '');
});

test('assigns free-floating notes to the nearest scene item by x, sorted by x', () => {
  const items = [
    { id: 'scene:alpha', kind: 'scene', title: 'Alpha', x: 300, side: 'above' },
    { id: 'scene:beta', kind: 'scene', title: 'Beta', x: 640, side: 'below' },
    { id: 'note:1', kind: 'note', text: 'Near Alpha', x: 320 },
    { id: 'note:2', kind: 'note', text: 'Far right', x: 900 },
    { id: 'note:3', kind: 'note', text: 'Between the two', x: 500 },
  ];
  const { perScene, unlocated } = assignBeats(items, scenes);
  assert.deepEqual(perScene[0].map((n) => n.text), ['Near Alpha']);
  assert.deepEqual(perScene[1].map((n) => n.text), ['Between the two', 'Far right']);
  assert.deepEqual(perScene[2], []);
  assert.deepEqual(unlocated, []);
});

test('a scene with no timeline item gets no strip (scene still renders)', () => {
  const items = [
    { id: 'scene:alpha', kind: 'scene', title: 'Alpha', x: 300, side: 'above' },
    { id: 'note:1', kind: 'note', text: 'A note', x: 310 },
  ];
  const { perScene } = assignBeats(items, scenes);
  assert.equal(perScene[0].length, 1);
  assert.deepEqual(perScene[1], []);
  assert.deepEqual(perScene[2], []);
});

test('a notes-only timeline (no scene items) yields an honest unlocated bucket', () => {
  const items = [
    { id: 'note:1', kind: 'note', text: 'First', x: 10 },
    { id: 'note:2', kind: 'note', text: 'Last', x: 5 },
  ];
  const { perScene, unlocated } = assignBeats(items, scenes);
  assert.deepEqual(perScene.map((a) => a.length), [0, 0, 0]);
  assert.deepEqual(unlocated.map((n) => n.text), ['Last', 'First']); // sorted by x
});

test('timeline scene matching is case-insensitive and ignores malformed items', () => {
  const items = [
    { kind: 'scene', title: 'ALPHA', x: 300 },
    { kind: 'note', text: 'Stuck to Alpha', x: 290 },
    { kind: 'note', text: 'Bad x', x: NaN },
    { kind: 'scene', title: 'Beta' }, // missing x — ignored honestly
    null,
  ];
  const { perScene } = assignBeats(items, scenes);
  assert.equal(perScene[0].length, 1);
  assert.deepEqual(perScene[1], []);
});
