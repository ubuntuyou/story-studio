import test from 'node:test';
import assert from 'node:assert/strict';
import { setProjectPath, getTimeline, listSnapshots, diffSnapshot, getSnapshot } from '../web/api.js';

/** Stub globalThis.fetch with a canned JSON response. Restores on return via t.after. */
function stubFetch(t, body, status = 400) {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  });
  t.after(() => { globalThis.fetch = original; });
  setProjectPath('/fixture/project');
  return t;
}

test('A-B3: four GET wrappers throw data.error when only error is present', async (t) => {
  stubFetch(t, { error: 'Project folder does not exist.' });
  for (const [name, fn] of [
    ['getTimeline', () => getTimeline()],
    ['listSnapshots', () => listSnapshots()],
    ['diffSnapshot', () => diffSnapshot('.snapshots/x.md')],
    ['getSnapshot', () => getSnapshot('.snapshots/x.md')],
  ]) {
    await assert.rejects(fn, (err) => err instanceof Error && err.message === 'Project folder does not exist.', `${name} must surface data.error`);
  }
});

test('A-B3: four GET wrappers prefer data.message over data.error', async (t) => {
  stubFetch(t, { message: 'From message.', error: 'From error.' });
  for (const fn of [() => getTimeline(), () => listSnapshots(), () => diffSnapshot('.snapshots/x.md'), () => getSnapshot('.snapshots/x.md')]) {
    await assert.rejects(fn, (err) => err.message === 'From message.');
  }
});
