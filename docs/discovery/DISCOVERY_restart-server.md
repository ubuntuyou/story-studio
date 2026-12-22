# Discovery — restart-server.js

Living notes on the gotchas of the one-command default-server restart
(`scripts/restart-server.js`).

## Invariants

- **One command does the whole dance** — find, kill, wait, start, verify.
  Agents run it at session end and at owner-gate time, not by hand.
- **Only kills what it recognizes.** A port listener is killed only if its
  `ps` command line matches `node .*server/index.js`. A browser tab holding
  the port (e.g. Brave, present in `lsof` output) is a client — never
  killed, never blocking — so a studio server on the port restarts fine
  with clients attached. A port held by something that is NOT a studio
  server → refuse, exit 1 (clients don't turn that into a pass).
- **SIGTERM only, and never the fresh child it just started.** If the old
  server doesn't exit within 5s the script refuses to start over it.
- **Fresh start is detached + unref'd** (same shape as the QA server) and
  logs to `/tmp/studio-server.log`.
- **Readiness = `GET /api/project` 200 with a non-empty `scenes` list**
  (10s cap). A 200 with an empty/garbage body is NOT ready — that is what
  a half-loaded server returns.

## Gotchas

- **`lsof -ti :PORT` returns the clients too**, not just the server — a
  browser tab will match and must be filtered out by command line, not by
  existence of a PID.
- **A server started with `nohup … &` under a `bash -c` wrapper shows up
  as `bash -c …` in `ps`**, with the node child underneath it. Killing the
  wrapper alone leaves the port bound; the script finds the real `node`
  PID via `lsof` (which is the actual port holder), so this never matters
  — but manual `kill $!` after `nohup … &` is the wrong habit.
- **The port can look bound by a zombie client** — `ps` on a client PID
  succeeds but it is not a studio server; never assume the port
  "belongs" to whatever `lsof` returns first.
- **`ps -o command= -p` prints nothing (and exits non-zero) for a dead
  PID** — that's how the script waits out the SIGTERM exit: null command =
  gone.
- **Readiness must be re-read, not assumed from the nohup launch** — the
  fresh server can take a moment, and a silent failure (EADDRINUSE of a
  stale process) shows up as repeated 503s, not an error code.

## What it deliberately does NOT do

- No PID files, no meta file — the default server has no fixture state.
- No `--rm`, no fixture logic — it is the opposite of the QA server.
- No default `VAULT` override — it restarts the DEFAULT server exactly as
  the owner runs it (`node server/index.js`, real vault, port 4599).
