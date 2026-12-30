import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorSession, sameFields } from '../web/session.js';

function makeSession(confirm = () => true) {
  return createEditorSession({ confirm });
}

test('A-M3.1: a new session is clean; markDirty makes it dirty', () => {
  const s = makeSession();
  assert.equal(s.isDirty(), false);
  s.markDirty();
  assert.equal(s.isDirty(), true);
});

test('A-M3.2: open() clears dirty and makes the previous instance stale', () => {
  const s = makeSession();
  const first = s.open();
  s.markDirty();
  const second = s.open();
  assert.equal(s.isDirty(), false);
  assert.equal(first.isCurrent(), false);
  assert.equal(second.isCurrent(), true);
});

test('A-M3.3: requestLeave on a clean session returns true and never calls confirm', () => {
  let calls = 0;
  const s = makeSession(() => { calls += 1; return false; });
  assert.equal(s.requestLeave('Discard?'), true);
  assert.equal(calls, 0);
});

test('A-M3.4: requestLeave on a dirty session confirms once; OK clears, cancel keeps', () => {
  const seen = [];
  let answer = true;
  const s = makeSession((text) => { seen.push(text); return answer; });
  s.markDirty();
  assert.equal(s.requestLeave('Discard them?'), true);
  assert.deepEqual(seen, ['Discard them?']);
  assert.equal(s.isDirty(), false);
  s.markDirty();
  answer = false;
  assert.equal(s.requestLeave('Discard them?'), false);
  assert.equal(s.isDirty(), true);
  assert.equal(seen.length, 2);
});

test('A-M3.5: settle with equal fields clears dirty and returns true', () => {
  const s = makeSession();
  const inst = s.open();
  s.markDirty();
  const ticket = inst.beginSave({ body: 'B', synopsis: 'S', status: 'draft' });
  assert.equal(ticket.isCurrent(), true);
  assert.equal(ticket.settle({ body: 'B', synopsis: 'S', status: 'draft' }), true);
  assert.equal(s.isDirty(), false);
});

test('A-M3.6: settle with a changed body, synopsis, or status keeps dirty', () => {
  const sent = { body: 'B', synopsis: 'S', status: 'draft' };
  for (const live of [
    { ...sent, body: 'B2' },
    { ...sent, synopsis: 'S2' },
    { ...sent, status: 'final' },
  ]) {
    const s = makeSession();
    const inst = s.open();
    s.markDirty();
    const ticket = inst.beginSave(sent);
    assert.equal(ticket.settle(live), false, JSON.stringify(live));
    assert.equal(s.isDirty(), true);
  }
});

test('A-M3.7: a ticket from a superseded instance is stale and settle changes nothing', () => {
  const s = makeSession();
  const first = s.open();
  const ticket = first.beginSave({ body: 'B', synopsis: null, status: null });
  s.open();
  s.markDirty();
  assert.equal(ticket.isCurrent(), false);
  assert.equal(ticket.settle({ body: 'B', synopsis: null, status: null }), false);
  assert.equal(s.isDirty(), true, 'stale settle must not clear the new instance dirty flag');
});

test('A-M3.8: close() clears dirty and makes the open ticket stale', () => {
  const s = makeSession();
  const inst = s.open();
  s.markDirty();
  const ticket = inst.beginSave({ body: 'B', synopsis: null, status: null });
  s.close();
  assert.equal(s.isDirty(), false);
  assert.equal(ticket.isCurrent(), false);
  assert.equal(inst.isCurrent(), false);
});

test('A-M3.9: markClean on a stale instance changes nothing; on the current one clears dirty', () => {
  const s = makeSession();
  const first = s.open();
  const second = s.open();
  s.markDirty();
  first.markClean();
  assert.equal(s.isDirty(), true);
  second.markClean();
  assert.equal(s.isDirty(), false);
});

test('A-M3.10: discardIf clears dirty for the current instance only', () => {
  const s = makeSession();
  const first = s.open();
  const second = s.open();
  s.markDirty();
  s.discardIf(first);
  assert.equal(s.isDirty(), true);
  s.discardIf(second);
  assert.equal(s.isDirty(), false);
  s.discardIf(null);
  assert.equal(s.isDirty(), false);
});

test('A-M3.11: sameFields treats null and null as equal and null and empty string as different', () => {
  assert.equal(sameFields({ body: null, synopsis: null, status: null }, { body: null, synopsis: null, status: null }), true);
  assert.equal(sameFields({ body: null, synopsis: null, status: null }, { body: '', synopsis: null, status: null }), false);
  assert.equal(sameFields({ body: 'x', synopsis: 'y', status: 'z' }, { body: 'x', synopsis: 'y', status: 'z' }), true);
});

test('onDirtyChange fires once per real change, on every path that moves the flag', () => {
  const seen = [];
  const s = createEditorSession({ confirm: () => true, onDirtyChange: (v) => seen.push(v) });
  const inst = s.open();
  s.markDirty();
  s.markDirty();
  const sent = { body: 'a', synopsis: null, status: null };
  inst.beginSave(sent).settle({ ...sent, body: 'b' }); // newer edits: no change
  assert.deepEqual(seen, [true]);
  inst.beginSave(sent).settle({ ...sent });
  s.markDirty();
  s.requestLeave('leave?');
  s.markDirty();
  s.close();
  assert.deepEqual(seen, [true, false, true, false, true, false]);
});
