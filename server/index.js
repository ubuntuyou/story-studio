/**
 * index.js — the Story Studio HTTP server.
 *
 * Serves the static frontend from web/ and a small JSON API. The server
 * routes all filesystem work through vault.js and projects.js. The server is
 * stateless about which
 * project is open: every project route requires an `X-Project-Path` header
 * naming the absolute project directory (validated per request in
 * projects.js); the configured vault root supplies only the default create
 * location exposed via GET /api/config.
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';
import zlib from 'node:zlib';
import { buildProject, buildProjectWithBodies, compileManuscript, reorderScenes, setWordTarget, setDailyTarget, recordDailyGoalWrite, createItem, deleteItem, ensureSceneListed, manifestMtimeMs } from './project.js';
import { lintBook } from './lint.js';
import { createSnapshot, listSnapshots, getSnapshot, restoreSnapshot, compareSnapshot } from './snapshots.js';
import { getTimeline, putTimeline } from './timeline.js';
import { getDictionary, putDictionary } from './dictionary.js';
import { resolveProject, createProject, browseDir } from './projects.js';
import { statusForReason } from './reasons.js';
import { checkRequest } from './request-guard.js';
import { resolveSafePath, readNote, writeNote, countWords, fileExists, isDirectory, readBinaryFile, readTextFile, statFile, migrateStudioData } from './vault.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const VAULT = process.env.VAULT || os.homedir();
/** Optional confinement root (set by scripts/qa-server.js). Projects outside it are refused. */
const PROJECT_ROOT = process.env.PROJECT_ROOT || null;
const PORT = Number(process.env.PORT || 4599);

/** Build identity, computed once at startup: what the server is serving right now.
 *  `commit` is the short git SHA of HEAD and `dirty` flags uncommitted tracked
 *  edits (untracked files are ignored). Outside a repo it honestly reports
 *  'unknown'. The status bar shows this so a stale browser is visible. */
function buildInfo() {
  let version = 'unknown';
  try {
    version = JSON.parse(readTextFile(path.join(ROOT, 'package.json'))).version ?? 'unknown';
  } catch { /* no package.json — leave unknown */ }
  let commit = 'unknown';
  let dirty = false;
  try {
    commit = execSync('git rev-parse --short HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'unknown';
    const dirtyOut = execSync('git status --porcelain --untracked-files=no', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    dirty = dirtyOut.length > 0;
  } catch { /* not a git repo — leave unknown */ }
  return { version, commit, dirty, startedAt: new Date().toISOString() };
}
const BUILD = buildInfo();

/** Project folders already migrated in this process. */
const migratedDirs = new Set();

/** Resolve the request's project dir from the X-Project-Path header. Sends a
 *  400 response and returns null when missing or invalid. Every project route
 *  calls this first — no fallback to a hardcoded project. The first request
 *  for a folder migrates old-layout studio data into Studio/. */
function projectDirFromRequest(req, res) {
  const raw = req.headers['x-project-path'];
  const result = resolveProject(typeof raw === 'string' ? raw : null, { root: PROJECT_ROOT });
  if (!result.ok) {
    sendJson(req, res, 400, { error: result.error });
    return null;
  }
  if (!migratedDirs.has(result.dir)) {
    migratedDirs.add(result.dir);
    const migration = migrateStudioData(result.dir);
    if (migration.moved.length > 0) {
      console.log(`studio-folder: moved ${migration.moved.join(', ')} into Studio/`);
    }
    if (migration.conflicts.length > 0 || migration.errors.length > 0) {
      console.warn(`studio-folder: conflicts: ${migration.conflicts.join(', ')}; errors: ${migration.errors.join(', ')}`);
    }
  }
  return result.dir;
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
   '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

/** Send a domain result: 200 (or okStatus) with the result on success;
 *  on failure, the status from the reason table (with per-route overrides)
 *  and either the whole result or the { ok, reason, message } projection. */
function sendResult(req, res, result, { okStatus = 200, overrides, project = false } = {}) {
  if (result.ok) return sendJson(req, res, okStatus, result);
  const status = statusForReason(result.reason, overrides);
  return project
    ? sendJson(req, res, status, { ok: false, reason: result.reason, message: result.message })
    : sendJson(req, res, status, result);
}

function sendJson(req, res, status, obj) {
  let body = Buffer.from(JSON.stringify(obj, null, 0));
  const headers = { 'Content-Type': TYPES['.json'] };
  // Gzip JSON over 1 KiB when the client accepts it (project/manuscript
  // payloads are the bulk of API traffic); small errors stay identity.
  if (body.length > 1024 && /\bgzip\b/.test(String(req?.headers?.['accept-encoding'] || ''))) {
    body = zlib.gzipSync(body);
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(req?.method === 'HEAD' ? undefined : body);
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString('utf8');
}

function projectRelFromQuery(value) {
  const rel = value;
  if (typeof rel !== 'string' || rel.length === 0) throw new Error('path is required.');
  return rel;
}

function validateCharactersPayload(characters) {
  if (typeof characters !== 'object' || characters === null || Array.isArray(characters)) {
    return 'characters must be an object with add and/or remove (a single entry each).';
  }
  const keys = Object.keys(characters).filter((k) => k !== 'add' && k !== 'remove');
  if (keys.length > 0) return `characters: unknown keys: ${keys.join(', ')}.`;
  if (characters.add === undefined && characters.remove === undefined) {
    return 'characters: provide add or remove.';
  }
  if (characters.add !== undefined && characters.remove !== undefined) {
    return 'characters: provide only one of add or remove per write.';
  }
  for (const [k, v] of [['add', characters.add], ['remove', characters.remove]]) {
    if (v === undefined) continue;
    if (typeof v !== 'string') return `characters: ${k} must be a string.`;
    if (v.trim() === '') return `characters: ${k} must not be empty.`;
  }
  return null;
}

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/project') {
    const dir = projectDirFromRequest(req, res);
    if (!dir) return;
    try {
      return sendJson(req, res, 200, { ...buildProject(dir), manifestMtimeMs: manifestMtimeMs(dir) });
    } catch (err) {
      return sendJson(req, res, 500, { error: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/note') {
    try {
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const rel = projectRelFromQuery(url.searchParams.get('path'));
      const abs = resolveSafePath(dir, rel);
      if (!fileExists(abs)) return sendJson(req, res, 404, { error: 'Note not found.' });
      const note = readNote(abs);
      return sendJson(req, res, 200, {
        path: rel,
        title: path.basename(rel, '.md'),
        frontmatter: note.frontmatter,
        blockKeys: note.blockKeys,
        body: note.body,
        mtimeMs: note.mtimeMs,
        wordCount: note.wordCount,
      });
    } catch (err) {
      return sendJson(req, res, 400, { error: String(err) });
    }
  }
  if (req.method === 'PUT' && url.pathname === '/api/note') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const rel = projectRelFromQuery(payload.path);
      const abs = resolveSafePath(dir, rel);
      if (!fileExists(abs)) return sendJson(req, res, 404, { error: 'Note not found.' });
      const { body, synopsis, status, mtime, characters } = payload;
      if (typeof mtime !== 'number') return sendJson(req, res, 400, { error: 'mtime (number) is required.' });
      if (body === undefined && synopsis === undefined && status === undefined && characters === undefined) {
        return sendJson(req, res, 400, { error: 'Nothing to save: provide body, synopsis, status, or the characters block (add or remove).' });
      }
      if (characters !== undefined) {
        const err = validateCharactersPayload(characters);
        if (err) return sendJson(req, res, 400, { error: err });
        // The picker only offers existing character notes; a server-side
        // add must match one of them. No free-text adds through the API.
        if (characters.add !== undefined) {
          const project = buildProject(dir);
          const addName = String(characters.add).trim().toLowerCase().replace(/\.md$/i, '');
          const exists = project.characters.some((c) => c.title.toLowerCase() === addName);
          if (!exists) {
            return sendJson(req, res, 400, { error: `No character note named "${String(characters.add).trim()}" — create it on the Characters rail first.` });
          }
        }
      }
      let result;
      try {
        result = writeNote(abs, { body, synopsis, status, characters }, mtime);
      } catch (err) {
        if (err && err.reason === 'invalid-value') {
          return sendJson(req, res, 400, { ok: false, reason: 'invalid-value', error: String(err), message: String(err) });
        }
        throw err;
      }
      if (!result.ok) return sendJson(req, res, 409, { error: 'stale-mtime', message: 'The file changed since it was read. Reload before saving.' });
      // Record the positive word delta against today's daily goal. Never
      // fails the save — recordDailyGoalWrite swallows its own errors.
      recordDailyGoalWrite(dir, result.wordsAdded ?? 0);
      return sendJson(req, res, 200, { path: rel, ok: true, changed: result.changed, wordCount: result.wordCount, mtimeMs: result.mtimeMs });
    } catch (err) {
      return sendJson(req, res, 400, { error: String(err) });
    }
  }
  if (url.pathname === '/api/scene-ensure' && req.method === 'POST') {
    try {
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const payload = JSON.parse(await readBody(req) || '{}');
      const { title, path: scenePath } = payload;
      if (typeof title !== 'string' || title.trim() === '') {
        return sendJson(req, res, 400, { ok: false, reason: 'invalid-title', message: 'title is required.' });
      }
      const result = ensureSceneListed(dir, { title, path: scenePath });
      return sendResult(req, res, result, { overrides: { 'not-found': 400 } });
    } catch (err) {
      return sendJson(req, res, 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (url.pathname === '/api/item') {
    if (req.method === 'POST') {
      try {
        const payload = JSON.parse(await readBody(req) || '{}');
        const { kind, title } = payload;
        if (typeof kind !== 'string') {
          return sendJson(req, res, 400, { ok: false, reason: 'bad-kind', message: 'kind is required.' });
        }
        const dir = projectDirFromRequest(req, res);
        if (!dir) return;
        const result = createItem(dir, { kind, title });
        return sendResult(req, res, result);
      } catch (err) {
        return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
      }
    }
    if (req.method === 'DELETE') {
      try {
        const dir = projectDirFromRequest(req, res);
        if (!dir) return;
        const rel = projectRelFromQuery(url.searchParams.get('path'));
        resolveSafePath(dir, rel); // 400 on escape
        const payload = JSON.parse(await readBody(req) || '{}');
        const { expectedMtimeMs } = payload;
        if (expectedMtimeMs !== undefined && typeof expectedMtimeMs !== 'number') {
          return sendJson(req, res, 400, { ok: false, reason: 'bad-request', message: 'expectedMtimeMs must be a number.' });
        }
        const result = deleteItem(dir, rel, { expectedMtimeMs });
        return sendResult(req, res, result);
      } catch (err) {
        return sendJson( res , 400, { ok: false, reason: 'bad-request', message: String(err) });
      }
    }
    return sendJson(req, res, 405, { ok: false, reason: 'method-not-allowed', message: 'Unsupported method.' });
  }
  if (req.method === 'PUT' && url.pathname === '/api/scenes/order') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const { order, expectedMtimeMs } = payload;
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = reorderScenes(dir, { order, expectedMtimeMs });
      return sendResult(req, res, result, { project: true });
    } catch (err) {
      return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/timeline') {
    try {
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = await getTimeline(dir);
      if (!result.ok) return sendJson(req, res, 400, { ok: false, reason: result.reason, message: result.message });
      return sendJson(req, res, 200, { ok: true, items: result.items, acts: result.acts ?? [], mtimeMs: result.mtimeMs });
    } catch (err) {
      return sendJson(req, res, 500, { ok: false, reason: 'error', message: String(err) });
    }
  }
  if (req.method === 'PUT' && url.pathname === '/api/timeline') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = await putTimeline(dir, { items: payload.items, acts: payload.acts, expectedMtimeMs: payload.expectedMtimeMs });
      return sendResult(req, res, result, { project: true });
    } catch (err) {
      return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/dictionary') {
    try {
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = await getDictionary(dir);
      if (!result.ok) return sendJson(req, res, 400, { ok: false, reason: result.reason, message: result.message });
      return sendJson(req, res, 200, { ok: true, entries: result.entries, mtimeMs: result.mtimeMs });
    } catch (err) {
      return sendJson(req, res, 500, { ok: false, reason: 'error', message: String(err) });
    }
  }
  if (req.method === 'PUT' && url.pathname === '/api/dictionary') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = await putDictionary(dir, { entries: payload.entries, expectedMtimeMs: payload.expectedMtimeMs });
      return sendResult(req, res, result, { project: true });
    } catch (err) {
      return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'PUT' && url.pathname === '/api/project/word-target') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const { target, expectedMtimeMs } = payload;
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = setWordTarget(dir, { target, expectedMtimeMs });
      return sendResult(req, res, result, { project: true });
    } catch (err) {
      return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'PUT' && url.pathname === '/api/project/daily-target') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const { target, expectedMtimeMs } = payload;
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = setDailyTarget(dir, { target, expectedMtimeMs });
      return sendResult(req, res, result, { project: true });
    } catch (err) {
      return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/snapshots') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = createSnapshot(dir, { note: payload.note });
      return sendResult(req, res, result, { project: true });
    } catch (err) {
      return sendJson(req, res, 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/snapshots') {
    try {
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      return sendJson(req, res, 200, { snapshots: listSnapshots(dir) });
    } catch (err) {
      return sendJson(req, res, 500, { ok: false, reason: 'error', message: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/snapshots/browse') {
    const rel = url.searchParams.get('path');
    let dir = null;
    try {
      dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = getSnapshot(dir, rel);
      return sendJson(req, res, 200, result);
    } catch (err) {
      // 400 bad-path only when the path itself escapes the project; every
      // other failure (unreadable file, garbled payload) is a 500 with no
      // absolute path leaked. Garbled payloads keep their parser message.
      try { resolveSafePath(dir, rel); } catch {
        return sendJson(req, res, 400, { ok: false, reason: 'bad-path', message: String(err) });
      }
      console.error('snapshot browse failed:', err);
      const message = typeof err?.message === 'string' && err.message.includes('Snapshot payload')
        ? String(err) : 'The snapshot could not be read.';
      return sendJson(req, res, 500, { ok: false, reason: 'unreadable', message });
    }
  }
  if (req.method === 'POST' && url.pathname === '/api/snapshots/restore') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const result = restoreSnapshot(dir, { path: payload.path, sceneMtimes: payload.sceneMtimes ?? {}, scenes: payload.scenes });
      return sendResult(req, res, result, { project: true });
    } catch (err) {
      return sendJson(req, res, 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/snapshots/diff') {
    try {
      const rel = url.searchParams.get('rel');
      const vs = url.searchParams.get('vs') || 'current';
      if (vs !== 'current' && vs !== 'previous') {
        return sendJson(req, res, 400, { ok: false, reason: 'bad-mode', message: 'vs must be "current" or "previous".' });
      }
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      let currentCounts = [];
      let baselineLabel = 'current';
      let baselineCreatedAt = null;
      if (vs === 'previous') {
        const list = listSnapshots(dir);
        const idx = list.findIndex((s) => s.path === rel);
        if (idx < 0) {
          return sendJson(req, res, 400, { ok: false, reason: 'unknown-snapshot', message: 'Snapshot not found in the list.' });
        }
        const prev = list[idx - 1];
        if (!prev) {
          return sendJson(req, res, 400, { ok: false, reason: 'no-previous', message: 'No earlier snapshot exists — nothing to diff against.' });
        }
        const prevSnapshot = getSnapshot(dir, prev.path);
        currentCounts = prevSnapshot.scenes.map((s) => ({ title: s.title, path: s.path, words: countWords(s.body) }));
        baselineLabel = 'previous';
        baselineCreatedAt = prev.createdAt ?? null;
      } else {
        const project = buildProjectWithBodies(dir);
        currentCounts = project.scenes.filter((s) => !s.missing).map((s) => ({ title: s.title, path: s.path, words: countWords(s.body) }));
      }
      const result = compareSnapshot(dir, rel, { currentCounts, mode: vs });
      return sendJson(req, res, 200, { ...result, baseline: { label: baselineLabel, createdAt: baselineCreatedAt } });
    } catch (err) {
      return sendJson(req, res, 400, { ok: false, reason: 'bad-path', message: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/report') {
    try {
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const project = buildProjectWithBodies(dir);
      return sendJson(req, res, 200, { ok: true, ...lintBook(project.scenes) });
    } catch (err) {
      return sendJson(req, res, 500, { ok: false, error: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/manuscript') {
    try {
      const dir = projectDirFromRequest(req, res);
      if (!dir) return;
      const markdown = compileManuscript(dir);
      return sendJson(req, res, 200, { markdown });
    } catch (err) {
      return sendJson(req, res, 500, { error: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/config') {
    return sendJson(req, res, 200, { defaultLocation: VAULT, homeDir: os.homedir() });
  }
  if (req.method === 'GET' && url.pathname === '/api/version') {
    return sendJson(req, res, 200, BUILD);
  }
  if (req.method === 'GET' && url.pathname === '/api/projects/browse') {
    const result = browseDir(url.searchParams.get('path'));
    if (!result.ok) return sendJson(req, res, 400, { error: result.error });
    return sendJson(req, res, 200, { current: result.current, parent: result.parent, entries: result.entries });
  }
  if (req.method === 'GET' && url.pathname === '/api/projects/open') {
    const result = resolveProject(url.searchParams.get('path'), { root: PROJECT_ROOT });
    if (!result.ok) return sendJson(req, res, 400, { ok: false, error: result.error });
    return sendJson(req, res, 200, { ok: true, dir: result.dir, title: result.title });
  }
  if (req.method === 'POST' && url.pathname === '/api/projects') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const { title, location, preset } = payload;
      const result = createProject({ title, location, defaultLocation: VAULT, preset, root: PROJECT_ROOT });
      return sendResult(req, res, result, { okStatus: 201 });
    } catch (err) {
      return sendJson(req, res, 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  return sendJson(req, res, 404, { error: 'Not found.' });
}

/** Text assets worth gzip-compressing; binaries (png/svg raster) pass through. */
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg']);
/** In-memory gzip cache: `${file}:${mtimeMs}:${size}` -> compressed Buffer.
 *  Keyed on the file's own stat, so an edit misses the cache automatically. */
const gzipCache = new Map();

function serveStatic(req, res, pathname) {
  const webDir = WEB;
  const reqPath = pathname === '/' ? '/index.html' : pathname;
  let abs;
  try {
    abs = path.resolve(webDir, reqPath.replace(/^\/+/, ''));
    if (abs !== webDir && !abs.startsWith(webDir + path.sep)) return sendText(res, 403, 'Forbidden');
  } catch {
    return sendText(res, 400, 'Bad request');
  }
  let file = abs;
  if (isDirectory(file)) file = path.join(file, 'index.html');
  if (!fileExists(file)) return sendText(res, 404, 'Not found');
  let stat;
  try { stat = statFile(file); } catch { return sendText(res, 404, 'Not found'); }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const etag = `W/"${stat.size}-${Math.round(stat.mtimeMs)}"`;
  const cacheControl = 'private, no-cache';
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl });
    return res.end();
  }
  const wantsGzip = COMPRESSIBLE.has(path.extname(file).toLowerCase())
    && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  let content = readBinaryFile(file);
  const headers = { 'Content-Type': type, 'Cache-Control': cacheControl, ETag: etag };
  if (wantsGzip) {
    const key = `${file}:${stat.mtimeMs}:${stat.size}`;
    let gz = gzipCache.get(key);
    if (!gz) {
      gz = zlib.gzipSync(content);
      if (gzipCache.size > 64) gzipCache.clear();
      gzipCache.set(key, gz);
    }
    content = gz;
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
  }
  headers['Content-Length'] = content.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : content);
}

/** Start the HTTP server. Resolves when it listens. Rejects on a listen error
 *  (for example EADDRINUSE). `host` defaults to '127.0.0.1'. */
export function startServer({ port, host = '127.0.0.1' } = {}) {
  const server = http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch {
      sendJson(req, res, 400, { error: 'Malformed URL or Host header.' });
      return;
    }
    const h = req.headers;
    const hasBody = Number(h['content-length']) > 0 || h['transfer-encoding'] !== undefined;
    const guard = checkRequest({
      method: req.method,
      host: h.host,
      origin: h.origin,
      contentType: h['content-type'],
      hasBody,
      port: server.address().port,
    });
    if (!guard.ok) {
      sendResult(req, res, guard, { project: true });
      return;
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
      } else {
        serveStatic(req, res, url.pathname);
      }
    } catch (err) {
      sendJson(req, res, 500, { error: String(err) });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port ?? PORT, host, () => {
      server.removeListener('error', reject);
      const actual = server.address();
      console.log(`Story Studio listening on http://127.0.0.1:${actual.port}`);
      console.log(`Default project location: ${VAULT}`);
      resolve({ server, port: actual.port });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // The desktop shell holds the write end of our stdin. The OS closes it when
  // the shell dies for any reason, a crash included, so the port is freed.
  if (process.env.EXIT_WITH_PARENT === '1') {
    const exit = () => process.exit(0);
    process.stdin.on('end', exit).on('error', exit).resume();
  }
  startServer({ port: PORT });
}
