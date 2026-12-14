#!/usr/bin/env node
/**
 * restart-server.js — restart the default Story Studio server.
 *
 *   node scripts/restart-server.js [--port N]
 *
 * Hides the whole kill-wait-start-verify dance behind one command. After
 * finishing changes in a session (and when it is owner-gate time), run this
 * instead of hand-killing or hand-starting the server.
 *
 * Behaviour:
 *   1. Find whatever listens on the port. Only a listener whose command line
 *      is `node …/server/index.js` is ever killed; anything else is left
 *      alone and the script exits 1 with a refusal.
 *   2. SIGTERM the old server, wait for it to exit (5s cap). Never SIGKILL.
 *   3. Start a fresh `node server/index.js` (detached, logs to
 *      /tmp/studio-server.log), wait for it to answer /api/project with a
 *      non-empty scenes list (10s cap), then print old → new PIDs.
 *
 * --port N defaults to 4599. On a failure the fresh server (our child) is
 * killed and the port is reported as left-broken rather than silently green.
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PORT = 4599;
const LOG_FILE = '/tmp/studio-server.log';
const KILL_TIMEOUT_MS = 5000;
const READINESS_TIMEOUT_MS = 10000;

const args = process.argv.slice(2);
let port = DEFAULT_PORT;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--port') {
    const n = Number(args[++i]);
    if (!Number.isInteger(n) || n < 1 || n > 65535) {
      console.error('invalid --port');
      process.exit(2);
    }
    port = n;
  } else {
    console.error(`unknown argument: ${a}`);
    process.exit(2);
  }
}

function listenerPids(port) {
  const res = spawnSync('lsof', ['-ti', `:${port}`], { encoding: 'utf8' });
  if (res.status !== 0) return []; // no listener
  return res.stdout.split(/\s+/).filter(Boolean);
}

function processCommand(pid) {
  const res = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
}

const listeners = listenerPids(port)
  .map((pid) => ({ pid, command: processCommand(pid) }))
  .filter((l) => l.command !== null);

// A listener is killed only if it's clearly our server (node running
// server/index.js). A browser tab holding the port is a client — never
// killed, never blocking. Only a port held by nothing studio-related → refuse.
const studioListeners = listeners.filter((l) => /node .*server\/index\.js/.test(l.command));
const otherListeners = listeners.filter(
  (l) => !studioListeners.some((s) => s.pid === l.pid),
);

if (studioListeners.length === 0 && otherListeners.length > 0) {
  console.error(`refusing to restart: port ${port} is held by something that is not the studio server:`);
  for (const l of otherListeners) console.error(`  pid ${l.pid}: ${l.command}`);
  process.exit(1);
}

for (const { pid } of studioListeners) {
  console.log(`stopping old server: pid ${pid} (SIGTERM)`);
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    console.error(`old server pid ${pid} is not killable — refusing to start over it`);
    process.exit(1);
  }
}

// Wait for the old server(s) to exit.
const killDeadline = Date.now() + KILL_TIMEOUT_MS;
for (const { pid } of studioListeners) {
  while (Date.now() < killDeadline) {
    const cmd = processCommand(pid);
    if (cmd === null || !/server\/index\.js/.test(cmd)) break;
    await sleep(200);
  }
  if (processCommand(pid) !== null) {
    console.error(`old server pid ${pid} did not exit within ${KILL_TIMEOUT_MS}ms — refusing to start over it`);
    process.exit(1);
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function waitForReady() {
  const deadline = Date.now() + READINESS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/project`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.scenes) && data.scenes.length > 0) return data.scenes.length;
      }
    } catch { /* not ready yet */ }
    await sleep(300);
  }
  return null;
}

const logFd = fs.openSync(LOG_FILE, 'a');
const child = spawn(
  process.execPath,
  [path.join(REPO, 'server', 'index.js')],
  {
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', logFd, logFd],
    detached: true,
    cwd: REPO,
  },
);
child.unref();

const scenes = await waitForReady();
if (scenes === null) {
  try { process.kill(child.pid, 'SIGKILL'); } catch { /* already gone */ }
  fs.closeSync(logFd);
  console.error(`fresh server did not become ready on port ${port} — see ${LOG_FILE}`);
  process.exit(1);
}

console.log(`server restarted on port ${port}: pid ${child.pid} (log: ${LOG_FILE})`);
console.log(`  /api/project: 200, ${scenes} scenes`);
