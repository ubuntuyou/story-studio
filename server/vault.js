/**
 * vault.js — the only server module that touches the filesystem.
 *
 * Hides: surgical note read/write, frontmatter targeted edit, wiki link
 * resolution, word count, excerpt, and compile. Everything else calls this
 * module. See DISCOVERY_vault.md.
 */
import fs from 'node:fs';
import path from 'node:path';

const PROJECT_REL = "Winter's Fire";

export function projectDir(vaultPath) {
  return path.join(vaultPath, PROJECT_REL);
}

/**
 * Resolve `rel` against the project dir. Rejects anything that escapes the
 * project folder: absolute paths, "..", symlink escapes.
 * Returns the absolute path (lexically resolved). Throws on escape.
 */
export function resolveSafePath(vaultPath, rel) {
  if (typeof rel !== 'string' || rel.length === 0) {
    throw new Error('Path must be a non-empty string.');
  }
  if (path.isAbsolute(rel) || rel.includes('\0')) {
    throw new Error(`Refusing absolute or invalid path: ${rel}`);
  }
  const dir = projectDir(vaultPath);
  const realDir = fs.realpathSync(dir);
  const abs = path.resolve(realDir, rel);
  if (abs !== realDir && !abs.startsWith(realDir + path.sep)) {
    throw new Error(`Path escapes the project folder: ${rel}`);
  }
  let cur = abs;
  for (;;) {
    try {
      const r = fs.realpathSync(cur);
      if (r !== realDir && !r.startsWith(realDir + path.sep)) {
        throw new Error(`Path escapes the project folder: ${rel}`);
      }
      return abs;
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
        const parent = path.dirname(cur);
        if (parent === cur) throw new Error(`Path escapes the project folder: ${rel}`);
        cur = parent;
      } else {
        throw err;
      }
    }
  }
}

/**
 * Split a note into its frontmatter and body.
 * Returns { frontmatterText, body, hasFrontmatter }. frontmatterText excludes
 * the delimiters and is kept raw (never re-serialized).
 */
export function splitFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)([\s\S]*)$/);
  if (!m) return { frontmatterText: null, body: text, hasFrontmatter: false };
  return { frontmatterText: m[1], body: m[3], hasFrontmatter: true };
}

/** Reassemble a note from frontmatter text + body. Byte-identical when unchanged. */
export function joinNote(frontmatterText, body) {
  if (frontmatterText === null || frontmatterText === undefined) return body;
  return `---\n${frontmatterText}\n---\n${body}`;
}

/**
 * Read a note: { frontmatter, body, mtimeMs, wordCount }.
 * `frontmatter` maps top-level keys to single-line scalar values (null when
 * absent or non-scalar). Only the frontmatter's own bytes are ever trusted.
 */
export function readNote(absPath) {
  const text = fs.readFileSync(absPath, 'utf8');
  const { frontmatterText, body } = splitFrontmatter(text);
  return {
    frontmatter: parseFrontmatterScalars(frontmatterText || ''),
    body,
    mtimeMs: fs.statSync(absPath).mtimeMs,
    wordCount: countWords(body),
  };
}

function parseFrontmatterScalars(fmText) {
  const out = {};
  if (!fmText) return out;
  for (const rawLine of fmText.split(/\r?\n/)) {
    if (!rawLine || /^\s/.test(rawLine)) continue; // nested/list line
    const m = rawLine.match(/^([A-Za-z0-9_-]+):(?:\s*(.*))?$/);
    if (!m) continue;
    let val = (m[2] || '').trim();
    if (val === '' || /^[|>]/.test(val)) { out[m[1]] = null; continue; }
    out[m[1]] = val.replace(/^["']|["']$/g, '');
  }
  return out;
}

/** Keep an inline scalar readable when it is safe; double-quote otherwise. */
function yamlScalar(v) {
  const s = String(v);
  const safe = /^[A-Za-z0-9][A-Za-z0-9 \-_.,'’!?%&()\/]*$/.test(s) && !s.includes(': ');
  if (safe) return s;
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Apply targeted frontmatter edits. Each key's value is a string or null
 * (null clears the value, leaving a `key:` line). Returns the new frontmatter
 * text. Block/multi-line values are refused rather than corrupted.
 */
export function editFrontmatter(fmText, edits) {
  const lines = (fmText ?? '').split(/\r?\n/);
  for (const [key, newValue] of Object.entries(edits)) {
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (new RegExp(`^${key}:`).test(lines[i])) { idx = i; break; }
    }
    if (idx === -1) {
      // Key absent: insert before the first nested (indented) or stop-at-next-key line.
      const addition = newValue === null ? `${key}:` : `${key}: ${yamlScalar(newValue)}`;
      lines.push(addition);
      continue;
    }
    const rest = lines[idx].slice(lines[idx].indexOf(':') + 1).trim();
    if (/^[|>]/.test(rest)) {
      throw new Error(`Refusing to edit ${key}: block scalar values are unsupported.`);
    }
    // Multi-line scalar: an indented continuation line belongs to the value.
    const nextLine = lines[idx + 1];
    if (rest === '' && nextLine !== undefined && /^\s/.test(nextLine)) {
      throw new Error(`Refusing to edit ${key}: multi-line value is unsupported.`);
    }
    lines[idx] = newValue === null ? `${key}:` : `${key}: ${yamlScalar(newValue)}`;
  }
  return lines.join('\n');
}

/**
 * True when `key` appears as the start of a frontmatter line.
 */
function frontmatterHasKey(fmText, key) {
  const re = new RegExp(`^${key}:`);
  return String(fmText ?? '').split(/\r?\n/).some((line) => re.test(line));
}

/**
 * Atomic write of `newContent` to `absPath`. Temp file in the same directory,
 * fsync, rename — the original is never replaced in place. When
 * `expectedMtimeMs` is provided, the file's mtime is checked first and a
 * mismatch returns { ok: false, reason: 'stale-mtime' }. No-op writes
 * (identical content) return { ok: true, changed: false } and never touch
 * the file.
 */
export function writeTextAtomic(absPath, newContent, expectedMtimeMs) {
  const stat = fs.statSync(absPath);
  if (typeof expectedMtimeMs === 'number' && stat.mtimeMs !== expectedMtimeMs) {
    return { ok: false, reason: 'stale-mtime' };
  }
  const original = fs.readFileSync(absPath, 'utf8');
  if (original === newContent) {
    return { ok: true, changed: false };
  }

  const dir = path.dirname(absPath);
  const tmp = path.join(dir, `.tmp-${path.basename(absPath)}.${process.pid}`);
  fs.writeFileSync(tmp, newContent, { encoding: 'utf8', mode: stat.mode });
  const fd = fs.openSync(tmp, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, absPath);

  return { ok: true, changed: true, mtimeMs: fs.statSync(absPath).mtimeMs };
}

/**
 * Create a new file exclusively. Throws EEXIST when the file exists — callers
 * check for duplicates first, this is the race guard. Returns the new file's
 * mtimeMs.
 */
export function writeNewFile(absPath, text) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const fd = fs.openSync(absPath, 'wx');
  try {
    fs.writeFileSync(fd, text, { encoding: 'utf8' });
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return { ok: true, mtimeMs: fs.statSync(absPath).mtimeMs };
}

/**
 * Delete a file. Returns true when removed, false when it was already absent.
 * Other errors propagate.
 */
export function removeFile(absPath) {
  try {
    fs.rmSync(absPath);
    return true;
  } catch (err) {
    if (err.code === 'ENOENT') return false;
    throw err;
  }
}

/**
 * Atomic surgical write. Splits the note, replaces the body and/or edits the
 * requested frontmatter keys, then delegates the write to writeTextAtomic.
 * Refuses when the file's mtime does not match `expectedMtimeMs`. No-op
 * writes (identical content) return { ok: true, changed: false }.
 */
export function writeNote(absPath, { body, synopsis, status }, expectedMtimeMs) {
  if (typeof expectedMtimeMs !== 'number') {
    throw new Error('expectedMtimeMs is required.');
  }

  const original = fs.readFileSync(absPath, 'utf8');
  const { frontmatterText, body: originalBody } = splitFrontmatter(original);

  // Skip null-valued keys that don't exist yet — "leave unset" is a valid
  // client intent (an empty status field), not a request to add an empty key.
  const fmEdits = {};
  for (const [k, v] of [['synopsis', synopsis], ['status', status]]) {
    if (v === undefined) continue;
    if (v === null && !frontmatterHasKey(frontmatterText, k)) continue;
    fmEdits[k] = v;
  }
  let newFm = frontmatterText;
  if (Object.keys(fmEdits).length > 0) {
    newFm = editFrontmatter(frontmatterText ?? '', fmEdits);
  }

  const newBody = body !== undefined ? String(body) : originalBody;
  const newText = joinNote(newFm, newBody);

  const result = writeTextAtomic(absPath, newText, expectedMtimeMs);
  if (!result.ok) return result;
  return { ...result, wordCount: countWords(newBody) };
}

/**
 * Build a basename index (lowercased, sans ".md") → project-relative path.
 * First match wins; ambiguous names are flagged. Snapshots and hidden dirs
 * are skipped.
 */
export function buildLinkIndex(vaultPath, projectRel = "Winter's Fire") {
  const dir = path.join(vaultPath, projectRel);
  const index = new Map();
  const ambiguous = [];
  const walk = (cur) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const abs = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'Snapshots') continue;
        walk(abs);
      } else if (entry.name.endsWith('.md')) {
        const rel = path.relative(dir, abs);
        const base = entry.name.replace(/\.md$/i, '').toLowerCase();
        if (index.has(base)) {
          if (index.get(base) !== rel) ambiguous.push(base);
        } else {
          index.set(base, rel);
        }
      }
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return { index, ambiguous };
}

/**
 * Resolve a wiki link name. First match wins; ambiguous names are flagged.
 * Returns { path, ambiguous } (both null/false when unresolved).
 */
export function resolveLink(name, linkIndex) {
  if (!linkIndex) return { path: null, ambiguous: false };
  const base = String(name).trim().toLowerCase().replace(/\.md$/i, '');
  const rel = linkIndex.index.get(base);
  if (!rel) return { path: null, ambiguous: false };
  return { path: rel, ambiguous: linkIndex.ambiguous.includes(base) };
}

function stripToText(s) {
  // Fenced code blocks drop entirely.
  s = s.replace(/```[\s\S]*?```/g, ' ');
  // Images -> alt text.
  s = s.replaceAll('![', '[').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Inline links -> link text.
  s = s.replace(/\[([^]]+)\]\([^)]*\)/g, '$1 ');
  // Wiki links -> alias or target text.
  s = s.split(/\r?\n/).map((line) => {
    let t = line.trim();
    if (/^#{1,6}\s+/.test(t)) return ''; // heading lines are structure, not prose
    if (/^\[\[[^\]]+\]\]$/.test(t)) return '';
    // A wiki-link marker leading the line (e.g. a project-title marker) is
    // dropped; links mid-sentence keep their text.
    const m = t.match(/^\[\[[^\]]+\]\]\s*/);
    if (m) t = t.slice(m[0].length);
    return t.replace(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => ` ${alias ?? target} `);
  }).join('\n');
  // HTML tags -> nothing.
  s = s.replace(/<[^>]+>/g, ' ');
  return s;
}

function toPlainWords(s) {
  s = s
    .replace(/^#{1,6}\s+/gm, '')
    .split(/\r?\n+/)
    .map((line) => line.replace(/^\s*[-*+]\s+/, '').replace(/^\s*\d+\.\s+/, ''))
    .join(' ');
  s = s.replaceAll('[', ' ').replaceAll(']', ' ');
  s = s .replace(/[*_~`]/g, ' ');
  return s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
}

/** Strip Markdown syntax and wiki link brackets, then count words. */
export function countWords(text) {
  if (!text) return 0;
  return toPlainWords(stripToText(text)).length;
}

/** Prose excerpt: first ~240 chars of a body, word-boundary cut. */
export function excerpt(body, max = 240) {
  if (!body) return '';
  const words = toPlainWords(stripToText(body));
  let flat = words.join(' ');
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ')).trimEnd()}…`;
}

/**
 * Join the scene bodies in binder order into one manuscript string.
 * Each scene contributes a level-2 heading of its title, then its body.
 */
/**
 * Drop leading title-marker lines from a scene body: pure wiki-link lines and
 * heading lines at the top of the body. The binder-level `## Title` heading
 * already names the scene; the source file's own title markers would duplicate it.
 */
function stripLeadingTitleLines(body) {
  const lines = String(body || '').split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    if (t === '') { i++; continue; }
    if (/^\[\[[^\]]+\]\]$/.test(t)) { i++; continue; } // pure title marker
    if (/^#{1,6}\s+/.test(t)) {
      const heading = t.replace(/^#{1,6}\s*/, '').trim();
      // Drop any heading line in the leading block (scene title convention).
      if (heading.length > 0) { i++; continue; }
    }
    break;
  }
  return lines.slice(i).join('\n').trimStart();
}

export function compile(project) {
  const parts = [];
  for (const scene of project.scenes) {
    parts.push(`## ${scene.title}\n\n${stripLeadingTitleLines(scene.body || '').trimEnd()}`);
  }
  return parts.join('\n\n') + '\n';
}
