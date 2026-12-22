/**
 * vault.js — the only server module that touches the filesystem for notes,
 * manifests, snapshots, and static assets (with projects.js for project
 * lifecycle). Everything else calls this module. See docs/discovery/DISCOVERY_vault.md.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Visible folder inside a project that holds studio-owned data (timeline,
 *  daily goal, snapshots). Visible so vault sync carries it. */
export const STUDIO_DIR = 'Studio';

/**
 * Resolve `rel` against the project dir. Rejects anything that escapes the
 * project folder: absolute paths, "..", symlink escapes.
 * Returns the absolute path (lexically resolved). Throws on escape.
 */
export function resolveSafePath(dir, rel) {
  if (typeof rel !== 'string' || rel.length === 0) {
    throw new Error('Path must be a non-empty string.');
  }
  if (path.isAbsolute(rel) || rel.includes('\0')) {
    throw new Error(`Refusing absolute or invalid path: ${rel}`);
  }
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

/**
  * Reassemble a note from frontmatter text + body. Byte-identical when unchanged.
  * `ending` is the line ending used for the delimiters — the raw frontmatter
  * text keeps its own bytes. Defaults to '\n' (existing callers pass nothing).
  */
export function joinNote(frontmatterText, body, ending = '\n') {
  if (frontmatterText === null || frontmatterText === undefined) return body;
  return `---${ending}${frontmatterText}${ending}---${ending}${body}`;
}

/**
  * The line ending a raw text most uses: '\r\n' when CRLF lines outnumber
  * lone LFs, else '\n'. Used to write new file content with the file's own
  * ending instead of forcing LF.
  */
export function dominantLineEnding(text) {
  const s = String(text ?? '');
  const crlf = (s.match(/\r\n/g) ?? []).length;
  const totalLf = (s.match(/\n/g) ?? []).length - crlf;
  return crlf > totalLf ? '\r\n' : '\n';
}

/**
  * Surgically read the `characters:` block list from a raw frontmatter text.
  * Returns one of:
  *  - { mode: 'absent' }                  — no `characters:` line
  *  - { mode: 'garbled', reason }         — line carries a value, duplicates,
  *                                           or has indented non-entry lines
  *  - { mode: 'ok', lines, idx, entries } — empty `characters:` line with
  *                                           only `- <name>` entries in between.
  * `lines` is `fmText` split on LF/CRLF (0-based indices into the caller's
  * own array shape; the caller re-joins with the detected ending). `entries`
  * are the raw list items: { index, indent, text }. This is the ONLY reader of
  * the block — the read path and the write path share it so the panel and the
  * writer can never drift.
  */
export function readCharactersBlock(fmText) {
  const lines = String(fmText ?? '').split(/\r?\n/);
  const idx = lines.findIndex((l) => /^\s*characters:/.test(l));
  if (idx === -1) return { mode: 'absent', lines, entries: [], indent: '', idx: -1, blockEnd: -1 };
  const colon = lines[idx].indexOf(':');
  const after = lines[idx].slice(colon + 1).trim();
  if (after !== '') {
    return { mode: 'garbled', lines, entries: [], indent: '', idx, blockEnd: -1, reason: `characters: line carries a value ("${after}"); only an empty characters: line is writable` };
  }
  const duplicate = lines.findIndex((l, i) => i > idx && /^\s*characters:/.test(l));
  if (duplicate !== -1) {
    return { mode: 'garbled', lines, entries: [], indent: '', idx, blockEnd: -1, reason: 'multiple characters: lines present' };
  }
  const indent = (lines[idx].match(/^(\s*)/) || ['', ''])[1];
  const entries = [];
  let blockEnd = -1;
  for (let j = idx + 1; j < lines.length; j++) {
    const line = lines[j];
    if (line.trim() === '') continue;
    const m = line.match(/^(\s+)-\s+(.+?)\s*$/);
    if (m) {
      entries.push({ index: j, indent: m[1], text: m[2] });
      continue;
    }
    if (/^\s/.test(line)) {
      return { mode: 'garbled', lines, entries, indent, idx, blockEnd: -1, reason: 'indented lines that are not list entries are present' };
    }
    blockEnd = j; // first top-level line ends the block
    break;
  }
  return { mode: 'ok', lines, entries, indent, idx, blockEnd };
}

const ENTRY_QUOTE = /^["']|["']$/g;

function normalizeEntry(name) {
  return String(name).trim().replace(/\.md$/i, '').replace(ENTRY_QUOTE, '').toLowerCase();
}

/**
  * Validate a character name written raw into a block list. Rejects names the
  * rail forbids (same shape): no / \ : * ? " < > | or control characters, no
  * newlines, max 80 chars. Returns the trimmed name.
  */
function validateCharacterName(name, kind) {
  if (typeof name !== 'string') throw new Error(`characters: ${kind} must be a string.`);
  const trimmed = name.trim();
  if (!trimmed) throw new Error(`characters: ${kind} must not be empty.`);
  if (trimmed.length > 80) throw new Error('characters: name too long (80 max).');
  if (/[\r\n]/.test(trimmed)) throw new Error(`characters: ${kind} must not contain newlines.`);
  if (/^-/.test(trimmed)) {
    throw new Error(`characters: name must not start with "-": ${trimmed}`);
  }
  if (/[\/\\:*?"<>|]/.test(trimmed) || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error('characters: name contains a character the rail forbids (/ \\ : * ? " < > | or control characters).');
  }
  return trimmed;
}

/**
  * Surgically edit the `characters:` block of a raw frontmatter text.
  *  - add:    inserts a new entry at the end of the block (or creates the
  *            block at the end of the frontmatter when absent)
  *  - remove: removes the first entry whose normalized form matches
  *
  * Returns the new frontmatter text, preserving every other byte (other keys,
  * blank lines, ordering) and the detected line ending. Throws on a garbled
  * block or an unmatchable remove. Adding a name already present is a no-op:
  * returns the text unchanged.
  */
export function editCharactersList(fmText, { add, remove } = {}) {
  if (add === undefined && remove === undefined) throw new Error('characters: provide add or remove.');
  if (add !== undefined && remove !== undefined) throw new Error('characters: provide only one of add or remove per write.');

  const addName = add === undefined ? undefined : validateCharacterName(add, 'add');
  const removeName = remove === undefined ? undefined : validateCharacterName(remove, 'remove');

  // The block, if written, owns the whole frontmatter when nothing else is there.
  const ending = dominantLineEnding(fmText);
  const block = readCharactersBlock(fmText);

  if (addName !== undefined) {
    if (block.mode === 'garbled') throw new Error(`The characters: block cannot be edited safely: ${block.reason}. Fix the scene file in a text editor.`);
    if (block.entries.some((e) => normalizeEntry(e.text) === normalizeEntry(addName))) {
      return fmText; // already present — no-op
    }
    const indent = block.entries.length > 0
      ? block.entries[block.entries.length - 1].indent
      : (block.mode === 'ok' ? `${block.indent}  ` : '  ');
    const newLine = `${indent}- ${addName}`;
    if (block.mode === 'absent') {
      // Append the block at the end of the frontmatter (before the delimiter).
      // Split into lines and push the block there; a trailing newline in the
      // base is a trailing empty line, which is preserved as a blank line.
      const lines2 = String(fmText ?? '').split(/\r?\n/);
      if (lines2.length > 0 && lines2[lines2.length - 1] === '') lines2.pop();
      lines2.push('characters:', newLine);
      return lines2.join(ending);
    }
    const lines = [...block.lines];
    const insertAt = block.entries.length > 0 ? block.entries[block.entries.length - 1].index + 1 : block.idx + 1;
    lines.splice(insertAt, 0, newLine);
    return lines.join(ending);
  }

  // remove
  if (block.mode === 'garbled') throw new Error(`The characters: block cannot be edited safely: ${block.reason}. Fix the scene file in a text editor.`);
  const target = normalizeEntry(removeName);
  const match = block.entries.find((e) => normalizeEntry(e.text) === target);
  if (!match) throw new Error(`characters: "${removeName}" is not in the characters: block.`);
  const lines = [...block.lines];
  lines.splice(match.index, 1);
  return lines.join(ending);
}

/**
 * Read a note: { frontmatter, frontmatterText, body, mtimeMs, wordCount }.
 * `frontmatter` maps top-level keys to single-line scalar values (null when
 * absent or non-scalar). `frontmatterText` is the raw YAML block (the bytes
 * between the `---` delimiters), never re-serialized — surgical list readers
 * work off it. Only the frontmatter's own bytes are ever trusted.
 */
export function readNote(absPath) {
  // One descriptor for the whole read: text and mtime come from the same fd,
  // so an atomic rename write between the two cannot pair old text with a
  // new mtime.
  const fd = fs.openSync(absPath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const text = fs.readFileSync(fd, 'utf8');
    const { frontmatterText, body } = splitFrontmatter(text);
    return {
      frontmatter: parseFrontmatterScalars(frontmatterText || ''),
      frontmatterText: frontmatterText ?? '',
      blockKeys: frontmatterBlockKeys(frontmatterText ?? ''),
      body,
      mtimeMs: stat.mtimeMs,
      wordCount: countWords(body),
    };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Top-level keys whose value is not a single-line scalar (block scalar,
 * multi-line value). Scalar keys are absent from the returned list — an absent
 * key is not a block. The client uses this to render a read-only field with a
 * "edit in a text editor" note instead of a broken editor.
 */
function frontmatterBlockKeys(fmText) {
  const keys = [];
  const lines = String(fmText ?? '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Za-z0-9_-]+):(?:\s*(.*))?$/);
    if (!m) continue;
    const val = (m[2] || '').trim();
    if (/^[|>]/.test(val)) { keys.push(m[1]); continue; }
    if (val === '' && lines[i + 1] !== undefined && /^\s/.test(lines[i + 1])) { keys.push(m[1]); }
  }
  return keys;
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
    // Double-quoted YAML scalar: unescape \\ and \" (and any other backslash escape
    // is left as-is; only the pair yamlScalar writes can round-trip).
    if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
      val = val.slice(1, -1).replace(/\\(["\\])/g, '$1');
    } else if (val.length >= 2 && val.startsWith("'") && val.endsWith("'")) {
      // Single-quoted YAML scalar: '' escapes a literal quote.
      val = val.slice(1, -1).replace(/''/g, "'");
    } else {
      val = val.replace(/^["']|["']$/g, '');
    }
    out[m[1]] = val;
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
    // A frontmatter line cannot hold a line break: refusing here keeps the
    // value from re-serializing past the end of the frontmatter block.
    if (typeof newValue === 'string' && /[\r\n]/.test(newValue)) {
      const err = new Error(`Refusing invalid value for ${key}: line breaks are not allowed.`);
      err.reason = 'invalid-value';
      throw err;
    }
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
  return lines.join(dominantLineEnding(fmText));
}

/**
 * Project-relative path of `abs` under `dir`, always with `/` separators.
 * Relative paths in the manifest, the API, and the link index use `/` on
 * every platform; `path.relative` alone returns `\\` on Windows.
 */
export function relPath(dir, abs) {
  return path.relative(dir, abs).split(path.sep).join('/');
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
  // Missing file = fresh start: no mtime check, no no-op compare, no mode
  // preservation needed — it is a new file, not an in-place rewrite.
  let stat = null;
  try { stat = fs.statSync(absPath); } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (stat && typeof expectedMtimeMs === 'number' && stat.mtimeMs !== expectedMtimeMs) {
    return { ok: false, reason: 'stale-mtime' };
  }
  if (stat) {
    const original = fs.readFileSync(absPath, 'utf8');
    if (original === newContent) {
      return { ok: true, changed: false };
    }
  }

  const dir = path.dirname(absPath);
  const tmp = path.join(
    dir,
    `.tmp-${path.basename(absPath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}`,
  );
  // One write handle for write + fsync: Windows refuses fsync on a read-only
  // handle (EPERM). The mode applies at creation, so a read-only original
  // still gets a read-only replacement. Any failure removes the temp file.
  try {
    const fd = stat ? fs.openSync(tmp, 'w', stat.mode) : fs.openSync(tmp, 'w');
    try {
      fs.writeFileSync(fd, newContent, { encoding: 'utf8' });
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, absPath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    throw err;
  }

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
export function writeNote(absPath, { body, synopsis, status, characters }, expectedMtimeMs) {
  if (typeof expectedMtimeMs !== 'number') {
    throw new Error('expectedMtimeMs is required.');
  }

  const original = fs.readFileSync(absPath, 'utf8');
  const { frontmatterText, body: originalBody } = splitFrontmatter(original);

  // The characters block is edited first — the raw-frontmatter surgery is
  // applied to the original text so a characters-only write never touches
  // other bytes. Scalar edits (synopsis/status) follow the same pattern as
  // before.
  let newFm = frontmatterText;
  if (characters !== undefined) {
    newFm = editCharactersList(frontmatterText ?? '', characters);
  }

  // Skip null-valued keys that don't exist yet — "leave unset" is a valid
  // client intent (an empty status field), not a request to add an empty key.
  const current = parseFrontmatterScalars(frontmatterText ?? '');
  const fmEdits = {};
  for (const [k, v] of [['synopsis', synopsis], ['status', status]]) {
    if (v === undefined) continue;
    // Skip an edit whose new value equals the current parsed value — a
    // unchanged field is never re-serialized, and its bytes stay identical.
    const cur = current[k] ?? null;
    if (v === null && cur === null) continue;
    if (v !== null && v === cur) continue;
    fmEdits[k] = v;
  }
  if (Object.keys(fmEdits).length > 0) {
    newFm = editFrontmatter(newFm ?? '', fmEdits);
  }

  const newBody = body !== undefined ? String(body) : originalBody;
  const newText = joinNote(newFm, newBody, dominantLineEnding(original));

  // Positive word delta over the pre-write body — the honest signal for
  // daily-goal tracking. Only counts when the body actually changed;
  // deletions never subtract (net-new growth is the metric).
  const wordsAdded = body === undefined ? 0 : Math.max(0, countWords(newBody) - countWords(originalBody));

  const result = writeTextAtomic(absPath, newText, expectedMtimeMs);
  if (!result.ok) return result;
  return { ...result, wordCount: countWords(newBody), wordsAdded };
}

/**
 * Build a basename index (lowercased, sans ".md") → project-relative path.
 * First match wins; ambiguous names are flagged. Snapshots and hidden dirs
 * are skipped. `dir` is the absolute project directory.
 */
export function buildLinkIndex(dir) {
  const index = new Map();
  const ambiguous = [];
  const walk = (cur) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const abs = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'Snapshots') continue;
        if (cur === dir && entry.name === STUDIO_DIR) continue;
        walk(abs);
      } else if (entry.name.endsWith('.md')) {
        const rel = relPath(dir, abs);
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

/**
 * Timeline sidecar — raw file IO. The timeline module owns the format
 * ({ version, items }) and its validation; this module hides the disk
 * placement and the at-disk contract (missing file is a fresh start, never
 * an error). The file lives in the visible `Studio/` folder so vault sync
 * carries it.
 */
export function statTimelineMtime(absPath) {
  try {
    return fs.statSync(absPath).mtimeMs;
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
}

export function readTimelineRaw(absPath) {
  try {
    return fs.readFileSync(absPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
}

export function writeTimelineFile(absPath, newContent, expectedMtimeMs) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  return writeTextAtomic(absPath, newContent, expectedMtimeMs);
}

/**
 * Dictionary sidecar — raw file IO. The dictionary module owns the format
 * ({ version, entries }) and its validation; this module hides the disk
 * placement and the at-disk contract (missing file is a fresh start, never
 * an error). The file lives in the visible `Studio/` folder so vault sync
 * carries it.
 */
export function statDictionaryMtime(absPath) {
  try {
    return fs.statSync(absPath).mtimeMs;
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
}

export function readDictionaryRaw(absPath) {
  try {
    return fs.readFileSync(absPath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
}

export function writeDictionaryFile(absPath, newContent, expectedMtimeMs) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  return writeTextAtomic(absPath, newContent, expectedMtimeMs);
}

/**
 * Move old-layout studio data into STUDIO_DIR. Safe to call many times.
 * Returns { moved, conflicts, errors }; each entry is a project-relative
 * OLD path. Never overwrites, never deletes a file, never throws.
 */
export function migrateStudioData(dir) {
  const moved = [];
  const conflicts = [];
  const errors = [];
  const moveOne = (oldRel, newRel) => {
    const oldAbs = path.join(dir, oldRel);
    try {
      fs.statSync(oldAbs);
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return;
      errors.push(oldRel);
      return;
    }
    const newAbs = path.join(dir, newRel);
    if (fileExists(newAbs)) { conflicts.push(oldRel); return; }
    try {
      fs.mkdirSync(path.dirname(newAbs), { recursive: true });
      fs.renameSync(oldAbs, newAbs);
      moved.push(oldRel);
    } catch {
      errors.push(oldRel);
    }
  };
  moveOne('.story-studio/timeline.json', path.join(STUDIO_DIR, 'timeline.json'));
  moveOne('.daily-goal.json', path.join(STUDIO_DIR, 'daily-goal.json'));
  let snapEntries = [];
  try { snapEntries = fs.readdirSync(path.join(dir, '.snapshots'), { withFileTypes: true }); } catch {}
  for (const entry of snapEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    moveOne(path.posix.join('.snapshots', entry.name), path.join(STUDIO_DIR, 'snapshots', entry.name));
  }
  for (const oldDir of ['.story-studio', '.snapshots']) {
    try { fs.rmdirSync(path.join(dir, oldDir)); } catch {}
  }
  return { moved, conflicts, errors };
}

/** Atomic write that creates parent folders first. `writeTextAtomic` does
 *  not create parent folders, so sidecar writes under `Studio/` use this. */
export function writeTextAtomicCreatingDirs(absPath, newContent, expectedMtimeMs) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  return writeTextAtomic(absPath, newContent, expectedMtimeMs);
}

/**
 * ── Generic file primitives ─────────────────────────────────────────────
 * The single place that translates between vault.js callers and raw fs.
 * project.js, snapshots.js, and index.js call these instead of importing
 * node:fs directly — the filesystem boundary stays in this module.
 */

/** True when the path exists. Never throws. */
export function fileExists(abs) {
  try { fs.statSync(abs); return true; } catch { return false; }
}

/** True when the path is a directory. Never throws. */
export function isDirectory(abs) {
  try { return fs.statSync(abs).isDirectory(); } catch { return false; }
}

/** mtimeMs of the file; throws (caller handles ENOENT honestly). */
export function statMtimeMs(abs) {
  return fs.statSync(abs).mtimeMs;
}

/** { mtimeMs, size } of a file; throws (caller handles ENOENT honestly). */
export function statFile(abs) {
  const st = fs.statSync(abs);
  return { mtimeMs: st.mtimeMs, size: st.size };
}

/** utf8 read of a file; throws (caller handles ENOENT honestly). */
export function readTextFile(abs) {
  return fs.readFileSync(abs, 'utf8');
}

/** Buffer read of a file; throws (caller handles ENOENT honestly). */
export function readBinaryFile(abs) {
  return fs.readFileSync(abs);
}

/** Directory entries with file types; throws (caller handles errors honestly). */
export function listDirEntries(abs) {
  return fs.readdirSync(abs, { withFileTypes: true });
}

/** realpath; throws (caller handles errors honestly). */
export function realpathOf(abs) {
  return fs.realpathSync(abs);
}
