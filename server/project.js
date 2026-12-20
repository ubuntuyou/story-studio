/**
 * project.js — the project model.
 *
 * Reads the Longform manifest for the binder order, maps scenes to their files,
 * and builds the scene list (titles, synopses, statuses, word counts, excerpts).
 * Filesystem work goes through vault.js and projects.js — this module never
 * imports node:fs directly.
 */
import path from 'node:path';
import {
  readNote,
  relPath,
  excerpt,
  compile,
  buildLinkIndex,
  resolveLink,
  splitFrontmatter,
  readCharactersBlock,
  joinNote,
  dominantLineEnding,
  writeTextAtomic,
  writeTextAtomicCreatingDirs,
  STUDIO_DIR,
  writeNewFile,
  removeFile,
  fileExists,
  statMtimeMs,
  readTextFile,
  listDirEntries,
} from './vault.js';
import { findManifest, sanitizeTitle, parseLongformTitle, plotSeed } from './projects.js';

export { sanitizeTitle };

/** Absolute path of the project's single root manifest (discovered by projects.js). */
export function manifestPath(dir) {
  return findManifest(dir).abs;
}

/** Manifest file mtime — the guard value the client sends back for deletes. */
export function manifestMtimeMs(dir) {
  return statMtimeMs(manifestPath(dir));
}

/** Project-relative path of the plot note for a project with the given title. */
export function plotRelPath(title) {
  return path.posix.join('Plot', `${title}.md`);
}

/**
 * Surgically append `- <title>` after the last item in the manifest's
 * longform.scenes list. Every other byte is preserved. Throws on a missing
 * scenes block; returns the new frontmatter text.
 */
export function editScenesListAppend(frontmatterText, title) {
  const eol = dominantLineEnding(frontmatterText);
  const lines = String(frontmatterText ?? '').split(/\r?\n/);
  const idx = scenesLineIndex(lines);
  if (idx === -1) throw new Error('Manifest has no scenes list.');
  // Inline empty marker (`scenes: []`) converts to block form before items are added.
  lines[idx] = lines[idx].replace(/\[\s*\]\s*$/, '').replace(/\s+$/, '');
  const scenesIndent = lines[idx].match(/^(\s*)/)[1];
  const itemIndent = scenesIndent + '  ';
  let lastItem = -1;
  for (let i = idx + 1; i < lines.length; i++) {
    if (/^\s+- /.test(lines[i])) lastItem = i;
    else if (lines[i].trim() === '') continue;
    else break;
  }
  const insertAt = lastItem === -1 ? idx + 1 : lastItem + 1;
  lines.splice(insertAt, 0, `${itemIndent}- ${title}`);
  return lines.join(eol);
}

/**
 * Surgically remove the `- <title>` entry from the manifest's longform.scenes
 * list (case-insensitive match). Every other byte is preserved. Throws when
 * the entry is absent or the block is missing.
 */
export function editScenesListRemove(frontmatterText, title) {
  const eol = dominantLineEnding(frontmatterText);
  const lines = String(frontmatterText ?? '').split(/\r?\n/);
  const idx = scenesLineIndex(lines);
  if (idx === -1) throw new Error('Manifest has no scenes list.');
  const target = String(title).toLowerCase();
  let found = -1;
  for (let i = idx + 1; i < lines.length; i++) {
    const m = lines[i].match(/^\s+- (.+?)\s*$/);
    if (!m) {
      if (lines[i].trim() === '') continue;
      break;
    }
    if (m[1].toLowerCase() === target) { found = i; break; }
  }
  if (found === -1) throw new Error(`Scene "${title}" is not in the manifest.`);
  lines.splice(found, 1);
  return lines.join(eol);
}

/**
 * Surgically rewrite the longform.scenes list lines to a new order. Each
 * item line keeps its original bytes (indentation, case, trailing whitespace);
 * only the positions change. Blank lines inside the region are preserved in
 * place; every other byte (other keys, the block end, the body) is untouched.
 * `orderedTitles` must be a permutation of the manifest's scene titles (same
 * length, no duplicates, no unknown or missing entries — case-insensitive).
 * Throws when the block is missing or the order is not a permutation.
 */
export function editScenesListOrder(frontmatterText, orderedTitles) {
  if (!Array.isArray(orderedTitles) || orderedTitles.some((t) => typeof t !== 'string' || t.trim() === '')) {
    throw new Error('Order must be an array of non-empty scene titles.');
  }
  const eol = dominantLineEnding(frontmatterText);
  const lines = String(frontmatterText ?? '').split(/\r?\n/);
  const idx = scenesLineIndex(lines);
  if (idx === -1) throw new Error('Manifest has no scenes list.');

  // Region: lines after the `scenes:` line up to the first non-blank,
  // non-item line. Blank lines are preserved in place.
  let end = idx + 1;
  while (end < lines.length) {
    const l = lines[end];
    if (/^\s+-\s+/.test(l) || l.trim() === '') end++;
    else break;
  }

  const items = [];
  for (let i = idx + 1; i < end; i++) {
    const m = lines[i].match(/^\s+-\s+(.+?)\s*$/);
    if (m) items.push({ index: i, title: m[1], used: false });
  }
  if (items.length === 0) throw new Error('Manifest has no scene entries to reorder.');

  // Permutation check (case-insensitive, mirroring editScenesListRemove).
  const available = new Map();
  for (const it of items) {
    const k = it.title.toLowerCase();
    available.set(k, (available.get(k) ?? 0) + 1);
  }
  const wanted = new Map();
  for (const t of orderedTitles) {
    const k = t.trim().toLowerCase();
    wanted.set(k, (wanted.get(k) ?? 0) + 1);
  }
  if (wanted.size !== available.size) throw new Error('Order is not a permutation of the manifest scenes.');
  for (const [k, n] of available) {
    if (wanted.get(k) !== n) throw new Error(`Order is not a permutation of the manifest scenes (mismatch on "${k}").`);
  }

  // Build the new order, consuming each current item once (the original
  // line bytes are emitted, so the rewrite is order-only).
  const ordered = [];
  for (const t of orderedTitles) {
    const k = t.trim().toLowerCase();
    const it = items.find((r) => !r.used && r.title.toLowerCase() === k);
    if (!it) throw new Error(`Scene "${t}" is not in the manifest.`);
    it.used = true;
    ordered.push(it);
  }
  if (items.some((r) => !r.used)) throw new Error('Order is missing manifest scenes.');

  const posToLine = new Map();
  items.forEach((it, i) => posToLine.set(it.index, lines[ordered[i].index]));
  const next = lines.map((l, i) => (posToLine.has(i) ? posToLine.get(i) : l));
  return next.join(eol);
}


/** Minimal shape of a scalar target value (wordTarget / dailyTarget): a
 *  bare positive integer within 1..1,000,000. Anything else reads as absent
 *  (null) — the manifest is never trusted beyond its own bytes, and a
 *  garbled key must not crash the render path. */
function parseScalarTargetValue(raw) {
  const s = String(raw ?? '').replace(/^["']|["']$/g, '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1 || n > 1_000_000) return null;
  return n;
}

/**
 * Surgically edit a scalar target key (`wordTarget` / `dailyTarget`) in the
 * manifest's longform block. The key is inserted at the end of the block
 * (before its first top-level line) or its value is replaced in place —
 * same indentation, every other byte untouched. `target` is a positive
 * integer (≤ 1,000,000) or null to clear the key (the line is removed).
 * Throws on an invalid target, a missing longform block, or more than one
 * key in the block. Returns { text, changed } — unchanged means the text is
 * returned as-is.
 */
export function editManifestKey(frontmatterText, key, target) {
  if (target !== null && (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > 1_000_000)) {
    throw new Error(`${key} must be a positive integer (≤ 1,000,000) or null to clear it.`);
  }
  const lines = String(frontmatterText ?? '').split('\n');

  let lfIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*longform:\s*$/.test(lines[i])) { lfIdx = i; break; }
  }
  if (lfIdx === -1) throw new Error('Manifest has no longform block.');

  // Block region: lines after the longform line up to the first non-blank,
  // non-indented line (or EOF). Trailing blank lines stay part of the region.
  let end = lfIdx + 1;
  while (end < lines.length) {
    const l = lines[end];
    if (l.trim() === '' || /^\s/.test(l)) { end++; continue; }
    break;
  }

  const keyRe = new RegExp(`^(\\s*)${key}:\\s*(.*?)\\s*$`);
  const matches = [];
  for (let i = lfIdx + 1; i < end; i++) {
    const m = lines[i].match(keyRe);
    if (m) matches.push({ index: i, indent: m[1], value: m[2] });
  }
  if (matches.length > 1) throw new Error(`Manifest has multiple ${key} keys. Open the manifest file in a text editor and remove the duplicate.`);

  // New lines take the line ending of the block they land in (LF or CRLF).
  const blockLines = lines.slice(lfIdx + 1, end).filter((l) => l.trim() !== '');
  const lineEnding = blockLines.some((l) => l.endsWith('\r')) ? '\r' : '';

  if (matches.length === 0) {
    if (target === null) return { text: frontmatterText, changed: false };
    // Insert after the last non-blank line in the region.
    let insertAt = lfIdx + 1;
    for (let i = lfIdx + 1; i < end; i++) {
      if (lines[i].trim() !== '') insertAt = i + 1;
    }
    // Indent of the nearest sibling top-level key in the block, else two spaces.
    let indent = '  ';
    for (let i = lfIdx + 1; i < end; i++) {
      const m = lines[i].match(/^(\s*)[^\s-]/);
      if (m) { indent = m[1]; break; }
    }
    const out = [...lines];
    out.splice(insertAt, 0, `${indent}${key}: ${target}${lineEnding}`);
    return { text: out.join('\n'), changed: true };
  }

  const { index, indent } = matches[0];
  const current = parseScalarTargetValue(matches[0].value);

  if (target === null) {
    const out = [...lines];
    out.splice(index, 1);
    return { text: out.join('\n'), changed: true };
  }
  if (current === target) return { text: frontmatterText, changed: false };
  const out = [...lines];
  out[index] = `${indent}${key}: ${target}${lineEnding}`;
  return { text: out.join('\n'), changed: true };
}

/** Surgical edit for the book-level word target (wrapper for the generic helper). */
export function editWordTarget(frontmatterText, target) {
  return editManifestKey(frontmatterText, 'wordTarget', target);
}

/** Index of the scenes marker line — the block-form `scenes:` or the inline
 * empty `scenes: []` (the only supported inline shape; any non-empty inline
 * list stays unrecognized, and readManifest refuses it honestly). */
function scenesLineIndex(lines) {
  for (let i = 0; i < lines.length; i++) {
    if (/^\s+scenes:\s*$/.test(lines[i])) return i;
    if (/^\s+scenes:\s*\[\s*\]\s*$/.test(lines[i])) return i;
  }
  return -1;
}

/** Seed file content for a new scene (frontmatter + marker + empty body). */
export function sceneSeedTemplate(title) {
  return `---\ncssclasses: [indent]\ntags: [Beats]\n---\n\n[[${title}]]\n`;
}

/** Seed file content for the (recreated) plot note. */
export function plotSeedTemplate() {
  return plotSeed();
}

/** Read the manifest: scene order, folder, title. Throws on unsupported shape. */
export function readManifest(dir) {
  const manifestAbs = manifestPath(dir);
  const text = readTextFile(manifestAbs);
  const { frontmatterText } = splitFrontmatter(text);
  if (!frontmatterText) throw new Error('Manifest has no frontmatter.');
  const lines = frontmatterText.split(/\r?\n/);
  let sceneFolder = 'Beats';
  let scenes = null;
  const scalarTargets = { wordTarget: null, dailyTarget: null };
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*sceneFolder:\s*(.+?)\s*$/);
    if (m) sceneFolder = normalizeSceneFolder(m[1].replace(/^["']|["']$/g, ''));
    for (const key of Object.keys(scalarTargets)) {
      const km = lines[i].match(new RegExp(`^\\s*${key}:\\s*(.+?)\\s*$`));
      if (km && scalarTargets[key] === null) {
        scalarTargets[key] = parseScalarTargetValue(km[1]);
      }
    }
    if (/^\s*scenes:\s*\[\s*\]\s*$/.test(lines[i])) {
      scenes = [];
    } else if (/^\s*scenes:\s*\[/.test(lines[i])) {
      throw new Error('Unsupported shape: inline scenes list (must be empty). Rewrite the manifest to the block form.');
    } else if (/^\s*scenes:\s*$/.test(lines[i])) {
      scenes = [];
      for (let j = i + 1; j < lines.length; j++) {
        const item = lines[j].match(/^\s+-\s+(.+?)\s*$/);
        if (!item) break;
        scenes.push(item[1]);
      }
    }
  }
  if (scenes === null) {
    throw new Error('Manifest has no scene list under longform.scenes.');
  }
  const title = parseLongformTitle(frontmatterText) || path.basename(dir);
  return { sceneFolder, scenes, title, wordTarget: scalarTargets.wordTarget, dailyTarget: scalarTargets.dailyTarget };
}

/** Normalize a manifest sceneFolder: strip surrounding slashes and blanks;
 *  anything empty (or '/') means the project root ('.'). Never returns an
 *  absolute path — absolute scene paths are rejected by resolveSafePath anyway. */
export function normalizeSceneFolder(folder) {
  const trimmed = String(folder ?? '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? '.' : trimmed;
}

/** Project-relative path of a scene file from the manifest. */
export function sceneRelPath(manifest, sceneName) {
  const folder = normalizeSceneFolder(manifest.sceneFolder);
  return folder === '.' ? `${sceneName}.md` : path.posix.join(folder, `${sceneName}.md`);
}

/**
 * Surgically read the `characters:` block list from a raw frontmatter text.
 * Thin wrapper over the shared reader in vault.js (the writer uses the same
 * reader, so the panel and the writer can never drift). Names keep their
 * case; quotes are stripped. Unsupported shapes (bare scalar, inline list,
 * garbled, absent) return [] — the raw bytes are never touched.
 */
export function parseCharactersList(frontmatterText) {
  const block = readCharactersBlock(frontmatterText);
  if (block.mode !== 'ok') return [];
  return block.entries
    .map((e) => e.text.trim().replace(/^["']|["']$/g, ''))
    .filter((v) => v);
}

/**
 * Resolve one `characters:` entry against the character list. Found:
 * { path, title } with the note's real title. Missing: { title: <name>,
 * missing: true } — the raw name is kept, not dropped. Matching is by
 * basename, case-insensitive, first match (mirrors the links index).
 */
export function resolveCharacterEntry(name, characters) {
  const key = String(name).trim().toLowerCase().replace(/\.md$/i, '');
  const hit = (characters ?? []).find((c) => c.title.toLowerCase() === key);
  if (!hit) return { title: String(name).trim(), missing: true };
  return { path: hit.path, title: hit.title };
}

/** One file's model: path, title, synopsis, status, word count, excerpt, characters. */
export function sceneModel(relPath, absPath, characters = []) {
  const note = readNote(absPath);
  return {
    path: relPath,
    title: path.basename(relPath, '.md'),
    synopsis: note.frontmatter.synopsis ?? null,
    status: note.frontmatter.status ?? null,
    wordCount: note.wordCount,
    excerpt: excerpt(note.body),
    mtimeMs: note.mtimeMs,
    characters: parseCharactersList(note.frontmatterText).map((name) => resolveCharacterEntry(name, characters)),
    charactersBlock: readCharactersBlock(note.frontmatterText).mode,
  };
}

/** Local calendar date (YYYY-MM-DD) of `now` — the day a daily-goal count
 *  is recorded against. */
function localDateString(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DAILY_GOAL_FILE = path.join(STUDIO_DIR, 'daily-goal.json');

/**
 * Read today's tracked words-added count from the daily-goal sidecar.
 * Missing, corrupt, or stale-date sidecars read honestly as 0 for today.
 * Returns { count, date } — date is always today (the day being measured).
 */
export function readDailyGoal(dir) {
  try {
    const raw = JSON.parse(readTextFile(path.join(dir, DAILY_GOAL_FILE)));
    const today = localDateString();
    if (raw && raw.date === today && Number.isInteger(raw.wordsAdded) && raw.wordsAdded >= 0) {
      return { count: raw.wordsAdded, date: today };
    }
  } catch {}
  return { count: 0, date: localDateString() };
}

/**
 * Record `wordsAdded` words added to any note on today (local day). The
 * sidecar is date-keyed; a stale date resets the count first. Atomic
 * temp+fsync+rename; a no-op (wordsAdded <= 0, or file already at the
 * expected content) never touches disk. Never throws — a recording failure
 * must not fail the save that produced it. Returns { ok, changed, count }.
 */
export function recordDailyGoalWrite(dir, wordsAdded) {
  if (!Number.isInteger(wordsAdded) || wordsAdded <= 0) {
    return { ok: true, changed: false, count: readDailyGoal(dir).count };
  }
  try {
    const file = path.join(dir, DAILY_GOAL_FILE);
    const today = localDateString();
    let existing = null;
    try { existing = JSON.parse(readTextFile(file)); } catch {}
    const prior = existing && existing.date === today && Number.isInteger(existing.wordsAdded) && existing.wordsAdded >= 0
      ? existing.wordsAdded : 0;
    const count = prior + wordsAdded;
    const text = JSON.stringify({ date: today, wordsAdded: count }, null, 2) + '\n';
    const result = writeTextAtomicCreatingDirs(file, text);
    return { ok: true, changed: result.changed, count };
  } catch (err) {
    console.warn(`daily goal: could not record a write: ${err.message}`);
    return { ok: false, changed: false, count: 0 };
  }
}

/**
 * Build the project model: scene list (manifest order), plot note,
 * character notes, and the wiki link index.
 */
export function buildProject(dir) {
  const manifest = readManifest(dir);

  const characters = [];
  const charDir = path.join(dir, 'Characters');
  if (fileExists(charDir)) {
    const walk = (cur) => {
      for (const entry of listDirEntries(cur)) {
        if (entry.name.startsWith('.')) continue;
        const abs = path.join(cur, entry.name);
        if (entry.isDirectory()) walk(abs);
        else if (entry.name.endsWith('.md')) {
          const rel = relPath(dir, abs);
          characters.push({ path: rel, title: path.basename(abs, '.md') });
        }
      }
    };
    walk(charDir);
  }
  characters.sort((a, b) => a.title.localeCompare(b.title));

  const scenes = [];
  for (const name of manifest.scenes) {
    const rel = sceneRelPath(manifest, name);
    const abs = path.join(dir, rel);
    if (!fileExists(abs)) {
      scenes.push({ path: rel, title: name, synopsis: null, status: null, wordCount: 0, excerpt: '', mtimeMs: null, missing: true, characters: [], charactersBlock: null });
      continue;
    }
    scenes.push(sceneModel(rel, abs, characters));
  }

  const plotRel = plotRelPath(manifest.title);
  const plotAbs = path.join(dir, plotRel);
  const plot = fileExists(plotAbs)
    ? { path: plotRel, title: path.basename(plotAbs, '.md') }
    : null;

  const { index, ambiguous } = buildLinkIndex(dir);
  const links = {};
  for (const [base, rel] of index.entries()) {
    links[base] = { path: rel, ambiguous: ambiguous.includes(base) };
  }

  const totalWords = scenes.reduce((sum, sc) => sum + (sc.wordCount ?? 0), 0);
  return { name: manifest.title, scenes, plot, characters, links, linksAmbiguous: ambiguous, totalWords, wordTarget: manifest.wordTarget, dailyGoal: {
    target: manifest.dailyTarget ?? null,
    ...readDailyGoal(dir),
  } };
}

/** Build the project with full bodies (for compile). */
export function buildProjectWithBodies(dir) {
  const project = buildProject(dir);
  project.scenes = project.scenes.map((scene) => {
    if (scene.missing) return { ...scene, body: '' };
    const abs = path.join(dir, scene.path);
    return { ...scene, body: readNote(abs).body };
  });
  return project;
}

/** Compile the manuscript string for the whole project. */
export function compileManuscript(dir) {
  const project = buildProjectWithBodies(dir);
  return compile(project);
}

export { resolveLink };

// ---------- Item management (rail editing) ----------

/**
 * Map lowercased .md basename -> first project-relative path found under
 * `dir` (recursive). Snapshots and hidden entries are skipped.
 */
function markdownBasenames(dir) {
  const out = new Map();
  if (!fileExists(dir)) return out;
  const walk = (cur) => {
    for (const entry of listDirEntries(cur)) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (entry.name === 'Snapshots') continue;
        if (cur === dir && entry.name === STUDIO_DIR) continue;
        walk(path.join(cur, entry.name));
      } else if (entry.name.toLowerCase().endsWith('.md')) {
        const base = entry.name.replace(/\.md$/i, '').toLowerCase();
        if (!out.has(base)) out.set(base, relPath(dir, path.join(cur, entry.name)));
      }
    }
  };
  walk(dir);
  return out;
}

/**
 * Create a new item. Kinds: 'scene' (file + manifest append), 'plot'
 * (fixed-name file), 'character' (root file). Returns { ok, path, title }
 * or { ok: false, reason, message, ... }.
 */
export function createItem(dir, { kind, title }) {
  if (!['scene', 'plot', 'character'].includes(kind)) {
    return { ok: false, reason: 'bad-kind', message: `Unknown kind: ${kind}` };
  }
  const manifest = readManifest(dir);

  if (kind === 'plot') {
    const rel = plotRelPath(manifest.title);
    if (fileExists(path.join(dir, rel))) {
      return { ok: false, reason: 'conflict', message: 'A plot note already exists.' };
    }
    writeNewFile(path.join(dir, rel), plotSeedTemplate());
    return { ok: true, path: rel, title: path.basename(rel, '.md') };
  }

  const s = sanitizeTitle(title);
  if (!s.ok) return { ok: false, reason: 'invalid-title', message: s.detail };

  if (kind === 'character') {
    const rel = path.posix.join('Characters', `${s.title}.md`);
    const hits = markdownBasenames(path.join(dir, 'Characters'));
    if (hits.has(s.title.toLowerCase())) {
      return { ok: false, reason: 'conflict', message: `A character named "${s.title}" already exists.` };
    }
    writeNewFile(path.join(dir, rel), '');
    return { ok: true, path: rel, title: s.title };
  }

  // scene
  const rel = sceneRelPath(manifest, s.title);
  const manifestHit = manifest.scenes.find((n) => n.toLowerCase() === s.title.toLowerCase());
  if (manifestHit) {
    return { ok: false, reason: 'conflict', message: `A scene named "${manifestHit}" already exists.` };
  }
  const fileHits = markdownBasenames(path.join(dir, manifest.sceneFolder));
  if (fileHits.has(s.title.toLowerCase())) {
    return { ok: false, reason: 'conflict', message: `A file named "${s.title}.md" already exists in ${manifest.sceneFolder}/.` };
  }

  // Manifest entry first — a file-creation failure leaves the manifest
  // pointing at an absent file (the binder's honest "missing" state), while
  // the reverse leaves an orphan file no item can reach.
  const manifestAbs = manifestPath(dir);
  const mtime = manifestMtimeMs(dir);
  const text = readTextFile(manifestAbs);
  const { frontmatterText, body } = splitFrontmatter(text);
  let newFm;
  try {
    newFm = editScenesListAppend(frontmatterText, s.title);
  } catch (err) {
    return { ok: false, reason: 'manifest-append-failed', message: `The scene list could not be updated: ${err.message}` };
  }
  const w = writeTextAtomic(manifestAbs, joinNote(newFm, body, dominantLineEnding(text)), mtime);
  if (!w.ok) {
    const why = w.reason === 'stale-mtime' ? ' the manifest changed since it was read.' : ' the manifest could not be written.';
    return { ok: false, reason: 'manifest-append-failed', message: `The scene was not added to the manifest —${why}` };
  }

  try {
    writeNewFile(path.join(dir, rel), sceneSeedTemplate(manifest.title));
  } catch (err) {
    return {
      ok: false,
      reason: 'file-create-failed',
      path: rel,
      message: `The scene was added to the manifest but the file could not be created (${err.code || err.message}). The binder marks it missing until the file appears.`,
    };
  }
  return { ok: true, path: rel, title: s.title };
}

/**
 * Remove an item. Scenes: delete the file (if present), then remove the
 * manifest entry (mtime-guarded). Plot and characters: delete the file only.
 * Returns { ok, removedFile, removedManifestEntry, message?, reason? }.
 */
export function deleteItem(dir, relPath, { expectedMtimeMs } = {}) {
  const raw = String(relPath ?? '');
  if (!raw) return { ok: false, reason: 'bad-path', message: 'path is required.' };

  // Normalize separators/redundant segments before classification — but refuse
  // any '..' segment outright: a path that escapes and re-enters the project
  // is not a legitimate item path. Normalization here collapses './' and
  // duplicate separators only, never parent-hops.
  if (path.isAbsolute(raw)) {
    return { ok: false, reason: 'bad-path', message: 'Path must be relative to the project.' };
  }
  const rawSegs = raw.replace(/\\/g, '/').split('/');
  if (rawSegs.some((seg) => seg === '..')) {
    return { ok: false, reason: 'bad-path', message: 'Path must be inside this project.' };
  }
  const norm = path.posix.normalize(raw.replace(/\\/g, '/'));
  if (norm === '' || norm === '.' || norm.startsWith('../') || norm === '..') {
    return { ok: false, reason: 'bad-path', message: 'Path must be inside this project.' };
  }
  const first = norm.split('/')[0];

  // Plot: exactly the manifest's own plot note (Plot/<Title>.md).
  let manifest;
  try {
    manifest = readManifest(dir);
  } catch (err) {
    return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` };
  }

  if (first === 'Plot') {
    // Exactly the manifest's plot note — anything else is refused.
    if (norm !== plotRelPath(manifest.title)) {
      return { ok: false, reason: 'unknown-item', message: 'Path is not the manifest’s plot note.' };
    }
    const abs = path.join(dir, norm);
    if (!fileExists(abs)) return { ok: false, reason: 'not-found', message: 'Plot note is missing.' };
    const removedFile = removeFile(abs);
    return { ok: true, removedFile, removedManifestEntry: false };
  }

  // Character: a direct .md child of Characters/.
  if (first === 'Characters') {
    const segs = norm.split('/');
    if (segs.length !== 2 || segs[1] === '' || !segs[1].toLowerCase().endsWith('.md')) {
      return { ok: false, reason: 'unknown-item', message: 'Path is not a character note.' };
    }
    const abs = path.join(dir, norm);
    if (!fileExists(abs)) return { ok: false, reason: 'not-found', message: 'Character note is missing.' };
    const removedFile = removeFile(abs);
    return { ok: true, removedFile, removedManifestEntry: false };
  }

  // Scene — the manifest is required, and the mtime guard is required.
  if (manifest.sceneFolder === '.') {
    // scenes live at the project root: exactly one segment ending in .md
    if (norm.includes('/') || !norm.toLowerCase().endsWith('.md')) {
      return { ok: false, reason: 'unknown-item', message: 'Path is not a scene in the project root.' };
    }
  } else if (first !== manifest.sceneFolder) {
    return { ok: false, reason: 'unknown-item', message: 'Path is not a scene, plot note, or character.' };
  }

  // Scoped to the manifest list: only a path that is exactly some listed
  // scene's file may be removed. This refuses the manifest itself (in every
  // sceneFolder layout), unlisted files in the scene folder, and nested
  // paths — before the mtime guard and before any deletion.
  if (!manifest.scenes.some((t) => norm === sceneRelPath(manifest, t))) {
    return { ok: false, reason: 'unknown-item', message: 'Path is not a scene listed in the manifest.' };
  }

  const title = path.basename(norm, '.md');
  if (typeof expectedMtimeMs !== 'number') {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs is required for scene removal.' };
  }

  let currentMtime;
  try { currentMtime = manifestMtimeMs(dir); }
  catch (err) { return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` }; }

  // Preflight: refuse before any deletion when the manifest changed since
  // the expected mtime — the studio must not delete files against a stale
  // view of the manifest.
  if (currentMtime !== expectedMtimeMs) {
    return {
      ok: false,
      reason: 'stale-mtime',
      message: 'The manifest changed since the project was loaded. Reload before removing the scene.',
    };
  }

  // File first, then the manifest entry (owner-confirmed order).
  const abs = path.join(dir, norm);
  let removedFile;
  try {
    removedFile = removeFile(abs);
  } catch (err) {
    return { ok: false, reason: 'file-delete-failed', message: `Could not delete ${norm}: ${err.message}` };
  }

  const manifestAbs = manifestPath(dir);
  const text = readTextFile(manifestAbs);
  const { frontmatterText, body } = splitFrontmatter(text);
  let newFm;
  try {
    newFm = editScenesListRemove(frontmatterText, title);
  } catch (err) {
    // The entry is absent or the block is broken — honest partial failure.
    return {
      ok: true,
      removedFile,
      removedManifestEntry: false,
      warning: 'File deleted; the scene is still in the manifest — the binder marks it missing until you remove it.',
    };
  }
  const w = writeTextAtomic(manifestAbs, joinNote(newFm, body, dominantLineEnding(text)), expectedMtimeMs);
  if (!w.ok) {
    if (w.reason === 'stale-mtime') {
      // Someone edited the manifest after this deletion began.
      return {
        ok: true,
        removedFile,
        removedManifestEntry: false,
        warning: 'File deleted; the scene is still in the manifest — the binder marks it missing until you remove it.',
      };
    }
    return { ok: false, reason: 'manifest-remove-failed', message: `The manifest could not be updated: ${w.reason}` };
  }

  const warning = removedFile ? undefined : 'The file was already missing; the scene was removed from the manifest.';
  return { ok: true, removedFile, removedManifestEntry: true, warning };
}

/**
 * Reorder the scene list in the manifest. Surgical rewrite of the scenes-list
 * items only — every other byte (other keys, indentation, blank lines, block
 * end, body) is preserved. mtime-guarded against `expectedMtimeMs`; refuses
 * before any write when the manifest moved since it was read. No-op writes
 * return changed: false (writeTextAtomic skips the write). Returns
 * { ok, changed, reason?, message? }.
 */
export function reorderScenes(dir, { order, expectedMtimeMs } = {}) {
  if (!Array.isArray(order) || order.some((t) => typeof t !== 'string' || t.trim() === '')) {
    return { ok: false, reason: 'bad-order', message: 'order must be an array of non-empty scene titles.' };
  }
  if (typeof expectedMtimeMs !== 'number') {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs is required for scene reorder.' };
  }

  const manifestAbs = manifestPath(dir);
  let text;
  try {
    text = readTextFile(manifestAbs);
  } catch (err) {
    return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` };
  }
  const { frontmatterText, body } = splitFrontmatter(text);
  if (!frontmatterText) {
    return { ok: false, reason: 'manifest-unreadable', message: 'The manifest has no frontmatter.' };
  }

  let newFm;
  try {
    newFm = editScenesListOrder(frontmatterText, order);
  } catch (err) {
    return { ok: false, reason: 'bad-order', message: err.message };
  }

  let currentMtime;
  try { currentMtime = manifestMtimeMs(dir); }
  catch (err) { return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` }; }

  if (currentMtime !== expectedMtimeMs) {
    return {
      ok: false,
      reason: 'stale-mtime',
      message: 'The manifest changed since the project was loaded. Reload before reordering.',
    };
  }

  const w = writeTextAtomic(manifestAbs, joinNote(newFm, body, dominantLineEnding(text)), expectedMtimeMs);
  if (!w.ok) {
    if (w.reason === 'stale-mtime') {
      return {
        ok: false,
        reason: 'stale-mtime',
        message: 'The manifest changed since the project was loaded. Reload before reordering.',
      };
    }
    return { ok: false, reason: 'manifest-write-failed', message: 'The manifest could not be written.' };
  }
  return { ok: true, changed: w.changed };
}

/**
 * Set (or clear) a scalar target key (`wordTarget` / `dailyTarget`) in the
 * manifest. Surgical rewrite of that key only — every other byte is
 * preserved. mtime-guarded against `expectedMtimeMs`; refuses before any
 * write when the manifest moved since it was read. No-op writes return
 * changed: false (writeTextAtomic skips the write). Returns
 * { ok, changed, <key>, reason?, message? }.
 */
export function setManifestKey(dir, key, { target, expectedMtimeMs } = {}) {
  if (target === undefined) {
    return { ok: false, reason: 'bad-target', message: 'target is required — a positive integer (≤ 1,000,000) or null to clear it.' };
  }
  if (target !== null && (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > 1_000_000)) {
    return { ok: false, reason: 'bad-target', message: 'target must be a positive integer (≤ 1,000,000) or null to clear it.' };
  }
  if (typeof expectedMtimeMs !== 'number') {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs is required.' };
  }

  const manifestAbs = manifestPath(dir);
  let text;
  try {
    text = readTextFile(manifestAbs);
  } catch (err) {
    return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` };
  }
  const { frontmatterText, body } = splitFrontmatter(text);
  if (!frontmatterText) {
    return { ok: false, reason: 'manifest-unreadable', message: 'The manifest has no frontmatter.' };
  }

  let edited;
  try {
    edited = editManifestKey(frontmatterText, key, target);
  } catch (err) {
    // An invalid target is already rejected above — anything left is a
    // structural manifest problem (missing block, duplicate key).
    return { ok: false, reason: 'manifest-unreadable', message: err.message };
  }
  if (!edited.changed) {
    return { ok: true, changed: false, [key]: target };
  }

  let currentMtime;
  try { currentMtime = manifestMtimeMs(dir); }
  catch (err) { return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` }; }

  if (currentMtime !== expectedMtimeMs) {
    return {
      ok: false,
      reason: 'stale-mtime',
      message: 'The manifest changed since the project was loaded. Reload before updating the target.',
    };
  }

  const w = writeTextAtomic(manifestAbs, joinNote(edited.text, body, dominantLineEnding(text)), expectedMtimeMs);
  if (!w.ok) {
    if (w.reason === 'stale-mtime') {
      return {
        ok: false,
        reason: 'stale-mtime',
        message: 'The manifest changed since the project was loaded. Reload before updating the target.',
      };
    }
    return { ok: false, reason: 'manifest-write-failed', message: 'The manifest could not be written.' };
  }
  return { ok: true, changed: true, [key]: target };
}

/** Set (or clear) the book-level word target. */
export function setWordTarget(dir, opts = {}) {
  return setManifestKey(dir, 'wordTarget', opts);
}

/** Set (or clear) the daily word target. */
export function setDailyTarget(dir, opts = {}) {
  return setManifestKey(dir, 'dailyTarget', opts);
}

/**
 * Ensure `sceneTitle` is present in the manifest's scenes list, in block form.
 * Used at save time after an external actor (e.g. the Longform plugin) has
 * rewritten the manifest to an inline empty `scenes: []`. Returns
 * { ok: true, restored: boolean } — restored=false when already listed (no write).
 * Never removes entries: removal stays the explicit delete path.
 */
export function ensureSceneListed(dir, { title, path: rel } = {}) {
  if (typeof title !== 'string' || title.trim() === '') {
    return { ok: false, reason: 'invalid-title', message: 'A scene title is required.' };
  }
  // Sanitize before any use — a newline or forbidden character in a title
  // would inject manifest lines or break the scenes list.
  const s = sanitizeTitle(title);
  if (!s.ok) {
    return { ok: false, reason: 'invalid-title', message: s.detail };
  }
  if (typeof rel !== 'string' || rel.trim() === '') {
    return { ok: false, reason: 'bad-path', message: 'A scene path is required.' };
  }
  const normalized = path.posix.normalize(rel.replace(/\\/g, '/'));
  if (normalized === '' || normalized === '.' || normalized.startsWith('../') || normalized === '..') {
    return { ok: false, reason: 'bad-path', message: 'A scene path is required.' };
  }
  const manifest = readManifest(dir);
  const target = s.title;
  // Only a scene file in the manifest's scene folder may be stitched in.
  if (normalized !== sceneRelPath(manifest, target)) {
    return { ok: false, reason: 'unknown-item', message: 'Path is not a scene in the manifest’s scene folder.' };
  }
  const abs = path.join(dir, normalized);
  if (!fileExists(abs)) {
    return { ok: false, reason: 'not-found', message: 'Scene file does not exist.' };
  }
  if (manifest.scenes.some((sc) => sc.toLowerCase() === target.toLowerCase())) {
    return { ok: true, restored: false };
  }
  const manifestAbs = manifestPath(dir);
  const expectedMtime = statMtimeMs(manifestAbs);
  const text = readTextFile(manifestAbs);
  const { frontmatterText, body } = splitFrontmatter(text);
  let newFm;
  try {
    newFm = editScenesListAppend(frontmatterText, target);
  } catch (err) {
    return { ok: false, reason: 'manifest-append-failed', message: `The scenes list could not be updated: ${err.message}` };
  }
  const w = writeTextAtomic(manifestAbs, joinNote(newFm, body, dominantLineEnding(text)), expectedMtime);
  if (!w.ok) {
    return { ok: false, reason: w.reason || 'manifest-write-failed', message: 'The manifest could not be updated right now.' };
  }
  return { ok: true, restored: true };
}
