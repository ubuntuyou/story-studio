#!/usr/bin/env node
/**
 * qa-server.js — throwaway browser-QA server.
 *
 *   node scripts/qa-server.js start [--port N] [--fixture NAME] [--rm] [--source DIR]
 *   node scripts/qa-server.js stop
 *   node scripts/qa-server.js status
 *
 * Builds a fresh fixture in /tmp (never the real vault, never the repo),
 * spawns the server with VAULT/PORT, waits for it to serve, and stops only
 * the PID recorded in the meta file. It never kills anything else, never
 * touches the default :4599 server, and never runs a broad `pkill`.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeProjectFixture } from '../test/helpers/fixture.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PORT = 4612;
const META_FILE = '/tmp/studio-qa-server.json';
const LOG_FILE = '/tmp/qa-server.log';
const READINESS_TIMEOUT_MS = 8000;
const KILL_TIMEOUT_MS = 5000;

// Fixture declarations live in scripts/fixtures/<name>.json — one small
// in-repo JSON object per feature: { description?, files: [{ path, content }] }.
// `path` is relative to the synthetic project's folder; `content`
// is the full file to write (overwrite or create). Adding a feature = adding a
// declaration, no code changes here.
const FIXTURES_DIR = path.join(REPO, 'scripts', 'fixtures');

function listFixtures() {
  try {
    return fs.readdirSync(FIXTURES_DIR)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -'.json'.length))
      .sort();
  } catch {
    return [];
  }
}

function loadFixture(name) {
  const file = path.join(FIXTURES_DIR, `${name}.json`);
  if (!fs.existsSync(file)) {
    console.error(`unknown fixture: ${name} (available: ${listFixtures().join(', ') || 'none'})`);
    process.exit(2);
  }
  let decl;
  try {
    decl = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`fixture ${name}: invalid JSON — ${err.message}`);
    process.exit(2);
  }
  if (typeof decl !== 'object' || decl === null || Array.isArray(decl)) {
    console.error(`fixture ${name}: must be a JSON object with a "files" array`);
    process.exit(2);
  }
  const unknownTop = Object.keys(decl).filter((k) => k !== 'description' && k !== 'files');
  if (unknownTop.length) {
    console.error(`fixture ${name}: unknown top-level keys: ${unknownTop.join(', ')}`);
    process.exit(2);
  }
  if (!Array.isArray(decl.files) || decl.files.length === 0) {
    console.error(`fixture ${name}: "files" must be a non-empty array`);
    process.exit(2);
  }
  for (const [i, f] of decl.files.entries()) {
    if (typeof f !== 'object' || f === null || Array.isArray(f)) {
      console.error(`fixture ${name}: files[${i}] must be an object with "path" and "content"`);
      process.exit(2);
    }
    const unknownKeys = Object.keys(f).filter((k) => k !== 'path' && k !== 'content');
    if (unknownKeys.length) {
      console.error(`fixture ${name}: files[${i}] unknown keys: ${unknownKeys.join(', ')}`);
      process.exit(2);
    }
    if (typeof f.path !== 'string' || f.path.trim() === '') {
      console.error(`fixture ${name}: files[${i}].path must be a non-empty string`);
      process.exit(2);
    }
    if (typeof f.content !== 'string') {
      console.error(`fixture ${name}: files[${i}].content must be a string`);
      process.exit(2);
    }
    const rel = path.normalize(f.path);
    if (path.isAbsolute(rel) || rel === '' || rel === '.' || rel.split(path.sep).includes('..') || /^[A-Za-z]:/.test(rel)) {
      console.error(`fixture ${name}: files[${i}].path must be relative to the project and stay inside it: ${f.path}`);
      process.exit(2);
    }
    f.path = rel.split(path.sep).join('/');
  }
  return decl;
}

function usage() {
  console.error(`Usage:
  node scripts/qa-server.js start [--fixture NAME] [--port N] [--rm] [--source DIR]
  node scripts/qa-server.js stop
  node scripts/qa-server.js status

start:  fresh synthetic project in /tmp (test/helpers/fixture.js), optional
        fixture (--fixture NAME, a declaration in scripts/fixtures/<name>.json).
        --source DIR copies the one project in DIR instead; it cannot be
        combined with --fixture,
        server on --port (default ${DEFAULT_PORT}),
        waits for readiness, writes ${META_FILE}.
stop:   SIGTERM the PID recorded in ${META_FILE}; if started with --rm, also
        removes the fixture. Never touches any other process.
status: print what the meta file says (pid alive? fixture? port?).`);
  process.exit(2);
}

/** The one project folder (it holds a `* Manuscript.md`) directly inside DIR. */
function findSourceProject(source) {
  const dirs = !fs.existsSync(source) ? [] : fs.readdirSync(source, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(source, e.name))
    .filter((dir) => fs.readdirSync(dir).some((f) => f.endsWith(' Manuscript.md')));
  if (dirs.length !== 1) {
    console.error(`--source must hold exactly one project folder; found ${dirs.length} in ${source}`);
    process.exit(1);
  }
  return dirs[0];
}

function readMeta() {
  try { return JSON.parse(fs.readFileSync(META_FILE, 'utf8')); } catch { return null; }
}

function writeMeta(meta) {
  fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2) + '\n');
}

function rmMeta() {
  try { fs.unlinkSync(META_FILE); } catch {}
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (err) { return err.code === 'EPERM'; }
}

function probePort(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', (err) => {
      reject(err.code === 'EADDRINUSE'
        ? new Error(`port ${port} is already in use — not ours; pick another port`)
        : err);
    });
    srv.listen(port, '127.0.0.1', () => srv.close(() => resolve()));
  });
}

async function cmdStart(opts) {
  if (opts.port !== undefined && (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535)) {
    console.error(`invalid --port: ${opts.port}`);
    process.exit(2);
  }
  const port = opts.port ?? DEFAULT_PORT;
  const fixtureDecl = opts.fixture ? loadFixture(opts.fixture) : null;

  const existing = readMeta();
  if (existing && pidAlive(existing.pid)) {
    console.error(`already running: pid ${existing.pid}, port ${existing.port}, fixture ${existing.fixture}`);
    console.error('  stop it first with: node scripts/qa-server.js stop');
    process.exit(1);
  }

  const source = opts.source || process.env.QA_SOURCE || null;
  if (source && fixtureDecl) {
    console.error('--fixture works on the synthetic project only; drop --source (or QA_SOURCE)');
    process.exit(2);
  }
  const synthetic = source ? null : makeProjectFixture({ prefix: 'studio-qa-base-' });
  const srcProject = source ? findSourceProject(source) : synthetic.project;
  const projectRel = path.basename(srcProject);

  const fixture = fs.mkdtempSync(path.join('/tmp', 'studio-fixture-qa-'));
  try {
    fs.cpSync(srcProject, path.join(fixture, projectRel), { recursive: true });
    synthetic?.cleanup();
    if (fixtureDecl) {
      const projectDir = path.join(fixture, projectRel, '');
      for (const f of fixtureDecl.files) {
        const dest = path.resolve(fixture, projectRel, f.path);
        if (!dest.startsWith(path.resolve(projectDir) + path.sep)) {
          throw new Error(`file escapes the project: ${f.path}`);
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, f.content);
      }
    }
  } catch (err) {
    console.error(`fixture setup failed: ${err.message}`);
    fs.rmSync(fixture, { recursive: true, force: true });
    process.exit(2);
  }

  await probePort(port).catch((err) => {
    console.error(err.message);
    fs.rmSync(fixture, { recursive: true, force: true });
    process.exit(1);
  });

  const logFd = fs.openSync(LOG_FILE, 'w');
  const child = spawn(process.execPath, [path.join(REPO, 'server', 'index.js')], {
    env: { ...process.env, VAULT: fixture, PROJECT_ROOT: fixture, PORT: String(port) },
    stdio: ['ignore', logFd, logFd],
    detached: true,
  });
  child.unref();
  fs.closeSync(logFd);

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + READINESS_TIMEOUT_MS;
  let ready = false;
  for (;;) {
    if (child.exitCode !== null && child.exitCode !== undefined) {
      console.error(`server exited early (code ${child.exitCode}) — log tail:`);
      try { console.error(fs.readFileSync(LOG_FILE, 'utf8').trim()); } catch {}
      try { process.kill(child.pid, 'SIGTERM'); } catch {}
      fs.rmSync(fixture, { recursive: true, force: true });
      process.exit(1);
    }
    try {
      const res = await fetch(`${base}/api/config`);
      if (res.ok) { ready = true; break; }
    } catch {}
    if (Date.now() > deadline) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) {
    console.error(`server did not serve within ${READINESS_TIMEOUT_MS / 1000}s — log tail:`);
    try { console.error(fs.readFileSync(LOG_FILE, 'utf8').trim()); } catch {}
    try { process.kill(child.pid, 'SIGTERM'); } catch {}
    fs.rmSync(fixture, { recursive: true, force: true });
    process.exit(1);
  }

  writeMeta({ pid: child.pid, port, fixture, fixtureName: opts.fixture ?? null, rm: opts.rm === true, startedAt: new Date().toISOString() });
  console.log(`qa server running: http://127.0.0.1:${port}/`);
  console.log('  fixture: ' + fixture);
  console.log(fixtureDecl ? `  fixture: ${opts.fixture} — ${fixtureDecl.description ?? '(no description)'}` : '  fixture: none (plain base project)');
  console.log(`  stop: node scripts/qa-server.js stop${opts.rm ? '  (removes the fixture)' : ''}`);
}

async function cmdStop() {
  const meta = readMeta();
  if (!meta) {
    console.log('not running — no meta file');
    return;
  }
  if (!pidAlive(meta.pid)) {
    if (meta.rm && meta.fixture) fs.rmSync(meta.fixture, { recursive: true, force: true });
    rmMeta();
    console.log(`stale meta (pid ${meta.pid} is not alive) — cleaned up; fixture ${meta.rm ? 'removed' : 'kept at ' + meta.fixture}`);
    return;
  }
  process.kill(meta.pid, 'SIGTERM');
  const deadline = Date.now() + KILL_TIMEOUT_MS;
  while (pidAlive(meta.pid) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  if (pidAlive(meta.pid)) {
    console.error(`pid ${meta.pid} still alive after SIGTERM — leaving it alone; stop it manually`);
    process.exit(1);
  }
  if (meta.rm && meta.fixture) fs.rmSync(meta.fixture, { recursive: true, force: true });
  rmMeta();
  console.log(`stopped (pid ${meta.pid}, port ${meta.port}) — fixture ${meta.rm ? 'removed' : 'kept at ' + meta.fixture}`);
}

async function cmdStatus() {
  const meta = readMeta();
  if (!meta) {
    console.log('not running — no meta file');
    return;
  }
  const alive = pidAlive(meta.pid);
  console.log(`pid ${meta.pid}${alive ? ' (alive)' : ' (dead)'}`);
  console.log('  port: ' + meta.port);
  console.log(meta.fixture ? `  fixture: ${meta.fixture}` : '  fixture: (none)');
  if (meta.fixtureName) console.log('  declaration: ' + meta.fixtureName);
  if (alive) {
    try {
      const res = await fetch(`http://127.0.0.1:${meta.port}/api/project`);
      console.log(`  /api/project: ${res.status}`);
    } catch {
      console.log('  /api/project: not responding');
    }
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const opts = {};
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (a === '--port') opts.port = Number(rest[++i]);
  else if (a === '--fixture') opts.fixture = rest[++i];
  else if (a == "--source") opts.source = rest[++i];
}
if (rest.includes('--rm')) opts.rm = true;
for (const a of rest) {
  if (a.startsWith('--') && !['--fixture', '--port', '--source', '--rm'].includes(a)) {
    console.error(`unknown option: ${a}`);
    usage();
  }
}

if (cmd === 'start') {
  await cmdStart(opts);
} else if (cmd === 'stop') {
  await cmdStop();
} else if (cmd =="status") {
  await cmdStatus();
} else {
  usage();
}
