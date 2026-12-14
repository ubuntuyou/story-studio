/**
 * api.js — fetch client for the Story Studio server API.
 */

async function json(res) {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { res, data };
}

export async function getProject() {
  const { res, data } = await json(await fetch('/api/project'));
  if (!res.ok) throw new Error((data && data.error) || `GET /api/project failed (${res.status})`);
  return data;
}

export async function getNote(path) {
  const { res, data } = await json(await fetch(`/api/note?path=${encodeURIComponent(path)}`));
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
    headers: { 'Content-Type': 'application/json' },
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path, ...payload }),
    }),
  );
  if (res.status === 409) return { ok: false, reason: 'stale-mtime' };
  if (!res.ok) throw new Error((data && data.error) || `PUT /api/note failed (${res.status})`);
  return { ok: true, ...data };
}

export async function getManuscript() {
  const { res, data } = await json(await fetch('/api/manuscript'));
  if (!res.ok) throw new Error((data && data.error) || `GET /api/manuscript failed (${res.status})`);
  return data;
}

/** Create an item. Returns { ok, status, data } — data holds { ok, path, title, message? }. */
export async function createItem(kind, title) {
  const body = title !== undefined ? { kind, title } : { kind };
  const { res, data } = await json(await fetch('/api/item', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
  return { ok: res.ok && data && data.ok === true, status: res.status, data };
}

/** Delete an item. Returns { ok, status, data } — data holds { ok, removedFile, removedManifestEntry, warning?, message? }. */
export async function deleteItem(path, expectedMtimeMs) {
  const body = expectedMtimeMs === undefined ? {} : { expectedMtimeMs };
  const { res, data } = await json(await fetch(`/api/item?path=${encodeURIComponent(path)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }));
  return { ok: res.ok && data && data.ok === true, status: res.status, data };
}

/** Reorder scenes in the manifest. Returns { ok, changed } or { ok, reason, message }. */
export async function reorderScenes(order, expectedMtimeMs) {
  const { res, data } = await json(await fetch('/api/scenes/order', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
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

/** Set (or clear) the book-level word target in the manifest. Returns
 *  { ok, changed, wordTarget } or { ok: false, reason, message }. */
export async function setWordTarget(target, expectedMtimeMs) {
  const { res, data } = await json(await fetch('/api/project/word-target', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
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
