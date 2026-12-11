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
  joinNote,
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
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*sceneFolder:\s*(.+?)\s*$/);
    if (m) sceneFolder = m[1].replace(/^["']|["']$/g, '');
    if (/^\s*scenes:\s*$/.test(lines[i])) {
      scenes = [];
      for (let j = i + 1; j < lines.length; j++) {
        const item = lines[j].match(/^\s+-\s+(.+?)\s*$/);
        if (!item) break;
        scenes.push(item[1]);
      }
      break;
    }
  }
  if (scenes === null) {
    throw new Error('Manifest has no scene list under longform.scenes.');
  }
  return { sceneFolder, scenes };
}

/** Project-relative path of a scene file from the manifest. */
export function sceneRelPath(manifest, sceneName) {
  return path.join(manifest.sceneFolder, `${sceneName}.md`);
}

/** One file's model: path, title, synopsis, status, word count, excerpt. */
export function sceneModel(relPath, absPath) {
  const note = readNote(absPath);
  return {
    path: relPath,
    title: path.basename(relPath, '.md'),
    synopsis: note.frontmatter.synopsis ?? null,
    status: note.frontmatter.status ?? null,
    wordCount: note.wordCount,
    excerpt: excerpt(note.body),
    mtimeMs: note.mtimeMs,
  };
}

/**
 * Build the project model: scene list (manifest order), plot note,
 * character notes, and the wiki link index.
 */
export function buildProject(vaultPath) {
  const dir = projectDir(vaultPath);
  const manifest = readManifest(vaultPath);

  const scenes = [];
  for (const name of manifest.scenes) {
    const rel = sceneRelPath(manifest, name);
    const abs = path.join(dir, rel);
    if (!fs.existsSync(abs)) {
      scenes.push({ path: rel, title: name, synopsis: null, status: null, wordCount: 0, excerpt: '', mtimeMs: null, missing: true });
      continue;
    }
    scenes.push(sceneModel(rel, abs));
  }

  const plotAbs = path.join(dir, 'Plot', "Winter's Fire.md");
  const plot = fs.existsSync(plotAbs)
    ? { path: path.join('Plot', "Winter's Fire.md"), title: path.basename(plotAbs, '.md') }
    : null;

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

  const { index, ambiguous } = buildLinkIndex(vaultPath);
  const links = {};
  for (const [base, rel] of index.entries()) {
    links[base] = { path: rel, ambiguous: ambiguous.includes(base) };
  }

  return { name: "Winter's Fire", scenes, plot, characters, links, linksAmbiguous: ambiguous };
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
