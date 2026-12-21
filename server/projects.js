/**
 * projects.js — the project model's project-level side.
 *
 * One module owns how a writing project folder is recognized, validated,
 * browsed, and created. A project is a folder on disk holding exactly one
 * root `*.md` whose frontmatter carries a `longform:` block; the folder name
 * is not the title (the manifest's `longform.title` wins, else the folder
 * basename). Filesystem access stays in this module and vault.js; notes,
 * manifests, snapshots, and static files go through vault.js.
 */
import fs from 'node:fs';
import path from 'node:path';
import { splitFrontmatter, writeNewFile } from './vault.js';

/**
 * Validate and normalize a new project title. Same contract as the item
 * titles: required, 1–80 chars, no `/\:*?"<>|` or control characters, no
 * trailing dot. Returns { ok: true, title } or { ok: false, detail }.
 */
export function sanitizeTitle(raw) {
  if (typeof raw !== 'string') return { ok: false, detail: 'Title is required.' };
  const title = raw.trim().replace(/\s+/g, ' ');
  if (title.length === 0) return { ok: false, detail: 'Title is required.' };
  if (title.length > 80) return  { ok: false, detail: 'Title must be at most 80 characters.' };
  if (/[\/\\:*?"<>|\x00-\x1f\x7f]/.test(title)) {
    return { ok: false, detail: 'Title must not contain / \\ : * ? " < > | or control characters.' };
  }
  if (title.endsWith('.')) return { ok: false, detail: 'Title must not end with a dot.' };
  return { ok: true, title };
}

/** A contiguous longform block region: the `longform:` line itself plus every
 *  following non-blank, indented line. Returns the lines, or null. */
function longformRegion(lines) {
  const idx = lines.findIndex((l) => /^\s*longform:\s*$/.test(l));
  if (idx === -1) return null;
  const out = [];
  for (let i = idx + 1; i < lines.length; i++) {
    const l = lines[i];
    if (l.trim() === '') continue;
    if (!/^\s/.test(l)) break;
    out.push(l);
  }
  return out;
}

/** Read the manifest's `longform.title` (case-insensitive key, same shape as
 *  the readers in project.js) or null when absent/unparseable. */
export function parseLongformTitle(frontmatterText) {
  const region = longformRegion(String(frontmatterText ?? '').split(/\r?\n/));
  if (!region) return null;
  for (const line of region) {
    const m = line.match(/^\s*title:\s*(.+?)\s*$/i);
    if (m && m[1] !== '') return m[1].replace(/^["']|["']$/g, '');
  }
  return null;
}

/** An empty `scenes:` list reads as [] (the manifest has the block but no items). */
function hasManifest(text) {
  const { frontmatterText } = splitFrontmatter(text ?? '');
  return frontmatterText !== null && longformRegion(frontmatterText.split(/\r?\n/)) !== null;
}

/**
 * List the root `*.md` files of a directory that carry a parseable longform
 * block. Never scans subfolders. Unreadable files are reported, not thrown.
 */
export function listManifests(dir) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    const abs = path.join(dir, entry.name);
    let text;
    try {
      text = fs.readFileSync(abs, 'utf8');
    } catch (err) {
      out.push({ name: entry.name, abs: null, ok: false, reason: `unreadable: ${err.message}` });
      continue;
    }
    if (hasManifest(text)) out.push({ name: entry.name, abs, ok: true });
  }
  return out;
}

/**
 * Find the single root manifest of a project dir. Throws an Error whose
 * message is an honest refusal reason.
 */
export function findManifest(dir) {
  const manifests = listManifests(dir);
  const usable = manifests.filter((m) => m.ok);
  const unreadable = manifests.filter((m) => !m.ok);
  if (usable.length === 0) {
    if (unreadable.length > 0) {
      throw new Error(`Not a project — ${unreadable.map((m) => m.name).join(', ')} could not be read.`);
    }
    throw new Error('Not a project — no root *.md with a longform: block was found.');
  }
  if (usable.length > 1) {
    throw new Error(`Not a project — expected exactly one root manifest, found ${usable.map((m) => m.name).join(', ')}.`);
  }
  return usable[0];
}

/**
 * True when `realDir` (already realpath-resolved) is `root` or inside it.
 * A null root allows every folder. The QA server sets a root so a remembered
 * real-vault path can never open in a fixture session. A root folder that
 * does not exist allows nothing.
 */
export function isWithinRoot(realDir, root) {
  if (root === null || root === undefined || root === '') return true;
  let realRoot;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    return false;
  }
  const rel = path.relative(realRoot, realDir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Validate a project folder. Returns { ok: true, dir, manifestAbs, manifestName, title }
 * or { ok: false, error }. The returned dir is the realpath-resolved absolute
 * path (same discipline as resolveSafePath).
 */
export function resolveProject(rawPath, { root = null } = {}) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    return { ok: false, error: 'A project path is required.' };
  }
  const trimmed = rawPath.trim();
  if (!path.isAbsolute(trimmed)) {
    return { ok: false, error: 'Project path must be an absolute path.' };
  }
  let real;
  try {
    real = fs.realpathSync(trimmed);
  } catch {
    return { ok: false, error: 'Project folder does not exist.' };
  }
  let stat;
  try {
    stat = fs.statSync(real);
  } catch (err) {
    return { ok: false, error: `Project folder is unreadable: ${err.message}` };
  }
  if (!stat.isDirectory()) {
    return { ok: false, error: 'Project path is not a directory.' };
  }
  if (!isWithinRoot(real, root)) {
    return { ok: false, error: 'Project folder is outside the allowed root.' };
  }
  let discovered;
  try {
    discovered = findManifest(real);
  } catch (err) {
    return { ok: false, error: err.message };
  }
  const { frontmatterText } = splitFrontmatter(fs.readFileSync(discovered.abs, 'utf8'));
  const title = parseLongformTitle(frontmatterText) || path.basename(real);
  return { ok: true, dir: real, manifestAbs: discovered.abs, manifestName: discovered.name, title };
}

/** One line of YAML scalar quoting (double-quoted with escapes). */
function yamlQuote(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function manifestSeed(title, preset) {
  const lines = [
    '---',
    'longform:',
    '  format: scenes',
    `  title: ${yamlQuote(title)}`,
    '  sceneFolder: Beats',
    '  scenes:',
  ];
  if (preset !== undefined && preset !== null) lines.push(`  wordTarget: ${preset.wordTarget}`);
  lines.push('---', '');
  return lines.join('\n');
}

export function plotSeed() {
  return '---\ntags: [Plot]\n---\n';
}

/**
 * Create a new project: fresh folder `<location>/<Title>/` holding the
 * manifest, a Plot note, and empty Characters/ + Beats/. Exclusive create —
 * refuses with reason 'collision' when the folder exists. Never overwrites.
 *
 * Optional `preset: { name, wordTarget }` writes the manifest's wordTarget
 * line only — no scenes, prose, or synopsis text is invented, and no other
 * key is touched. Default (no preset) is byte-identical to the no-preset seed.
 * Returns { ok: true, dir, title, manifestPath } or { ok: false, reason, message }.
 */
export function createProject({ title, location, defaultLocation, preset, root = null } = {}) {
  const s = sanitizeTitle(title);
  if (!s.ok) return { ok: false, reason: 'invalid-title', message: s.detail };

  if (preset !== undefined && preset !== null) {
    const valid = preset !== null && typeof preset === 'object' && !Array.isArray(preset)
      && typeof preset.name === 'string' && preset.name.trim() !== ''
      && typeof preset.wordTarget === 'number' && Number.isInteger(preset.wordTarget)
      && preset.wordTarget >= 1 && preset.wordTarget <= 1_000_000;
    if (!valid) {
      return { ok: false, reason: 'invalid-preset', message: 'preset must be { name: string, wordTarget: a positive integer (≤ 1,000,000) }.' };
    }
  }

  const loc = location === undefined || location === null || String(location).trim() === ''
    ? defaultLocation
    : String(location).trim();
  if (typeof loc !== 'string' || loc === '') {
    return { ok: false, reason: 'invalid-location', message: 'A location is required.' };
  }
  if (!path.isAbsolute(loc)) {
    return { ok: false, reason: 'invalid-location', message: 'Location must be an absolute directory path.' };
  }
  let realLoc;
  try {
    realLoc = fs.realpathSync(loc);
  } catch {
    return { ok: false, reason: 'invalid-location', message: 'Location does not exist.' };
  }
  let locStat;
  try {
    locStat = fs.statSync(realLoc);
  } catch {
    return { ok: false, reason: 'invalid-location', message: 'Location is unreadable.' };
  }
  if (!locStat.isDirectory()) {
    return { ok: false, reason: 'invalid-location', message: 'Location is not a directory.' };
  }
  if (!isWithinRoot(realLoc, root)) {
    return { ok: false, reason: 'invalid-location', message: 'Location is outside the allowed root.' };
  }

  const dir = path.join(realLoc, s.title);
  if (fs.existsSync(dir)) {
    return { ok: false, reason: 'collision', message: `A project named "${s.title}" already exists in ${realLoc}.` };
  }
  try {
    fs.mkdirSync(dir);
  } catch (err) {
    if (err.code === 'EEXIST') {
      return { ok: false, reason: 'collision', message: `A project named "${s.title}" already exists in ${realLoc}.` };
    }
    return { ok: false, reason: 'create-failed', message: `Could not create the project folder: ${err.message}` };
  }

  const manifestAbs = path.join(dir, `${s.title} Manuscript.md`);
  try {
    writeNewFile(manifestAbs, manifestSeed(s.title, preset ?? null));
    writeNewFile(path.join(dir, 'Plot', `${s.title}.md`), plotSeed());
    fs.mkdirSync(path.join(dir, 'Characters'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'Beats'), { recursive: true });
  } catch (err) {
    return { ok: false, reason: 'create-failed', message: `The project folder was created but the scaffold did not complete: ${err.message}` };
  }
  return { ok: true, dir, title: s.title, manifestPath: manifestAbs };
}

/**
 * Immediate child directories of an absolute path, alphabetical, plus a `..`
 * entry when not at the filesystem root. Never returns files or anything
 * deeper. Missing/unreadable directory → honest refusal.
 */
export function browseDir(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    return { ok: false, error: 'A directory path is required.' };
  }
  const trimmed = rawPath.trim();
  if (!path.isAbsolute(trimmed)) {
    return { ok: false, error: 'Directory path must be an absolute path.' };
  }
  let real;
  try {
    real = fs.realpathSync(trimmed);
  } catch {
    return { ok: false, error: 'Directory does not exist.' };
  }
  let stat;
  try {
    stat = fs.statSync(real);
  } catch {
    return { ok: false, error: 'Directory is unreadable.' };
  }
  if (!stat.isDirectory()) {
    return { ok: false, error: 'Path is not a directory.' };
  }
  let names;
  try {
    names = fs.readdirSync(real, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
  } catch (err) {
    return { ok: false, error: `Directory is unreadable: ${err.message}` };
  }
  const entries = names.map((name) => ({ name, path: path.join(real, name) }));
  const parent = path.dirname(real);
  const hasParent = parent !== real;
  return { ok: true, current: real, parent: hasParent ? parent : null, entries };
}

