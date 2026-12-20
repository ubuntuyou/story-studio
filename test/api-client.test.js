import test from 'node:test';
import assert from 'node:assert/strict';
import { setProjectPath, getTimeline, getDictionary, putDictionary, listSnapshots, diffSnapshot, getSnapshot, getConfig, deleteItem, reorderScenes, saveNote, ensureSceneListed, createItem } from '../web/api.js';

/** Stub globalThis.fetch with a recording fake. `respond(url, opts)` returns { status, body } or throws. */
function stubFetch(t, respond) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const r = respond(String(url), opts);
    if (r instanceof Error) throw r;
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      text: async () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? null)),
    };
  };
  t.after(() => { globalThis.fetch = original; });
  setProjectPath('/fixture/project');
  return calls;
}

test('A-B3: four GET wrappers throw data.error when only error is present', async (t) => {
  stubFetch(t, () => ({ status: 400, body: { error: 'Project folder does not exist.' } }));
  for (const [name, fn] of [
    ['getTimeline', () => getTimeline()],
    ['listSnapshots', () => listSnapshots()],
    ['diffSnapshot', () => diffSnapshot('Studio/snapshots/x.md')],
    ['getSnapshot', () => getSnapshot('Studio/snapshots/x.md')],
  ]) {
    await assert.rejects(fn, (err) => err instanceof Error && err.message === 'Project folder does not exist.', `${name} must surface data.error`);
  }
});

test('A-M2.1: project-scoped GET sends X-Project-Path; getConfig does not', async (t) => {
  const calls = stubFetch(t, () => ({ status: 200, body: { items: [], acts: [], mtimeMs: 1 } }));
  await getTimeline();
  assert.equal(calls[0].opts.headers['X-Project-Path'], '/fixture/project');
  await getConfig();
  assert.equal('X-Project-Path' in calls[1].opts.headers, false);
});

test('A-M2.2: GET failure message precedence — error only, message only, no body', async (t) => {
  stubFetch(t, () => ({ status: 400, body: { error: 'Only error.' } }));
  await assert.rejects(() => getTimeline(), (e) => e.message === 'Only error.');
  stubFetch(t, () => ({ status: 400, body: { message: 'Only message.' } }));
  await assert.rejects(() => getTimeline(), (e) => e.message === 'Only message.');
  stubFetch(t, () => ({ status: 503, body: '' }));
  await assert.rejects(() => getTimeline(), (e) => e.message === 'GET /api/timeline failed (503)');
});

test('A-M2.3: non-JSON body parses to null and the fallback text is used', async (t) => {
  stubFetch(t, () => ({ status: 400, body: '<html>not json</html>' }));
  await assert.rejects(() => getTimeline(), (e) => e.message === 'GET /api/timeline failed (400)');
});

test('A-M2.4: deleteItem 409 returns the WriteResult envelope', async (t) => {
  stubFetch(t, () => ({ status: 409, body: { ok: false, reason: 'stale-mtime', message: 'Stale!' } }));
  const r = await deleteItem('Beats/Imbolc.md', 42);
  assert.equal(r.ok, false);
  assert.equal(r.status, 409);
  assert.equal(r.reason, 'stale-mtime');
  assert.equal(r.message, 'Stale!');
  assert.deepEqual(r.data, { ok: false, reason: 'stale-mtime', message: 'Stale!' });
});

test('A-M2.5: reorderScenes 409 with no body returns the stale fallback text', async (t) => {
  stubFetch(t, () => ({ status: 409, body: '' }));
  const r = await reorderScenes(['Imbolc'], 42);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'stale-mtime');
  assert.equal(r.message, 'The manifest changed since the project was loaded. Reload before reordering.');
});

test('A-M2.6: saveNote 409 returns stale result; 400 throws; 200 puts body under data', async (t) => {
  stubFetch(t, () => ({ status: 409, body: { error: 'stale-mtime', message: 'The file changed since it was read. Reload before saving.' } }));
  const stale = await saveNote('Beats/Imbolc.md', { body: 'x', mtime: 1 });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, 'stale-mtime');
  assert.equal(stale.status, 409);
  stubFetch(t, () => ({ status: 400, body: { error: 'mtime (number) is required.' } }));
  await assert.rejects(() => saveNote('Beats/Imbolc.md', {}), (e) => e.message === 'mtime (number) is required.');
  stubFetch(t, () => ({ status: 200, body: { path: 'Beats/Imbolc.md', ok: true, changed: true, wordCount: 9, mtimeMs: 7 } }));
  const ok = await saveNote('Beats/Imbolc.md', { body: 'x', mtime: 1 });
  assert.equal(ok.ok, true);
  assert.equal(ok.data.wordCount, 9);
  assert.equal(ok.data.mtimeMs, 7);
});

test('A-M2.7: ensureSceneListed never throws on a rejecting fetch', async (t) => {
  stubFetch(t, () => new Error('network down'));
  const r = await ensureSceneListed('Imbolc', 'Beats/Imbolc.md');
  assert.deepEqual(r, { ok: false, reason: 'error', message: 'The scene list could not be checked.' });
});

test('A-M2.8: createItem 200 returns ok:true and data.title', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { ok: true, path: 'Beats/New.md', title: 'New' } }));
  const r = await createItem('scene', 'New');
  assert.equal(r.ok, true);
  assert.equal(r.data.title, 'New');
  assert.equal(r.data.path, 'Beats/New.md');
});

test('A-M2.9: a body with ok:false on a 200 returns ok:false', async (t) => {
  stubFetch(t, () => ({ status: 200, body: { ok: false, reason: 'conflict', message: 'Exists.' } }));
  const r = await createItem('scene', 'Dup');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'conflict');
  assert.equal(r.message, 'Exists.');
});

test('A-DP.8: getDictionary sends X-Project-Path and returns entries + mtimeMs', async (t) => {
  const calls = stubFetch(t, () => ({ status: 200, body: { ok: true, entries: [{ typed: 'aine', spelling: 'Áine' }], mtimeMs: 42 } }));
  const result = await getDictionary();
  assert.equal(calls[0].url, '/api/dictionary');
  assert.equal(calls[0].opts.headers['X-Project-Path'], '/fixture/project');
  assert.deepEqual(result, { entries: [{ typed: 'aine', spelling: 'Áine' }], mtimeMs: 42 });
});

test('A-DP.8: getDictionary 500 throws with the server message', async (t) => {
  stubFetch(t, () => ({ status: 500, body: { ok: false, reason: 'error', message: 'Dictionary read failed.' } }));
  await assert.rejects(() => getDictionary(), (e) => e.message === 'Dictionary read failed.');
});

test('A-DP.8: putDictionary 409 returns the WriteResult envelope', async (t) => {
  const calls = stubFetch(t, () => ({ status: 409, body: { ok: false, reason: 'stale-mtime', message: 'The dictionary changed since it was read. Reload before saving.' } }));
  const r = await putDictionary([{ typed: 'aine', spelling: 'Áine' }], 42);
  assert.equal(calls[0].url, '/api/dictionary');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { entries: [{ typed: 'aine', spelling: 'Áine' }], expectedMtimeMs: 42 });
  assert.equal(r.ok, false);
  assert.equal(r.status, 409);
  assert.equal(r.reason, 'stale-mtime');
  assert.equal(r.message, 'The dictionary changed since it was read. Reload before saving.');
});

test('A-B3: four GET wrappers prefer data.message over data.error', async (t) => {
  stubFetch(t, () => ({ status: 400, body: { message: 'From message.', error: 'From error.' } }));
  for (const fn of [() => getTimeline(), () => listSnapshots(), () => diffSnapshot('Studio/snapshots/x.md'), () => getSnapshot('Studio/snapshots/x.md')]) {
    await assert.rejects(fn, (err) => err.message === 'From message.');
  }
});
