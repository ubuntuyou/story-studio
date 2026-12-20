/**
 * api.js — fetch client for the Story Studio server API.
 *
 * Every project-scoped request carries the open project's absolute path in
 * the X-Project-Path header; the server validates it per request and answers
 * 400 with an honest error when it is missing or invalid.
 *
 * Request core (M2): `call` owns headers and body parsing; `getJson` is the
 * read path (throws Error on failure); `send` is the write path and returns
 * one envelope — WriteResult = { ok, status, reason, message, data } — with
 * the response body under `data`. Exported function names and argument
 * lists are unchanged; only write-wrapper return shapes moved to the
 * envelope (see SPEC_result-and-session.md, D2).
 */

let projectPath = null;

/** Set the project every request targets. Empty string/null disables the header. */
export function setProjectPath(path) {
  projectPath = path || null;
}

/** First usable message: data.message, then data.error, then the fallback. */
function messageOf(data, fallback) {
  return (data && (data.message || data.error)) || fallback;
}

/** Fetch + parse. Empty or non-JSON bodies parse to null. */
async function call(method, route, { body, project = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (project && projectPath) headers['X-Project-Path'] = projectPath;
  const res = await fetch(route, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { res, data };
}

/** Read path: returns the parsed body on success, throws Error(message) on failure. */
async function getJson(route, label, opts) {
  const { res, data } = await call('GET', route, opts);
  if (!res.ok) throw new Error(messageOf(data, `${label} failed (${res.status})`));
  return data;
}

/** Write path: one WriteResult envelope. `ok` is res.ok and, when the body
 *  carries its own `ok`, that too. On failure, reason is data.reason, else
 *  'stale-mtime' for 409, else 'error'; message uses the 409 stale text
 *  when one is given and the body carries neither message nor error. */
async function send(method, route, body, { fallback, staleMessage, project = true } = {}) {
  const { res, data } = await call(method, route, { body, project });
  const ok = res.ok && (data == null || !('ok' in data) || data.ok !== false);
  if (ok) return { ok: true, status: res.status, reason: null, message: null, data };
  return {
    ok: false,
    status: res.status,
    reason: (data && data.reason) || (res.status === 409 ? 'stale-mtime' : 'error'),
    message: messageOf(data, res.status === 409 && staleMessage ? staleMessage : `${fallback} (${res.status})`),
    data,
  };
}

export async function getProject() {
  return getJson('/api/project', 'GET /api/project');
}

export async function getNote(path) {
  return getJson(`/api/note?path=${encodeURIComponent(path)}`, 'GET /api/note');
}

// Surgical characters: edit for a scene. Exactly one of add/remove.
// Same stale-mtime contract as saveNote.
export async function setSceneCharacters(path, { add, remove }, mtime) {
  const payload = { path, mtime, characters: {} };
  if (add !== undefined) payload.characters.add = add;
  if (remove !== undefined) payload.characters.remove = remove;
  return send('PUT', '/api/note', payload, { fallback: 'PUT /api/note failed' });
}

export async function saveNote(path, payload) {
  const result = await send('PUT', '/api/note', { path, ...payload }, { fallback: 'PUT /api/note failed' });
  if (result.status === 409) return result;
  if (!result.ok) throw new Error(result.message);
  return result;
}

export async function getManuscript() {
  return getJson('/api/manuscript', 'GET /api/manuscript');
}

/** Local self-editing report — per-scene + book stats from GET /api/report. */
export async function getReport() {
  return getJson('/api/report', 'GET /api/report');
}

/** Create an item. Returns a WriteResult; data holds { ok, path, title, message? }. */
export async function createItem(kind, title) {
  const body = title !== undefined ? { kind, title } : { kind };
  return send('POST', '/api/item', body, { fallback: 'POST /api/item failed' });
}

/** Delete an item. Returns a WriteResult; data holds { ok, removedFile, removedManifestEntry, warning?, message? }. */
export async function deleteItem(path, expectedMtimeMs) {
  const body = expectedMtimeMs === undefined ? {} : { expectedMtimeMs };
  return send('DELETE', `/api/item?path=${encodeURIComponent(path)}`, body, { fallback: 'DELETE /api/item failed' });
}

/** Ensure the scene title is in the manifest list (block form), after an external actor rewrote it. Returns a WriteResult. Callers must catch failures — never blocks the save flow. */
export async function ensureSceneListed(title, path) {
  try {
    return await send('POST', '/api/scene-ensure', { title, path }, { fallback: 'POST /api/scene-ensure failed' });
  } catch {
    return { ok: false, reason: 'error', message: 'The scene list could not be checked.' };
  }
}

/** Reorder scenes in the manifest. Returns a WriteResult. */
export async function reorderScenes(order, expectedMtimeMs) {
  return send('PUT', '/api/scenes/order', { order, expectedMtimeMs }, {
    fallback: 'PUT /api/scenes/order failed',
    staleMessage: 'The manifest changed since the project was loaded. Reload before reordering.',
  });
}

/** Read the timeline sidecar. Returns { items, acts, mtimeMs }. */
export async function getTimeline() {
  const data = await getJson('/api/timeline', 'GET /api/timeline');
  return { items: data.items ?? [], acts: data.acts ?? [], mtimeMs: data.mtimeMs ?? null };
}

/** Write the timeline sidecar. Returns a WriteResult. */
export async function putTimeline({ items, acts = [] }, expectedMtimeMs) {
  return send('PUT', '/api/timeline', { items, acts, expectedMtimeMs }, {
    fallback: 'PUT /api/timeline failed',
    staleMessage: 'The timeline changed since it was read. Reload before saving.',
  });
}

/** Read the per-project dictionary sidecar. Returns { entries, mtimeMs }. */
export async function getDictionary() {
  const data = await getJson('/api/dictionary', 'GET /api/dictionary');
  return { entries: data.entries ?? [], mtimeMs: data.mtimeMs ?? null };
}

/** Write the per-project dictionary sidecar. Returns a WriteResult. */
export async function putDictionary(entries, expectedMtimeMs) {
  return send('PUT', '/api/dictionary', { entries, expectedMtimeMs }, {
    fallback: 'PUT /api/dictionary failed',
    staleMessage: 'The dictionary changed since it was read. Reload before saving.',
  });
}

/** Set (or clear) the daily word target in the manifest. Returns a WriteResult. */
export async function setDailyTarget(target, expectedMtimeMs) {
  return send('PUT', '/api/project/daily-target', { target, expectedMtimeMs }, {
    fallback: 'PUT /api/project/daily-target failed',
    staleMessage: 'The manifest changed since the project was loaded. Reload before updating the daily goal.',
  });
}

/** Set (or clear) the book-level word target in the manifest. Returns a WriteResult. */
export async function setWordTarget(target, expectedMtimeMs) {
  return send('PUT', '/api/project/word-target', { target, expectedMtimeMs }, {
    fallback: 'PUT /api/project/word-target failed',
    staleMessage: 'The manifest changed since the project was loaded. Reload before updating the target.',
  });
}

/** Create a snapshot. Returns a WriteResult; data holds { ok, path, createdAt, words, scenes } or { ok: false, reason, message }. */
export async function createSnapshot(note) {
  return send('POST', '/api/snapshots', note === undefined ? {} : { note }, { fallback: 'POST /api/snapshots failed' });
}

/** List snapshots (metadata only, never payloads). */
export async function listSnapshots() {
  const data = await getJson('/api/snapshots', 'GET /api/snapshots');
  return data.snapshots;
}

/** Diff a snapshot against the current project or the previous snapshot. */
export async function diffSnapshot(relPath, vs) {
  const params = new URLSearchParams({ rel: relPath });
  if (vs) params.set('vs', vs);
  return getJson(`/api/snapshots/diff?${params}`, 'GET /api/snapshots/diff');
}

/** Browse one snapshot — { ok, header, manuscript }. */
export async function getSnapshot(relPath) {
  return getJson(`/api/snapshots/browse?path=${encodeURIComponent(relPath)}`, 'GET /api/snapshots/browse');
}

/** Restore a snapshot (all scenes, or the `scenes` subset). Returns a WriteResult. */
export async function restoreSnapshot(relPath, sceneMtimes, scenes) {
  const payload = { path: relPath, sceneMtimes };
  if (scenes !== undefined) payload.scenes = scenes;
  return send('POST', '/api/snapshots/restore', payload, { fallback: 'POST /api/snapshots/restore failed' });
}

// ---- projects (open a folder, browse directories, create a new project) ----

/** Read the server's build identity (version, commit, dirty, startedAt). Returns null on failure. */
export async function getVersion() {
  try {
    const { res, data } = await call('GET', '/api/version', { project: false });
    if (!res.ok || !data) return null;
    return data;
  } catch {
    return null;
  }
}

export async function getConfig() {
  return getJson('/api/config', 'GET /api/config', { project: false });
}

/** Ask the server whether a directory holds a project. Returns { ok: true, dir, title } or { ok: false, error }. */
export async function openProject(path) {
  const { data } = await call('GET', `/api/projects/open?path=${encodeURIComponent(path)}`, { project: false });
  return data && data.ok === true ? data : { ok: false, error: (data && data.error) || 'Not a project.' };
}

/** List immediate child directories of a path. Returns { ok: true, current, parent, entries } or { ok: false, error }. */
export async function browseDirectories(path) {
  const { res, data } = await call('GET', `/api/projects/browse?path=${encodeURIComponent(path)}`, { project: false });
  return res.ok && data ? { ok: true, ...data } : { ok: false, error: (data && data.error) || 'Directory unreadable.', parent: (data && data.parent) || null };
}

/** Create a project in a location. Returns { ok, reason?, message?, dir?, title?, manifestPath? }.
 * `preset` is optional: `{ name, wordTarget }` — sets the manifest wordTarget only. */
export async function createProject(title, location, preset) {
  const body = { title };
  if (location !== undefined && location !== null && String(location).trim() !== '') body.location = location;
  if (preset && typeof preset === 'object' && typeof preset.wordTarget === 'number') {
    body.preset = { name: typeof preset.name === 'string' ? preset.name.trim() : '', wordTarget: preset.wordTarget };
  }
  const { res, data } = await call('POST', '/api/projects', { body, project: false });
  return res.ok || data ? { ...(data ?? {}), status: res.status } : { ok: false, reason: 'error', message: `POST /api/projects failed (${res.status})` };
}
