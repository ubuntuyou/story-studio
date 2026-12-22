# SPEC: Review 2 fixes (2026-12-20 second repo review)

Status: **done** — `GATE_review-2-fixes.md` all boxes checked. Approved by the owner 2026-12-20. Companion gate: `GATE_review-2-fixes.md`.
Source: `/tmp/review-story-studio-2026-12-20-b.md` (Part A of `/repo-review`, at `89602e0`).

## Part 1 — General

### Scope

This spec fixes the high and medium findings with verdict C (confirmed) or P
(plausible) from the second 2026-12-20 review. The codes in this spec use the
letter **S** ("second review fix"): `S1`…`S7`. Mechanical rules use `R-S<n>`,
after the `R-H<n>` and `R-V<n>` rules. The work closes two data-loss paths
(S1, S2), one wrong refusal (S3), one localhost exposure (S4), one vault
litter path (S5), and two lifecycle defects (S6, S7).

| Code | F-code | Verdict (B1, at `89602e0`) | Finding |
|------|--------|---------|---------|
| S1 | F1 | C | A save that fails for any reason other than `stale-mtime` shows "Saved" and clears dirty. |
| S2 | F2 (+F3) | C | Scene add, remove, and reorder on a CRLF manifest write `\n` lines outside the target region. |
| S3 | F5 | C | Per-scene restore validates the whole snapshot payload, so one departed scene blocks every per-scene restore. |
| S4 | F18 (=F6) | C | The API checks no `Host` or `Origin`, and parses a `text/plain` body as JSON. Cross-site pages can write. |
| S5 | F21 (=F10) | C | `writeTextAtomic` leaves `.tmp-<name>.<pid>` in the vault when the write or rename fails. |
| S6 | F7 | P | Electron closes the server on `before-quit`. Cmd+Q, then Stay, leaves a window with no server. |
| S7 | F8 | P | Two overlapping dictionary mutations send one mtime. The second gets 409, and the reload drops its entry. |

B1 notes: F3 (agent-traced) has the same root cause as F2. S2 re-checks F3 as
a byte-identity test and does not count it as a separate code. F6 and F10 are
the Spec-axis copies of F18 and F21.

### Constraints

- Surgical writes only. A write edits only the target region. Every other byte
  stays, including line endings and a leading BOM (CLAUDE.md § Ground rules).
- Only `server/vault.js` and `server/projects.js` import `fs`
  (`test/architecture.test.js`). S4 adds no `fs` import.
- Scene add order stays manifest first, then file. Scene remove order stays
  file first, then manifest entry. Both stay mtime-guarded.
- The result contract holds: every write result goes through `sendResult` and
  `server/reasons.js`. The client write wrappers return the `WriteResult`
  envelope (`web/api.js`).
- The editor session seam stays in `web/session.js`. `web/app.js` holds one
  session behind the single `window.confirm` adapter.
- Tests never touch the real vault. Unit tests use `test/helpers/fixture.js`.
  Browser QA uses only `node scripts/qa-server.js`. Restart :4599 only with
  `node scripts/restart-server.js`.
- Every P finding (S6, S7) is reproduced before it is fixed. A P finding that
  does not reproduce is recorded in the gate file and left unpatched.
- S4 must not break the three sanctioned clients: the browser on :4599 and the
  QA port, the Electron window on :4600, and the Node test client.
- Never regenerate a baseline to make a build pass.

### Non-goals

- Every finding the owner did not pick: F3 as its own code (S2 covers it),
  F4, F6, F9–F17 (Spec axis); F19, F20, F22–F33 (Standards axis); F34–F37
  (project docs).
- S1 does not change the server body of `PUT /api/note` (that is F9). The
  client treats every `!ok` result as a failure, whatever its `reason`.
- S2 does not handle a BOM (F4) or quote YAML titles (F12).
- S3 does not change the whole-book restore rule. A whole-book restore still
  refuses a payload with a departed scene (the accepted "Baseline" refusal).
- S4 adds no auth token, no TLS, and no body size cap (F19).
- S5 does not change the temp-name scheme beyond a random suffix.
- S7 does not change the sidecar format or the server route.

## Part 2 — Product

### What to build

**S1 — honest save failure.**
- In the scene/note save handler in `web/app.js` (near line 2035), handle
  every `!result.ok` before the success path.
- `stale-mtime` keeps its current notice, status, and Reload button.
- Any other failure shows `showNotice(result.message || 'The save failed. Your edits are not saved.', 'error')`
  and sets status `Save failed — your edits are not saved.`.
- A failed save never calls `ticket.settle`. Dirty stays true, so the leave
  guard still asks.
- The baseline (`note.frontmatter.synopsis`, `status`, `note.mtimeMs`) does
  not move on failure.

**S2 — line endings kept on manifest edits.**
- `editScenesListAppend`, `editScenesListRemove`, and `editScenesListOrder`
  (`server/project.js`) split on `/\r?\n/` and re-join with the frontmatter's
  own ending. A trimmed `scenes:` line keeps its original ending.
- `createItem`, `deleteItem`, and `reorderScenes` pass
  `dominantLineEnding(text)` to `joinNote`, as `setManifestKey` and
  `ensureSceneListed` already do.
- Result: on a CRLF manifest, add and remove change only the list lines. A
  no-op reorder returns `changed: false` and does not write.

**S3 — scope the restore check.**
- In `restoreSnapshot` (`server/snapshots.js`), run the escape check
  (`resolveSafePath`) on every payload entry.
- Run the current-manifest check only on `inScope` entries.
- Require `scenes` to be `undefined` or an array; any other type returns
  `bad-payload`.
- A whole-book restore (`scenes === undefined`) keeps today's behavior.

**S4 — local-only request guard.**
- Add a pure module `server/request-guard.js` with
  `checkRequest({ method, host, origin, contentType, hasBody, port }) → { ok: true } | { ok: false, status, reason, message }`.
- Rules:
  1. `host` must be `127.0.0.1:<port>` or `localhost:<port>`. Else 403, reason `forbidden-host`.
  2. `origin`, when present, must be `http://127.0.0.1:<port>` or
     `http://localhost:<port>`. Else 403, reason `forbidden-origin`.
  3. A non-GET, non-HEAD request with a body must have
     `Content-Type: application/json` (parameters allowed). Else 415, reason
     `unsupported-media-type`.
- `startServer` in `server/index.js` calls `checkRequest` first for every
  request (static and API), with the actual listen port.
- Add the three reasons to `server/reasons.js`.

**S5 — no temp litter.**
- In `writeTextAtomic` (`server/vault.js`), wrap the write, fsync, and rename
  in try/catch. On any throw, unlink `tmp` (ignore ENOENT), then rethrow.
- Make the temp name `.tmp-<base>.<pid>.<random hex>`.

**S6 — quit keeps the server until the quit is final.**
- Reproduce first (see Acceptance). Then move `server.close()` from
  `before-quit` to `will-quit` in `electron/main.js`.

**S7 — serialized dictionary saves.**
- Reproduce first. Then `saveDictionary` in `web/app.js` chains each save on
  one module-level promise (`dictSaveChain`). Each queued save reads
  `state.dictionary` and `state.dictMtimeMs` when it runs, not when it is
  queued.
- The project-switch abort (`requested !== state.projectPath`) stays.
  `resetProjectState` resets `dictSaveChain` to a resolved promise.

### Where it lives

- `web/app.js`: S1 (save handler), S7 (`saveDictionary`, `resetProjectState`).
- `server/project.js`: S2.
- `server/snapshots.js`: S3.
- `server/request-guard.js` (new), `server/index.js`, `server/reasons.js`: S4.
- `server/vault.js`: S5.
- `electron/main.js`: S6.
- Tests: `test/manifest-endings.test.js` (new, S2), `test/snapshots.test.js`
  (S3), `test/request-guard.test.js` (new, S4), `test/api.test.js` (S4),
  `test/vault.test.js` (S5), `test/architecture.test.js` (R-S2, R-S4).

### Interfaces

- `checkRequest({ method, host, origin, contentType, hasBody, port })` in
  `server/request-guard.js`, return shape as above.
- Reasons: `forbidden-host` → 403, `forbidden-origin` → 403,
  `unsupported-media-type` → 415.
- `dictSaveChain`: a `Promise` in `web/app.js`, per-project, reset in
  `resetProjectState` (the R-H15 test covers it if it lives on `state`).

### Patterns to follow

- `setManifestKey` and `ensureSceneListed` in `server/project.js` for line
  endings.
- `server/reasons.js` and `test/reasons.test.js` for the new reasons.
- `test/helpers/fixture.js` for every new unit test.
- `SPEC_review-fixes.md` V7–V10 for the P-finding repro and substitute tests.

### Mechanical rules (B2)

- **R-S2** (`test/architecture.test.js`): every `joinNote(` call in
  `server/*.js`, except the definition, passes three arguments. Write it
  against current code first: the current violations are `server/project.js`
  lines 588, 726, 791. S2 fixes them, so the baseline is empty. Fail proof: a
  scratch two-argument `joinNote` call fails `npm test` with `R-S2` in the title.
- **R-S4** (`test/architecture.test.js`): `server/index.js` imports
  `checkRequest` and calls it inside the `createServer` handler before
  `handleApi` and `serveStatic`. Fail proof: removing the call fails `npm test`
  with `R-S4` in the title.
- S1, S3, S5, S6, S7: review only. No deterministic rule catches the whole
  class. Their tests guard the instance.

## Part 3 — Execution

### Build order

- **Step 1 — server (S2, S3, S4, S5).** One wave of four tasks. The files are
  disjoint: S2 `project.js`; S3 `snapshots.js`; S4 `request-guard.js`,
  `index.js`, `reasons.js`; S5 `vault.js`. `test/architecture.test.js` is
  shared, so the R-S2 and R-S4 tests land after the wave, in one edit by the
  orchestrator. Model: Sonnet (high) per task.
- **Step 2 — client and shell (S1, S6, S7).**
  - Phase 2a: S1 and S6 in parallel (`web/app.js` save handler;
    `electron/main.js`).
  - Phase 2b: S7 (`web/app.js` again, so it follows 2a).
  - Model: Sonnet (high). The S6 repro may need the owner (Electron dialog).

### Acceptance tests

`npm run check` passes after each step.

- **S1**
  - Browser, QA fixture: open a scene, type, rename the scene file on disk,
    then Save. The error notice shows, the status says "Save failed", and the
    leave guard still asks.
  - Browser: a normal save still says "Saved — N words" and clears dirty.
  - Browser: the `stale-mtime` path still shows its notice and Reload button.
- **S2**
  - Unit: on a CRLF manifest fixture, `createItem` scene → only the list gains
    `    - B\r\n`; every other byte is equal.
  - Unit: `deleteItem` on CRLF → only the one list line goes.
  - Unit: a no-op `reorderScenes` on CRLF returns `changed: false`; mtime is
    unchanged (F3 check).
  - Unit: LF manifests give byte-identical results to today.
  - Fail proof R-S2.
- **S3**
  - Unit: snapshot with A and B; remove B from the manifest; restore
    `scenes: [A]` succeeds and writes A.
  - Unit: the same whole-book restore still returns `bad-payload`.
  - Unit: a payload entry with `../x.md` refuses even when it is out of scope.
  - Unit: `scenes: "Beats/A.md"` returns `bad-payload`.
- **S4**
  - Unit (`checkRequest`): each rule passes and fails as stated, including
    `localhost`, `127.0.0.1`, a foreign host, a wrong port, no Origin, and
    `application/json; charset=utf-8`.
  - API: `Host: evil.example` → 403; `Origin: http://evil.example` on a PUT →
    403; `POST /api/projects` with `text/plain` → 415 and no folder created.
  - API: every existing api test still passes.
  - Browser: the QA server UI loads, saves, and creates a project.
  - Electron: `npm run app` on a QA fixture opens and saves.
  - Fail proof R-S4.
- **S5**
  - Unit: `writeTextAtomic` to a target that is a non-empty directory throws,
    and the folder holds no `.tmp-` file afterward.
  - Unit: two temp names for one target differ.
- **S6**
  - Repro first: `VAULT=<QA fixture dir> npm run app`, dirty editor, Cmd+Q,
    Stay, Save. Record whether the save fails.
  - After the fix: the same sequence saves. Cmd+Q, Leave quits cleanly.
- **S7**
  - Repro first, browser on the QA fixture: start two dictionary adds without
    waiting (two `browser_evaluate` calls in one turn, or the rail add plus the
    menu add). Record whether `Studio/dictionary.json` loses one.
  - After the fix: both entries are in `Studio/dictionary.json` and the rail.
  - A project switch during a queued save writes nothing to the new project.

### Gates

- Each step closes when its gate boxes are green and `npm run check` passes.
- Owner-review gates: spec approval; the S4 behavior change (cross-site and
  non-JSON requests now refused); the S6 Electron check if the agent cannot
  drive the quit dialog; each step merge; the release tag.

### Consistency

- The S1 non-goal (no `PUT /api/note` change) keeps the result contract. S1
  only reads the envelope.
- The S3 non-goal keeps the accepted whole-book "Baseline" refusal.
- The S2 non-goal (no BOM) leaves F4 open. S2 does not make F4 worse.
- S4 does not import `fs` and keeps the reason table as the one status map.
- No non-goal breaks a cited constraint.
