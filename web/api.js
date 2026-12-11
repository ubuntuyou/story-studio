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
