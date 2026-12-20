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
