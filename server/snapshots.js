/**
 * snapshots.js — capture, list, browse, and restore last-saved manuscript state.
 *
 * One module owns the whole concept. Filesystem access stays in vault.js;
 * this module resolves and guards every path before touching disk.
 *
 * Layout (inside the project dir):
 *   Studio/snapshots/<timestamp>-<slug>.md
 *
 * File format — human-readable header + fenced base64 payload:
 *   # Snapshot — <project name>
 *   Created: <ISO createdAt>
 *   Scenes: <n>
 *   Words: <n>
 *   Note: <optional, may be blank>
 *
 *   <!-- story-studio:payload -->
 *   <base64(JSON [{ title, path, body }])>
 *   <!-- /story-studio:payload -->
 *
 * A snapshot is immutable once written: create is exclusive (never overwrite),
 * restore never rewrites the snapshot itself.
 */
import path from 'node:path';
import { resolveSafePath, readNote, writeTextAtomic, writeNewFile, splitFrontmatter, joinNote, dominantLineEnding, countWords, compile, fileExists, statMtimeMs, readTextFile, listDirEntries, realpathOf, STUDIO_DIR } from './vault.js';
import { readManifest, sceneRelPath } from './project.js';

export const SNAPSHOTS_DIR = path.posix.join(STUDIO_DIR, 'snapshots');

const PAYLOAD_OPEN = '<!-- story-studio:payload -->';
const PAYLOAD_CLOSE = '<!-- /story-studio:payload -->';

function snapshotDir(dir) {
  return path.join(dir, SNAPSHOTS_DIR);
}

function filenameFor(createdAt) {
  const d = new Date(createdAt);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${stamp}.md`;
}

function encodePayload(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

function decodePayload(text) {
  const open = text.indexOf(PAYLOAD_OPEN);
  const close = text.indexOf(PAYLOAD_CLOSE);
  if (open === -1 || close === -1 || close < open) {
    throw new Error('Snapshot payload block not found — refusing to parse a garbled snapshot.');
  }
  const b64 = text.slice(open + PAYLOAD_OPEN.length, close).trim();
  if (!b64) throw new Error('Snapshot payload is empty — refusing to parse a garbled snapshot.');
  let json;
  try {
    json = Buffer.from(b64, 'base64').toString('utf8');
  } catch (err) {
    throw new Error(`Snapshot payload is not valid base64 — refusing to parse: ${err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    throw new Error(`Snapshot payload is not valid JSON — refusing to parse: ${err.message}`);
  }
  if (!Array.isArray(parsed) || parsed.some((e) => !e || typeof e !== 'object' || typeof e.title !== 'string' || typeof e.path !== 'string' || typeof e.body !== 'string')) {
    throw new Error('Snapshot payload has an unexpected shape — refusing to parse.');
  }
  return parsed;
}

function parseHeader(text) {
  const header = { createdAt: null, scenes: 0, words: 0, note: null };
  // Only the region above the payload block is parsed as a header.
  const head = text.slice(0, text.indexOf(PAYLOAD_OPEN) === -1 ? text.length : text.indexOf(PAYLOAD_OPEN));
  for (const line of head.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z ]+):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].trim().toLowerCase();
    const value = m[2].trim();
    if (key === 'created') header.createdAt = value || null;
    else if (key === 'scenes') header.scenes = Number.isInteger(Number(value)) ? Number(value) : 0;
    else if (key === 'words') header.words = Number.isInteger(Number(value)) ? Number(value) : 0;
    else if (key === 'note') header.note = value || null;
  }
  return header;
}

function headerFor(createdAt, scenes, words, note, title) {
  const lines = [
    `# Snapshot — ${title}`,
    `Created: ${createdAt}`,
    `Scenes: ${scenes}`,
    `Words: ${words}`,
    `Note: ${note ?? ''}`,
  ];
  return lines.join('\n') + '\n';
}

/** Write the snapshot file exclusively; never overwrite. Returns { path, createdAt, words, scenes }. */
export function createSnapshot(dir, { note } = {}) {
  if (note !== undefined && note !== null && typeof note !== 'string') {
    return { ok: false, reason: 'bad-note', message: 'note must be a string.' };
  }
  const trimmed = note == null ? null : String(note).trim();
  if (trimmed && trimmed.length > 200) {
    return { ok: false, reason: 'bad-note', message: 'note must be at most 200 characters.' };
  }

  const manifest = readManifest(dir);
  const payload = [];
  const missing = [];
  for (const name of manifest.scenes) {
    const rel = sceneRelPath(manifest, name);
    const abs = path.join(dir, rel);
    if (!fileExists(abs)) { missing.push(rel); continue; }
    const noteRead = readNote(abs);
    payload.push({ title: name, path: rel, body: noteRead.body });
  }
  if (missing.length > 0) {
    return { ok: false, reason: 'missing-scenes', message: `Cannot snapshot — scene file(s) missing on disk: ${missing.join(', ')}` };
  }

  const createdAt = new Date().toISOString();
  const words = payload.reduce((sum, p) => sum + countWords(p.body), 0);
  const text = headerFor(createdAt, payload.length, words, trimmed, manifest.title) + `\n${PAYLOAD_OPEN}\n${encodePayload(payload)}\n${PAYLOAD_CLOSE}\n`;

  const name = filenameFor(createdAt);
  const rel = path.posix.join(SNAPSHOTS_DIR, name);
  const abs = path.join(dir, rel);
  try {
    writeNewFile(abs, text);
  } catch (err) {
    if (err.code === 'EEXIST') {
      return { ok: false, reason: 'collision', message: 'A snapshot already exists for this second — try again in a moment.' };
    }
    return { ok: false, reason: 'write-failed', message: `Could not write the snapshot: ${err.message}` };
  }
  return { ok: true, path: rel, createdAt, words, scenes: payload.length };
}

/** List snapshots. Never returns payloads. */
export function listSnapshots(dir) {
  const snapDir = snapshotDir(dir);
  if (!fileExists(snapDir)) return [];
  const out = [];
  for (const entry of listDirEntries(snapDir).map((e) => e.name)) {
    if (!entry.endsWith('.md')) continue;
    const rel = path.posix.join(SNAPSHOTS_DIR, entry);
    const abs = path.join(snapDir, entry);
    let header = null;
    try { header = parseHeader(readTextFile(abs)); } catch {}
    out.push({
      path: rel,
      createdAt: header?.createdAt ?? null,
      words: header?.words ?? null,
      scenes: header?.scenes ?? null,
      note: header?.note ?? null,
      unreadable: header == null,
    });
  }
  out.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
  return out;
}

/** Resolve and guard a snapshot rel path. Throws on escape. */
function resolveSnapshotRel(dir, rel) {
  if (typeof rel !== 'string' || rel.length === 0) throw new Error('path is required.');
  const abs = resolveSafePath(dir, rel);
  // resolveSafePath returns the realpath-resolved absolute path;
  // compare it against the realpath of the project dir so symlinked temp dirs work.
  const realProject = realpathOf(dir);
  const parts = path.relative(realProject, abs).split(path.sep);
  if (parts.length !== 3 || parts[0] !== STUDIO_DIR || parts[1] !== 'snapshots' || !parts[2].endsWith('.md') || parts[2].includes('..')) {
    throw new Error('Snapshot path must be a .md file inside Studio/snapshots/.');
  }
  return abs;
}

function readSnapshot(dir, rel) {
  const abs = resolveSnapshotRel(dir, rel);
  if (!fileExists(abs)) throw new Error('Snapshot not found.');
  const text = readTextFile(abs);
  const payload = decodePayload(text);
  const header = parseHeader(text);
  return { abs, text, payload, header };
}

/** Browse one snapshot: returns { header, manuscript } where manuscript is the
 *  re-compiled markdown (same shape as GET /api/manuscript). */
export function getSnapshot(dir, rel) {
  const { header, payload } = readSnapshot(dir, rel);
  const project = { scenes: payload.map((p) => ({ title: p.title, body: p.body })) };
  return { ok: true, header, manuscript: compile(project), scenes: payload };
}

/**
 * Pure comparison of a snapshot payload against a "baseline" — the current
 * project state or a previous snapshot's payload. No fs access; the caller
 * supplies `baseline` as [{ title, path, words }].
 *
 * Rows are keyed by path: one per snapshot scene (payload order), then one per
 * baseline-only scene — added in the baseline (never for vs-previous where
 * the missing direction means "dropped by this snapshot"; totals stay honest
 * either way). Status: 'missing' = snapshot had content, baseline does not;
 * 'added' = new in the baseline, absent from the snapshot; 'unchanged' |
 * 'grew' | 'shrunk' otherwise. `mode` is 'current' or 'previous'; it controls
 * the absent-in-baseline rendering only.
 */
export function comparePayloads(payload, baseline = [], { mode = 'current' } = {}) {
  const baselineByPath = new Map(baseline.map((s) => [s.path, s]));
  const rows = payload.map((entry) => {
    const snapshotWords = countWords(entry.body);
    const base = baselineByPath.get(entry.path);
    if (!base) {
      return { title: entry.title, path: entry.path, snapshotWords, currentWords: null, delta: null, status: mode === 'previous' ? 'added' : 'missing' };
    }
    const currentWords = base.words;
    // new side minus old side, either way the comparison runs:
    //   current  -> now (baseline) minus snapshot (payload)
    //   previous -> this snapshot (payload, latest) minus previous (baseline)
    const delta = mode === 'previous' ? snapshotWords - currentWords : currentWords - snapshotWords;
    const status = delta === 0 ? 'unchanged' : delta > 0 ? 'grew' : 'shrunk';
    return { title: entry.title, path: entry.path, snapshotWords, currentWords, delta, status };
  });
  if (mode === 'current') {
    const payloadPaths = new Set(payload.map((p) => p.path));
    for (const base of baseline) {
      if (payloadPaths.has(base.path)) continue;
      rows.push({ title: base.title, path: base.path, snapshotWords: 0, currentWords: base.words, delta: base.words, status: 'added' });
    }
  }
  const snapshotWords = rows.reduce((sum, r) => sum + r.snapshotWords, 0);
  const currentWords = rows.reduce((sum, r) => sum + (r.currentWords ?? 0), 0);
  return {
    scenes: rows,
    total: { snapshotWords, currentWords, delta: mode === 'previous' ? snapshotWords - currentWords : currentWords - snapshotWords },
    missing: rows.filter((r) => r.status === 'missing').length,
  };
}

/**
 * Compare a snapshot against the current project (or, with mode:'previous',
 * against the previous snapshot the caller passes as `currentCounts`). Reads
 * only — never writes. Throws on bad path or unparseable payload.
 */
export function compareSnapshot(dir, rel, { currentCounts = [], mode = 'current' } = {}) {
  const { payload, header } = readSnapshot(dir, rel);
  const { scenes: rows, total, missing } = comparePayloads(payload, currentCounts, { mode });
  return {
    ok: true,
    snapshot: {
      path: rel,
      createdAt: header?.createdAt ?? null,
      note: header?.note ?? null,
      words: header?.words ?? null,
      scenes: header?.scenes ?? null,
    },
    scenes: rows,
    total,
    missing,
  };
}

/**
 * Restore a snapshot (all scenes, or the `scenes` subset). All-or-nothing on
 * preflight: if any in-scope scene's current mtime differs from the
 * client-sent expected value, nothing is written and the caller gets 409.
 * Writes are per-file atomic; a per-file failure is reported honestly.
 */
/**
 * Payload validation. Every entry must resolve safely inside the project
 * (escape check, whole payload). Only the entries being restored must also be
 * scenes in the current manifest, so one departed scene does not block a
 * per-scene restore of another. A whole-book restore keeps the strict rule.
 */
function validatePayloadPaths(dir, payload, inScope) {
  for (const entry of payload) {
    try {
      resolveSafePath(dir, entry.path);
    } catch {
      return { ok: false, reason: 'bad-payload', message: 'Snapshot contains a path that escapes the project — restore refused.' };
    }
  }
  const manifest = readManifest(dir);
  const currentPaths = new Set(manifest.scenes.map((name) => sceneRelPath(manifest, name)));
  for (const entry of inScope) {
    if (!currentPaths.has(entry.path)) {
      return { ok: false, reason: 'bad-payload', message: `Scene "${entry.title}" is not a current manifest scene — restore refused.` };
    }
  }
  return { ok: true };
}

export function restoreSnapshot(dir, { path: rel, sceneMtimes = {}, scenes } = {}) {
  if (typeof rel !== 'string' || rel.length === 0) return { ok: false, reason: 'bad-path', message: 'path is required.' };
  if (scenes !== undefined && !Array.isArray(scenes)) {
    return { ok: false, reason: 'bad-payload', message: 'scenes must be an array of scene paths.' };
  }
  const { payload } = readSnapshot(dir, rel);

  const inScope = scenes === undefined
    ? payload
    : payload.filter((p) => scenes.includes(p.path));

  const validity = validatePayloadPaths(dir, payload, inScope);
  if (!validity.ok) return { ok: false, reason: validity.reason, message: validity.message };

  if (inScope.length === 0) {
    return { ok: false, reason: 'bad-scope', message: 'No matching scenes in the snapshot.' };
  }

  // Preflight — no writes until every in-scope scene checks out.
  for (const scene of inScope) {
    const expected = sceneMtimes[scene.path];
    if (typeof expected !== 'number') {
      return { ok: false, reason: 'stale-mtime', message: `No expected mtime for "${scene.title}" — refresh the project before restoring.` };
    }
    const abs = path.join(dir, scene.path);
    let stat;
    try { stat = { mtimeMs: statMtimeMs(abs) }; } catch (err) {
      if (err.code === 'ENOENT') {
        return { ok: false, reason: 'missing-scene', message: `Scene "${scene.title}" is missing on disk — restore refused.` };
      }
      throw err;
    }
    if (stat.mtimeMs !== expected) {
      return { ok: false, reason: 'stale-mtime', message: `Scene "${scene.title}" changed since it was loaded. Reload before restoring.` };
    }
  }

  const restored = [];
  const warnings = [];
  for (const scene of inScope) {
    const abs = path.join(dir, scene.path);
    try {
      const original = readTextFile(abs);
      const { frontmatterText, body: originalBody } = splitFrontmatter(original);
      if (originalBody === scene.body) { restored.push(scene.title); continue; } // already identical
      const newText = joinNote(frontmatterText, scene.body, dominantLineEnding(original));
      const result = writeTextAtomic(abs, newText, sceneMtimes[scene.path]);
      if (!result.ok) {
        warnings.push(`Scene "${scene.title}" changed on disk during the restore — left unchanged.`);
        continue;
      }
      restored.push(scene.title);
    } catch (err) {
      warnings.push(`Scene "${scene.title}" could not be written: ${err.message}`);
    }
  }

  const ok = warnings.length === 0;
  return { ok: true, restored, warning: warnings.length ? warnings.join(' ') : undefined, okPartial: !ok };
}

/** Test hook: expose snapshot paths without filesystem access. */
export const _internals = { SNAPSHOTS_DIR, encodePayload, decodePayload, parseHeader, filenameFor };
