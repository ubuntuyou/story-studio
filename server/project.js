/**
 * project.js — the project model.
 *
 * Reads the Longform manifest for the binder order, maps scenes to their files,
 * and builds the scene list (titles, synopses, statuses, word counts, excerpts).
 * The only other deep module that touches the filesystem is vault.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  projectDir,
  readNote,
  excerpt,
  compile,
  buildLinkIndex,
  resolveLink,
  splitFrontmatter,
  readCharactersBlock,
  joinNote,
  dominantLineEnding,
  writeTextAtomic,
  writeNewFile,
  removeFile,
} from './vault.js';

export const MANIFEST_NAME = "Winter's Fire Manuscript.md";

export const PLOT_RELPATH = path.join('Plot', "Winter's Fire.md");

/** Absolute path of the Longform manifest. */
export function manifestPath(vaultPath) {
  return path.join(projectDir(vaultPath), MANIFEST_NAME);
}

/** Manifest file mtime — the guard value the client sends back for deletes. */
export function manifestMtimeMs(vaultPath) {
  return fs.statSync(manifestPath(vaultPath)).mtimeMs;
}

/**
 * Validate and normalize a new item title. Whitespace collapsed; requires
 * 1-80 chars, no `/\:*?"<>|` or control characters, no trailing dot. Returns
 * { ok: true, title } or { ok: false, detail }.
 */
export function sanitizeTitle(raw) {
  if (typeof raw !== 'string') return { ok: false, detail: 'Title is required.' };
  const title = raw.trim().replace(/\s+/g, ' ');
  if (title.length === 0) return { ok: false, detail: 'Title is required.' };
  if (title.length > 80) return  { ok: false, detail: 'Title must be at most 80 characters.' };
  if (/[\/\\:*?"<>|\x00-\x1f\x7f]/.test(title)) {
    return { ok: false, detail: 'Title must not contain / \ : * ? " < > | or control characters.' };
  }
  if (title.endsWith('.')) return { ok: false, detail: 'Title must not end with a dot.' };
  return { ok: true, title };
}

/**
 * Surgically append `- <title>` after the last item in the manifest's
 * longform.scenes list. Every other byte is preserved. Throws on a missing
 * scenes block; returns the new frontmatter text.
 */
export function editScenesListAppend(frontmatterText, title) {
  const lines = String(frontmatterText ?? '').split('\n');
  const idx = scenesLineIndex(lines);
  if (idx === -1) throw new Error('Manifest has no scenes list.');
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
  return lines.join('\n');
}

/**
 * Surgically remove the `- <title>` entry from the manifest's longform.scenes
 * list (case-insensitive match). Every other byte is preserved. Throws when
 * the entry is absent or the block is missing.
 */
export function editScenesListRemove(frontmatterText, title) {
  const lines = String(frontmatterText ?? '').split('\n');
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
  return lines.join('\n');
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
  const lines = String(frontmatterText ?? '').split('\n');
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
  return next.join('\n');
}


/** Minimal shape of a wordTarget value: a bare positive integer within
 *  1..1,000,000. Anything else reads as absent (null) — the manifest is
 *  never trusted beyond its own bytes, and a garbled key must not crash
 *  the render path. */
function parseWordTargetValue(raw) {
  const s = String(raw ?? '').replace(/^["']|["']$/g, '').trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1 || n > 1_000_000) return null;
  return n;
}

/**
 * Surgically edit the `wordTarget` key in the manifest's longform block.
 * The key is inserted at the end of the block (before its first top-level
 * line) or its value is replaced in place — same indentation, every other
 * byte untouched. `target` is a positive integer (≤ 1,000,000) or null to
 * clear the key (the line is removed). Throws on an invalid target, a
 * missing longform block, or more than one wordTarget key in the block.
 * Returns { text, changed } — unchanged means the text is returned as-is.
 */
export function editWordTarget(frontmatterText, target) {
  if (target !== null && (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > 1_000_000)) {
    throw new Error('wordTarget must be a positive integer (≤ 1,000,000) or null to clear it.');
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

  const matches = [];
  for (let i = lfIdx + 1; i < end; i++) {
    const m = lines[i].match(/^(\s*)wordTarget:\s*(.*?)\s*$/);
    if (m) matches.push({ index: i, indent: m[1], value: m[2] });
  }
  if (matches.length > 1) throw new Error('Manifest has multiple wordTarget keys; fix it in Obsidian.');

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
    out.splice(insertAt, 0, `${indent}wordTarget: ${target}${lineEnding}`);
    return { text: out.join('\n'), changed: true };
  }

  const { index, indent, value } = matches[0];
  const current = parseWordTargetValue(value);

  if (target === null) {
    const out = [...lines];
    out.splice(index, 1);
    return { text: out.join('\n'), changed: true };
  }
  if (current === target) return { text: frontmatterText, changed: false };
  const out = [...lines];
  out[index] = `${indent}wordTarget: ${target}${lineEnding}`;
  return { text: out.join('\n'), changed: true };
}

function scenesLineIndex(lines) {
  for (let i = 0; i < lines.length; i++) {
    if (/^\s+scenes:\s*$/.test(lines[i])) return i;
  }
  return -1;
}

/** Seed file content for a new scene (frontmatter + marker + empty body). */
export function sceneSeedTemplate() {
  return `---\ncssclasses: [indent]\ntags: [Beats]\n---\n\n[[Winter's Fire]]\n`;
}

/** Seed file content for the (recreated) plot note. */
export function plotSeedTemplate() {
  return `---\ntags: [Plot]\n---\n`;
}

/** Read the manifest: scene order, folder, title. Throws on unsupported shape. */
export function readManifest(vaultPath) {
  const manifestAbs = path.join(projectDir(vaultPath), MANIFEST_NAME);
  const text = fs.readFileSync(manifestAbs, 'utf8');
  const { frontmatterText } = splitFrontmatter(text);
  if (!frontmatterText) throw new Error('Manifest has no frontmatter.');
  const lines = frontmatterText.split(/\r?\n/);
  let sceneFolder = 'Beats';
  let scenes = null;
  let wordTarget = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*sceneFolder:\s*(.+?)\s*$/);
    if (m) sceneFolder = m[1].replace(/^["']|["']$/g, '');
    const wm = lines[i].match(/^\s*wordTarget:\s*(.+?)\s*$/);
    if (wm && wordTarget === null) {
      wordTarget = parseWordTargetValue(wm[1]);
    }
    if (/^\s*scenes:\s*$/.test(lines[i])) {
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
  return { sceneFolder, scenes, wordTarget };
}

/** Project-relative path of a scene file from the manifest. */
export function sceneRelPath(manifest, sceneName) {
  return path.join(manifest.sceneFolder, `${sceneName}.md`);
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

/**
 * Build the project model: scene list (manifest order), plot note,
 * character notes, and the wiki link index.
 */
export function buildProject(vaultPath) {
  const dir = projectDir(vaultPath);
  const manifest = readManifest(vaultPath);

  const characters = [];
  const charDir = path.join(dir, 'Characters');
  if (fs.existsSync(charDir)) {
    const walk = (cur) => {
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const abs = path.join(cur, entry.name);
        if (entry.isDirectory()) walk(abs);
        else if (entry.name.endsWith('.md')) {
          const rel = path.relative(dir, abs);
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
    if (!fs.existsSync(abs)) {
      scenes.push({ path: rel, title: name, synopsis: null, status: null, wordCount: 0, excerpt: '', mtimeMs: null, missing: true, characters: [], charactersBlock: null });
      continue;
    }
    scenes.push(sceneModel(rel, abs, characters));
  }

  const plotAbs = path.join(dir, 'Plot', "Winter's Fire.md");
  const plot = fs.existsSync(plotAbs)
    ? { path: path.join('Plot', "Winter's Fire.md"), title: path.basename(plotAbs, '.md') }
    : null;

  const { index, ambiguous } = buildLinkIndex(vaultPath);
  const links = {};
  for (const [base, rel] of index.entries()) {
    links[base] = { path: rel, ambiguous: ambiguous.includes(base) };
  }

  const totalWords = scenes.reduce((sum, sc) => sum + (sc.wordCount ?? 0), 0);
  return { name: "Winter's Fire", scenes, plot, characters, links, linksAmbiguous: ambiguous, totalWords, wordTarget: manifest.wordTarget };
}

/** Build the project with full bodies (for compile). */
export function buildProjectWithBodies(vaultPath) {
  const project = buildProject(vaultPath);
  const dir = projectDir(vaultPath);
  project.scenes = project.scenes.map((scene) => {
    if (scene.missing) return { ...scene, body: '' };
    const abs = path.join(dir, scene.path);
    return { ...scene, body: readNote(abs).body };
  });
  return project;
}

/** Compile the manuscript string for the whole project. */
export function compileManuscript(vaultPath) {
  const project = buildProjectWithBodies(vaultPath);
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
  if (!fs.existsSync(dir)) return out;
  const walk = (cur) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        if (entry.name === 'Snapshots') continue;
        walk(path.join(cur, entry.name));
      } else if (entry.name.toLowerCase().endsWith('.md')) {
        const base = entry.name.replace(/\.md$/i, '').toLowerCase();
        if (!out.has(base)) out.set(base, path.relative(dir, path.join(cur, entry.name)));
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
export function createItem(vaultPath, { kind, title }) {
  if (!['scene', 'plot', 'character'].includes(kind)) {
    return { ok: false, reason: 'bad-kind', message: `Unknown kind: ${kind}` };
  }
  const dir = projectDir(vaultPath);
  const manifest = readManifest(vaultPath);

  if (kind === 'plot') {
    const rel = PLOT_RELPATH;
    if (fs.existsSync(path.join(dir, rel))) {
      return { ok: false, reason: 'conflict', message: 'A plot note already exists.' };
    }
    writeNewFile(path.join(dir, rel), plotSeedTemplate());
    return { ok: true, path: rel, title: path.basename(rel, '.md') };
  }

  const s = sanitizeTitle(title);
  if (!s.ok) return { ok: false, reason: 'invalid-title', message: s.detail };

  if (kind === 'character') {
    const rel = path.join('Characters', `${s.title}.md`);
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
  const manifestAbs = manifestPath(vaultPath);
  const mtime = manifestMtimeMs(vaultPath);
  const text = fs.readFileSync(manifestAbs, 'utf8');
  const { frontmatterText, body } = splitFrontmatter(text);
  let newFm;
  try {
    newFm = editScenesListAppend(frontmatterText, s.title);
  } catch (err) {
    return { ok: false, reason: 'manifest-append-failed', message: `The scene list could not be updated: ${err.message}` };
  }
  const w = writeTextAtomic(manifestAbs, joinNote(newFm, body), mtime);
  if (!w.ok) {
    const why = w.reason === 'stale-mtime' ? ' the manifest changed since it was read.' : ' the manifest could not be written.';
    return { ok: false, reason: 'manifest-append-failed', message: `The scene was not added to the manifest —${why}` };
  }

  try {
    writeNewFile(path.join(dir, rel), sceneSeedTemplate());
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
export function deleteItem(vaultPath, relPath, { expectedMtimeMs } = {}) {
  const dir = projectDir(vaultPath);
  const norm = String(relPath ?? '').replace(/\\/g, '/');
  const first = norm.split('/')[0];
  if (!norm) return { ok: false, reason: 'bad-path', message: 'path is required.' };

  if (first === 'Plot') {
    const abs = path.join(dir, norm);
    if (!fs.existsSync(abs)) return { ok: false, reason: 'not-found', message: 'Plot note is missing.' };
    const removedFile = removeFile(abs);
    return { ok: true, removedFile, removedManifestEntry: false };
  }

  if (first === 'Characters') {
    const abs = path.join(dir, norm);
    if (!fs.existsSync(abs)) return { ok: false, reason: 'not-found', message: 'Character note is missing.' };
    const removedFile = removeFile(abs);
    return { ok: true, removedFile, removedManifestEntry: false };
  }

  // Scene — the manifest is required, and the mtime guard is required.
  let manifest;
  try {
    manifest = readManifest(vaultPath);
  } catch (err) {
    return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` };
  }
  if (first !== manifest.sceneFolder) {
    return { ok: false, reason: 'unknown-item', message: 'Path is not a scene, plot note, or character.' };
  }

  const title = path.basename(norm, '.md');
  if (typeof expectedMtimeMs !== 'number') {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs is required for scene removal.' };
  }

  let currentMtime;
  try { currentMtime = manifestMtimeMs(vaultPath); }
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

  const manifestAbs = manifestPath(vaultPath);
  const text = fs.readFileSync(manifestAbs, 'utf8');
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
  const w = writeTextAtomic(manifestAbs, joinNote(newFm, body), expectedMtimeMs);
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
export function reorderScenes(vaultPath, { order, expectedMtimeMs } = {}) {
  if (!Array.isArray(order) || order.some((t) => typeof t !== 'string' || t.trim() === '')) {
    return { ok: false, reason: 'bad-order', message: 'order must be an array of non-empty scene titles.' };
  }
  if (typeof expectedMtimeMs !== 'number') {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs is required for scene reorder.' };
  }

  const manifestAbs = manifestPath(vaultPath);
  let text;
  try {
    text = fs.readFileSync(manifestAbs, 'utf8');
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
  try { currentMtime = manifestMtimeMs(vaultPath); }
  catch (err) { return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` }; }

  if (currentMtime !== expectedMtimeMs) {
    return {
      ok: false,
      reason: 'stale-mtime',
      message: 'The manifest changed since the project was loaded. Reload before reordering.',
    };
  }

  const w = writeTextAtomic(manifestAbs, joinNote(newFm, body), expectedMtimeMs);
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
 * Set (or clear) the book-level word target. Surgical rewrite of the
 * `wordTarget` key in the manifest's longform block — every other byte is
 * preserved. mtime-guarded against `expectedMtimeMs`; refuses before any
 * write when the manifest moved since it was read. No-op writes return
 * changed: false (writeTextAtomic skips the write). Returns
 * { ok, changed, wordTarget, reason?, message? }.
 */
export function setWordTarget(vaultPath, { target, expectedMtimeMs } = {}) {
  if (target === undefined) {
    return { ok: false, reason: 'bad-target', message: 'target is required — a positive integer (≤ 1,000,000) or null to clear it.' };
  }
  if (target !== null && (typeof target !== 'number' || !Number.isInteger(target) || target < 1 || target > 1_000_000)) {
    return { ok: false, reason: 'bad-target', message: 'target must be a positive integer (≤ 1,000,000) or null to clear it.' };
  }
  if (typeof expectedMtimeMs !== 'number') {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs is required.' };
  }

  const manifestAbs = manifestPath(vaultPath);
  let text;
  try {
    text = fs.readFileSync(manifestAbs, 'utf8');
  } catch (err) {
    return { ok: false, reason: 'manifest-unreadable', message: `The manifest could not be read: ${err.message}` };
  }
  const { frontmatterText, body } = splitFrontmatter(text);
  if (!frontmatterText) {
    return { ok: false, reason: 'manifest-unreadable', message: 'The manifest has no frontmatter.' };
  }

  let edited;
  try {
    edited = editWordTarget(frontmatterText, target);
  } catch (err) {
    // An invalid target is already rejected above — anything left is a
    // structural manifest problem (missing block, duplicate key).
    return { ok: false, reason: 'manifest-unreadable', message: err.message };
  }
  if (!edited.changed) {
    return { ok: true, changed: false, wordTarget: target };
  }

  let currentMtime;
  try { currentMtime = manifestMtimeMs(vaultPath); }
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
  return { ok: true, changed: true, wordTarget: target };
}
