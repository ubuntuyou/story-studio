/**
 * index.js — the Story Studio HTTP server.
 *
 * Serves the static frontend from web/ and a small JSON API scoped to
 * Winter's Fire/. Only vault.js touches the filesystem.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProject, compileManuscript, reorderScenes, setWordTarget, createItem, deleteItem, manifestMtimeMs } from './project.js';
import { resolveSafePath, readNote, writeNote } from './vault.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const VAULT = process.env.VAULT || path.join(process.env.HOME, 'Obsidian', 'My Vault');
const PORT = Number(process.env.PORT || 4599);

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

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj, null, 0);
  res.writeHead(status, { 'Content-Type': TYPES['.json'], 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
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
    try {
      return sendJson(res, 200, { ...buildProject(VAULT), manifestMtimeMs: manifestMtimeMs(VAULT) });
    } catch (err) {
      return sendJson(res, 500, { error: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/note') {
    try {
      const rel = projectRelFromQuery(url.searchParams.get('path'));
      const abs = resolveSafePath(VAULT, rel);
      if (!fs.existsSync(abs)) return sendJson(res, 404, { error: 'Note not found.' });
      const note = readNote(abs);
      return sendJson(res, 200, {
        path: rel,
        title: path.basename(rel, '.md'),
        frontmatter: note.frontmatter,
        body: note.body,
        mtimeMs: note.mtimeMs,
        wordCount: note.wordCount,
      });
    } catch (err) {
      return sendJson(res, 400, { error: String(err) });
    }
  }
  if (req.method === 'PUT' && url.pathname === '/api/note') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const rel = projectRelFromQuery(payload.path);
      const abs = resolveSafePath(VAULT, rel);
      if (!fs.existsSync(abs)) return sendJson(res, 404, { error: 'Note not found.' });
      const { body, synopsis, status, mtime, characters } = payload;
      if (typeof mtime !== 'number') return sendJson(res, 400, { error: 'mtime (number) is required.' });
      if (body === undefined && synopsis === undefined && status === undefined && characters === undefined) {
        return sendJson(res, 400, { error: 'Nothing to save: provide body, synopsis, status, or the characters block (add or remove).' });
      }
      if (characters !== undefined) {
        const err = validateCharactersPayload(characters);
        if (err) return sendJson(res, 400, { error: err });
        // The picker only offers existing character notes; a server-side
        // add must match one of them. No free-text adds through the API.
        if (characters.add !== undefined) {
          const project = buildProject(VAULT);
          const addName = String(characters.add).trim().toLowerCase().replace(/\.md$/i, '');
          const exists = project.characters.some((c) => c.title.toLowerCase() === addName);
          if (!exists) {
            return sendJson(res, 400, { error: `No character note named "${String(characters.add).trim()}" — create it on the Characters rail first.` });
          }
        }
      }
      const result = writeNote(abs, { body, synopsis, status, characters }, mtime);
      if (!result.ok) return sendJson(res, 409, { error: 'stale-mtime', message: 'The file changed since it was read. Reload before saving.' });
      return sendJson(res, 200, { path: rel, ok: true, changed: result.changed, wordCount: result.wordCount, mtimeMs: result.mtimeMs });
    } catch (err) {
      return sendJson(res, 400, { error: String(err) });
    }
  }
  if (url.pathname === '/api/item') {
    if (req.method === 'POST') {
      try {
        const payload = JSON.parse(await readBody(req) || '{}');
        const { kind, title } = payload;
        if (typeof kind !== 'string') {
          return sendJson(res, 400, { ok: false, reason: 'bad-kind', message: 'kind is required.' });
        }
        const result = createItem(VAULT, { kind, title });
        if (result.ok) return sendJson(res, 200, result);
        const status = result.reason === 'conflict' ? 409 : result.reason === 'invalid-title' || result.reason === 'bad-kind' ? 400 : 500;
        return sendJson(res, status, result);
      } catch (err) {
        return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
      }
    }
    if (req.method === 'DELETE') {
      try {
        const rel = projectRelFromQuery(url.searchParams.get('path'));
        resolveSafePath(VAULT, rel); // 400 on escape
        const payload = JSON.parse(await readBody(req) || '{}');
        const { expectedMtimeMs } = payload;
        if (expectedMtimeMs !== undefined && typeof expectedMtimeMs !== 'number') {
          return sendJson(res, 400, { ok: false, reason: 'bad-request', message: 'expectedMtimeMs must be a number.' });
        }
        const result = deleteItem(VAULT, rel, { expectedMtimeMs });
        if (result.ok) return sendJson(res, 200, result);
        const status = result.reason === 'not-found' ? 404
          : result.reason === 'stale-mtime' ? 409
          : result.reason === 'unknown-item' || result.reason === 'expected-mtime-required' || result.reason === 'bad-path' ? 400
          : 500;
        return sendJson(res, status, result);
      } catch (err) {
        return sendJson( res , 400, { ok: false, reason: 'bad-request', message: String(err) });
      }
    }
    return sendJson(res, 405, { ok: false, reason: 'method-not-allowed', message: 'Unsupported method.' });
  }
  if (req.method === 'PUT' && url.pathname === '/api/scenes/order') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const { order, expectedMtimeMs } = payload;
      const result = reorderScenes(VAULT, { order, expectedMtimeMs });
      if (result.ok) return sendJson(res, 200, result);
      const status = result.reason === 'stale-mtime' ? 409
        : result.reason === 'bad-order' || result.reason === 'expected-mtime-required' ? 400
        : 500;
      return sendJson(res, status, { ok: false, reason: result.reason, message: result.message });
    } catch (err) {
      return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'PUT' && url.pathname === '/api/project/word-target') {
    try {
      const payload = JSON.parse(await readBody(req) || '{}');
      const { target, expectedMtimeMs } = payload;
      const result = setWordTarget(VAULT, { target, expectedMtimeMs });
      if (result.ok) return sendJson(res, 200, result);
      const status = result.reason === 'stale-mtime' ? 409
        : result.reason === 'bad-target' || result.reason === 'expected-mtime-required' ? 400
        : 500;
      return sendJson(res, status, { ok: false, reason: result.reason, message: result.message });
    } catch (err) {
      return sendJson(res , 400, { ok: false, reason: 'bad-request', message: String(err) });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/manuscript') {
    try {
      const markdown = compileManuscript(VAULT);
      return sendJson(res, 200, { markdown });
    } catch (err) {
      return sendJson(res, 500, { error: String(err) });
    }
  }
  return sendJson(res, 404, { error: 'Not found.' });
}

function serveStatic(res, pathname) {
  const webDir = WEB;
  const req = pathname === '/' ? '/index.html' : pathname;
  let abs;
  try {
    abs = path.resolve(webDir, req.replace(/^\/+/, ''));
    if (abs !== webDir && !abs.startsWith(webDir + path.sep)) return sendText(res, 403, 'Forbidden');
  } catch {
    return sendText(res, 400, 'Bad request');
  }
  let file = abs;
  try {
    const st = fs.statSync(file);
    if (st.isDirectory()) file = path.join(file, 'index.html');
    fs.statSync(file); // throw if missing
  } catch {
    return sendText(res, 404, 'Not found');
  }
  const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const content = fs.readFileSync(file);
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': content.length,
    'Cache-Control': 'no-cache',
  });
  res.end(content);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(res, url.pathname);
    }
  } catch (err) {
    sendJson(res, 500, { error: String(err) });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const actual = server.address();
  console.log(`Story Studio listening on http://127.0.0.1:${actual.port}`);
  console.log(`Vault: ${VAULT}`);
});
