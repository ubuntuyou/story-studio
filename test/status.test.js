import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUS_CHOICES, statusKind, statusLabel, statusChoices } from '../web/status.js';

test('statusKind maps the known values in any case, and nothing else', () => {
  for (const raw of ['done', 'Done', 'complete', 'FINAL', ' done ']) assert.equal(statusKind(raw), 'done');
  assert.equal(statusKind('WIP'), 'wip');
  for (const raw of [null, undefined, '', 'draft', 'in review']) assert.equal(statusKind(raw), 'other');
});

test('statusLabel names an empty value and capitalizes an unknown one', () => {
  assert.equal(statusLabel(null), 'Unmarked');
  assert.equal(statusLabel('final'), 'Done');
  assert.equal(statusLabel('wip'), 'In progress');
  assert.equal(statusLabel('second pass'), 'Second pass');
});

test('statusChoices keeps an unlisted value verbatim as its own entry', () => {
  assert.equal(statusChoices('wip'), STATUS_CHOICES);
  assert.equal(statusChoices(null), STATUS_CHOICES);
  // "Done" is not the canonical "done": the menu must not rewrite it.
  assert.deepEqual(statusChoices('Done').at(-1), { value: 'Done', label: 'Done' });
  assert.deepEqual(statusChoices('  odd ').at(-1), { value: '  odd ', label: '  odd ' });
});
