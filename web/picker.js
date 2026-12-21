/**
 * picker.js — the picker's start-directory rule, with no DOM and no storage.
 *
 * `web/app.js` supplies the stored value and the server config; this module
 * only chooses which directory the picker opens on.
 */

function usable(value) {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** Usable directories in start order: stored, then defaultLocation, then
 *  homeDir. Usable means a non-empty string. Duplicates are dropped. */
export function startDirCandidates({ stored, defaultLocation, homeDir } = {}) {
  const seen = new Set();
  const out = [];
  for (const value of [stored, defaultLocation, homeDir]) {
    const dir = usable(value);
    if (dir !== null && !seen.has(dir)) { seen.add(dir); out.push(dir); }
  }
  return out;
}

/** First usable directory: stored, then defaultLocation, then homeDir.
 *  Usable means a non-empty string. Returns null when none qualifies. */
export function resolveStartDir(options) {
  return startDirCandidates(options)[0] ?? null;
}

/** Breadcrumb segments for an absolute directory path, root first.
 *  Each entry is { label, path } where path is the directory that segment
 *  names. Handles POSIX (`/Users/name`) and Windows drive (`C:\\Users`)
 *  separators; a trailing separator is ignored. Returns [] for a
 *  non-string or empty value. */
export function pathSegments(dir) {
  if (typeof dir !== 'string' || dir.trim() === '') return [];
  const sep = dir.includes('\\') ? '\\' : '/';
  const parts = dir.split(/[\\/]+/).filter((part) => part !== '');
  if (parts.length === 0) return [{ label: '/', path: '/' }];
  const out = [];
  let prefix = dir.startsWith('/') ? '/' : '';
  if (prefix === '/') out.push({ label: '/', path: '/' });
  for (const part of parts) {
    if (/^[a-zA-Z]:$/.test(part) && prefix === '' && out.length === 0) {
      prefix = part + sep;
      out.push({ label: part, path: prefix });
      continue;
    }
    prefix = prefix === '' || prefix.endsWith(sep) ? prefix + part : prefix + sep + part;
    out.push({ label: part, path: prefix });
  }
  return out;
}

/** Picker entries with projects first, then alphabetical by name within
 *  each group. Does not mutate the input. */
export function sortPickerEntries(entries) {
  return [...entries].sort((a, b) => {
    if (Boolean(a.isProject) !== Boolean(b.isProject)) return a.isProject ? -1 : 1;
    return String(a.name).localeCompare(String(b.name));
  });
}

/** Entries whose name contains the query, case-insensitive. A blank
 *  query returns every entry. */
export function filterPickerEntries(entries, query) {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (q === '') return entries;
  return entries.filter((e) => String(e.name).toLowerCase().includes(q));
}
