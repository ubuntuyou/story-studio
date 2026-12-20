/**
 * api.js — fetch client for the Story Studio server API.
 *
 * Every project-scoped request carries the open project's absolute path in
 * the X-Project-Path header; the server validates it per request and answers
 * 400 with an honest error when it is missing or invalid.
 */

let projectPath = null;

/** Set the project every request targets. Empty string/null disables the header. */
export function setProjectPath(path) {
  projectPath = path || null;
}

function defaultHeaders() {
  return projectPath ? { 'X-Project-Path': projectPath } : {};
}

async function json(res) {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { res, data };
}

export async function getProject() {
  const { res, data } = await json(await fetch('/api/project', { headers: defaultHeaders() }));
  if (!res.ok) throw new Error((data && data.error) || `GET /api/project failed (${res.status})`);
  return data;
}

export async function getNote(path) {
  const { res, data } = await json(await fetch(`/api/note?path=${encodeURIComponent(path)}`, { headers: defaultHeaders() }));
  if (!res.ok) throw new Error((data && data.error) || `GET /api/note failed (${res.status})`);
  return data;
}

// Surgical characters: edit for a scene. Exactly one of add/remove.
// Same stale-mtime contract as saveNote.
export async function setSceneCharacters(path, { add, remove }, mtime) {
  const payload = { path, mtime, characters: {} };
  if (add !== undefined) payload.characters.add = add;
  if (remove !== undefined) payload.characters.remove = remove;
  const { res, data } = await json(await fetch('/api/note', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify(payload),
  }));
  if (res.status === 409) return { ok: false, reason: 'stale-mtime' };
  if (!res.ok) return { ok: false, reason: 'error', message: (data && data.error) || `PUT /api/note failed (${res.status})` };
  return { ok: true, ...data };
}

export async function saveNote(path, payload) {
  const { res, data } = await json(
    await fetch('/api/note', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
      body: JSON.stringify({ path, ...payload }),
    }),
  );
  if (res.status === 409) return { ok: false, reason: 'stale-mtime' };
  if (!res.ok) throw new Error((data && data.error) || `PUT /api/note failed (${res.status})`);
  return { ok: true, ...data };
}

export async function getManuscript() {
  const { res, data } = await json(await fetch('/api/manuscript', { headers: defaultHeaders() }));
  if (!res.ok) throw new Error((data && data.error) || `GET /api/manuscript failed (${res.status})`);
  return data;
}

/** Local self-editing report — per-scene + book stats from GET /api/report. */
export async function getReport() {
  const { res, data } = await json(await fetch('/api/report', { headers: defaultHeaders() }));
  if (!res.ok) throw new Error((data && data.error) || `GET /api/report failed (${res.status})`);
  return data;
}

/** Create an item. Returns { ok, status, data } — data holds { ok, path, title, message? }. */
export async function createItem(kind, title) {
  const body = title !== undefined ? { kind, title } : { kind };
  const { res, data } = await json(await fetch('/api/item', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify(body),
  }));
  return { ok: res.ok && data && data.ok === true, status: res.status, data };
}

/** Delete an item. Returns { ok, status, data } — data holds { ok, removedFile, removedManifestEntry, warning?, message? }. */
export async function deleteItem(path, expectedMtimeMs) {
  const body = expectedMtimeMs === undefined ? {} : { expectedMtimeMs };
  const { res, data } = await json(await fetch(`/api/item?path=${encodeURIComponent(path)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify(body),
  }));
  return { ok: res.ok && data && data.ok === true, status: res.status, data };
}

/** Ensure the scene title is in the manifest list (block form), after an external actor rewrote it. Returns { ok, restored?, reason?, message? }. Callers must catch failures — never blocks the save flow. */
export async function ensureSceneListed(title, path) {
  try {
    const { res, data } = await json(await fetch('/api/scene-ensure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
      body: JSON.stringify({ title, path }),
    }));
    if (!res.ok) return { ok: false, reason: (data && data.reason) || 'error', message: (data && data.message) || `POST /api/scene-ensure failed (${res.status})` };
    return { ok: true, ...data };
  } catch {
    return { ok: false, reason: 'error', message: 'The scene list could not be checked.' };
  }
}

/** Reorder scenes in the manifest. Returns { ok, changed } or { ok, reason, message }. */
export async function reorderScenes(order, expectedMtimeMs) {
  const { res, data } = await json(await fetch('/api/scenes/order', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify({ order, expectedMtimeMs }),
  }));
  if (res.status === 409) {
    return { ok: false, reason: 'stale-mtime', message: (data && data.message) || 'The manifest changed since the project was loaded. Reload before reordering.' };
  }
  if (!res.ok) {
    return { ok: false, reason: (data && data.reason) || 'error', message: (data && data.message) || `PUT /api/scenes/order failed (${res.status})` };
  }
  return { ok: true, ...data };
}

/** Read the timeline sidecar. Returns { items, acts, mtimeMs }. */
export async function getTimeline() {
  const { res, data } = await json(await fetch('/api/timeline', { headers: defaultHeaders() }));
  if (!res.ok) throw new Error((data && (data.message || data.error)) || `GET /api/timeline failed (${res.status})`);
  return { items: data.items ?? [], acts: data.acts ?? [], mtimeMs: data.mtimeMs ?? null };
}

/** Write the timeline sidecar. Returns { ok, changed?, items?, acts?, mtimeMs?, reason?, message? }. */
export async function putTimeline({ items, acts = [] }, expectedMtimeMs) {
  const { res, data } = await json(await fetch('/api/timeline', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify({ items, acts, expectedMtimeMs }),
  }));
  if (res.status === 409) {
    return { ok: false, reason: 'stale-mtime', message: (data && data.message) || 'The timeline changed since it was read. Reload before saving.' };
  }
  if (!res.ok) {
    return { ok: false, reason: (data && data.reason) || 'error', message: (data && data.message) || `PUT /api/timeline failed (${res.status})` };
  }
  return { ok: true, changed: data.changed ?? true, items: data.items, acts: data.acts ?? [], mtimeMs: data.mtimeMs };
}

/** Set (or clear) the daily word target in the manifest. Returns
 *  { ok, changed, dailyTarget } or { ok: false, reason, message }. */
export async function setDailyTarget(target, expectedMtimeMs) {
  const { res, data } = await json(await fetch('/api/project/daily-target', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify({ target, expectedMtimeMs }),
  }));
  if (res.status === 409) {
    return { ok: false, reason: 'stale-mtime', message: (data && data.message) || 'The manifest changed since the project was loaded. Reload before updating the daily goal.' };
  }
  if (!res.ok) {
    return { ok: false, reason: (data && data.reason) || 'error', message: (data && data.message) || `PUT /api/project/daily-target failed (${res.status})` };
  }
  return { ok: true, ...data };
}

/** Set (or clear) the book-level word target in the manifest. Returns
 *  { ok, changed, wordTarget } or { ok: false, reason, message }. */
export async function setWordTarget(target, expectedMtimeMs) {
  const { res, data } = await json(await fetch('/api/project/word-target', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify({ target, expectedMtimeMs }),
  }));
  if (res.status === 409) {
    return { ok: false, reason: 'stale-mtime', message: (data && data.message) || 'The manifest changed since the project was loaded. Reload before updating the target.' };
  }
  if (!res.ok) {
    return { ok: false, reason: (data && data.reason) || 'error', message: (data && data.message) || `PUT /api/project/word-target failed (${res.status})` };
  }
  return { ok: true, ...data };
}

/** Create a snapshot. Resolves { ok, data } — data holds { ok, path, createdAt, words, scenes } or { ok: false, reason, message }. */
export async function createSnapshot(note) {
  const { res, data } = await json(await fetch('/api/snapshots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify(note === undefined ? {} : { note }),
  }));
  return { ok: res.ok && data && data.ok === true, status: res.status, data };
}

/** List snapshots (metadata only, never payloads). */
export async function listSnapshots() {
  const { res, data } = await json(await fetch('/api/snapshots', { headers: defaultHeaders() }));
  if (!res.ok) throw new Error((data && (data.message || data.error)) || `GET /api/snapshots failed (${res.status})`);
  return data.snapshots;
}

/** Diff a snapshot against the current project or the previous snapshot. */
export async function diffSnapshot(relPath, vs) {
  const params = new URLSearchParams({ rel: relPath });
  if (vs) params.set('vs', vs);
  const { res, data } = await json(await fetch(`/api/snapshots/diff?${params}`, { headers: defaultHeaders() }));
  if (!res.ok) throw new Error((data && (data.message || data.error)) || `GET /api/snapshots/diff failed (${res.status})`);
  return data;
}

/** Browse one snapshot — { ok, header, manuscript }. */
export async function getSnapshot(relPath) {
  const { res, data } = await json(await fetch(`/api/snapshots/browse?path=${encodeURIComponent(relPath)}`, { headers: defaultHeaders() }));
  if (!res.ok) throw new Error((data && (data.message || data.error)) || `GET /api/snapshots/browse failed (${res.status})`);
  return data;
}

/** Restore a snapshot (all scenes, or the `scenes` subset). Resolves { ok, status, data }. */
export async function restoreSnapshot(relPath, sceneMtimes, scenes) {
  const payload = { path: relPath, sceneMtimes };
  if (scenes !== undefined) payload.scenes = scenes;
  const { res, data } = await json(await fetch('/api/snapshots/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...defaultHeaders() },
    body: JSON.stringify(payload),
  }));
  return { ok: res.ok && data && data.ok === true, status: res.status, data };
}

// ---- projects (open a folder, browse directories, create a new project) ----

/** Read the server's build identity (version, commit, dirty, startedAt). Returns null on failure. */
export async function getVersion() {
  try {
    const { res, data } = await json(await fetch('/api/version'));
    if (!res.ok || !data) return null;
    return data;
  } catch {
    return null;
  }
}

export async function getConfig() {
  const { res, data } = await json(await fetch('/api/config'));
  if (!res.ok) throw new Error((data && data.error) || `GET /api/config failed (${res.status})`);
  return data;
}

/** Ask the server whether a directory holds a project. Returns { ok: true, dir, title } or { ok: false, error }. */
export async function openProject(path) {
  const { res, data } = await json(await fetch(`/api/projects/open?path=${encodeURIComponent(path)}`));
  return data && data.ok === true ? data : { ok: false, error: (data && data.error) || 'Not a project.' };
}

/** List immediate child directories of a path. Returns { ok: true, current, parent, entries } or { ok: false, error }. */
export async function browseDirectories(path) {
  const { res, data } = await json(await fetch(`/api/projects/browse?path=${encodeURIComponent(path)}`));
  return res.ok && data ? { ok: true, ...data } : { ok: false, error: (data && data.error) || 'Directory unreadable.' };
}

/** Create a project in a location. Returns { ok, reason?, message?, dir?, title?, manifestPath? }.
 * `preset` is optional: `{ name, wordTarget }` — sets the manifest wordTarget only. */
export async function createProject(title, location, preset) {
  const body = { title };
  if (location !== undefined && location !== null && String(location).trim() !== '') body.location = location;
  if (preset && typeof preset === 'object' && typeof preset.wordTarget === 'number') {
    body.preset = { name: typeof preset.name === 'string' ? preset.name.trim() : '', wordTarget: preset.wordTarget };
  }
  const { res, data } = await json(await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
  return res.ok || data ? { ...(data ?? {}), status: res.status } : { ok: false, reason: 'error', message: `POST /api/projects failed (${res.status})` };
}
