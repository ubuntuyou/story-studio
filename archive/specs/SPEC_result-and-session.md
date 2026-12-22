# SPEC: Result contract and editor session (deepen F1, F2) + scan bugs

Status: **done** — owner signed off 2026-12-21; 9 orchestration boxes waived (see the gate). Approved by the owner 2026-12-20. Implementation: Muse (pi). Companion gate: `GATE_result-and-session.md`.
Source: `/tmp/deepen-story-studio-2026-12-20.md` (Part A of `/deepen`, at `dbc1c7b`).

## Part 1 — General

### Scope

This spec deepens two modules and fixes the bugs that the deepen scan found.
The codes use the letter **M** ("module") for the deepened modules and keep
the scan's **B** codes ("bug") for the fixes. Step 1 fixes the bugs and changes
behavior on purpose. Steps 2 to 4 are refactors: user-visible behavior does not
change.

| Code | F-code | Module | What moves behind it |
|------|--------|--------|----------------------|
| M1 | F2 | `server/reasons.js` (new) | The reason-to-HTTP-status mapping from 10 route chains in `server/index.js`. |
| M2 | F2 | `web/api.js` request core | The fetch/parse/message/stale boilerplate from 24 wrappers, and the three write-result shapes. |
| M3 | F1 | `web/session.js` (new) | The dirty flag, the editor-instance token, the save-settle rule, and the leave guard from `web/app.js`. |

| Code | Verdict | Bug | Step |
|------|---------|-----|------|
| B1 | confirmed in code | POST `/api/snapshots/restore` answers 500 for `bad-payload` (the path-safety refusal). | 1 |
| B2 | confirmed in code | POST `/api/snapshots` answers 500 for `missing-scenes`. | 1 |
| B7 | confirmed in code | `ARCHITECTURE.md` § Known boundaries says "No undo/snapshots". Snapshots shipped. | 1 |
| B3 | reproduced | Four GET wrappers read only `data.message`; the project-path guard sends `{error}`. The user sees `GET /api/... failed (400)`, not the reason. | 1 |
| B4 | reproduced | Opening scene B during a remove of scene A: the remove tail clears B's dirty flag and leaves for the corkboard. B's typed text is lost with no prompt. | 1 |
| B6 | reproduced | GET `/api/snapshots/browse` answers 400 `bad-path` for every exception, including EACCES and a garbled payload, and leaks the absolute path. | 1 |

### Constraints

- **No behavior change in steps 2–4.** Every user-visible text, status line,
  notice, confirm text, HTTP status, response body, delay (the 200 ms render
  timers), and limit stays. A string-literal diff review proves it per step.
- **Step 1 behavior changes are only the bug fixes listed here.** Each one has a
  regression test that fails before the fix.
- **Project invariants the modules touch:**
  - Only `server/vault.js` and `server/projects.js` import `fs`
    (`test/architecture.test.js` allowlist). M1 imports nothing.
  - Surgical writes only. No step changes a write path in `vault.js`,
    `project.js`, or `snapshots.js` beyond the reason values in step 1.
  - Scene add is manifest first, then file. Scene remove is file first, then
    manifest entry, mtime-guarded. A stale delete asks again and never retries
    silently (V4).
  - Every removal keeps its exact-consequence confirmation.
  - Tests never touch the real vault. They use `test/helpers/fixture.js`.
  - Rebuild `web/bundle.js` only when `web/editor.js` changes. No step here
    changes `web/editor.js`.
- **Pure modules.** M1 and M3 run under plain `node --test` with no DOM, no
  `fetch`, no `window`. M3 takes its `confirm` function as a parameter. M2
  takes `fetch` from the global, and its tests replace `globalThis.fetch`.
- **No new dependency.**
- **Callers keep their public names.** `web/api.js` keeps every exported
  function name and argument list. `confirmDiscardIfDirty`, `openItem`,
  `openNote`, `destroyEditor`, `resetProjectState`, and `confirmRemove` keep
  their names. Caller files that may change: `server/index.js`, `web/api.js`,
  `web/app.js`, `web/timeline.js`. No other file changes except the new modules,
  tests, and docs.
- **Ported, not dropped.** No existing test is deleted. `R-V2` and `R-H15` in
  `test/architecture.test.js` must pass unchanged.
- **Contract amendments.** If the build proves a signature here wrong, the step
  branch updates this spec and the gate file with the reason, and the step
  report names it.

### Non-goals

- B5 (same-project reopen race). It belongs with F3.
- F3 (project epoch), F4 (`saveNote` server module), F5 (popover chrome). Not
  picked by the owner. The path-compare guards stay as they are, except where a
  B-fix in step 1 needs one more check.
- The read-only GET wrappers keep throwing `Error`. Only the write wrappers move
  to one result shape (decision D2).
- `openProject`, `browseDirectories`, `createProject`, and `getVersion` keep
  their current special return shapes. They may use the M2 core inside.
- PUT `/api/note` response bodies (`{error}` 400s and the `{error:'stale-mtime'}`
  409) do not change. M1 does not cover that route (decision D1).
- The `web/timeline.js` model split, the shared `escapeHtml`, and the
  `/api/snapshots/diff` baseline move (dropped in the scan).
- Tag interaction, dictionary paste (existing tickets).

## Part 2 — Product

### Step 1 — Bug fixes (B-codes)

What to build:

1. **B1.** The restore route maps `bad-payload` to **400**. Body unchanged:
   `{ ok:false, reason:'bad-payload', message }`.
2. **B2.** The snapshot-create route maps `missing-scenes` to **409**. Body
   unchanged. The client already shows `data.message` for a failed create
   (`web/app.js` near line 2515); confirm in QA that the message appears.
3. **B7.** Replace the "No undo/snapshots" bullet in `ARCHITECTURE.md`
   § Known boundaries with a correct statement: removals are confirmed and not
   reversible; snapshots restore scene text only.
4. **B3.** `getTimeline`, `listSnapshots`, `diffSnapshot`, and `getSnapshot`
   read `data.message`, then `data.error`, then the current fallback.
5. **B4.** After its awaits, `confirmRemove` re-checks that the removed path is
   still the open item (`state.scenePath === path || state.notePath === path`).
   Only then does it clear the editor state and show the corkboard. When the
   user opened another item meanwhile, the editor, its dirty flag, and the view
   stay. The removal status line still shows.
6. **B6.** The browse route answers 400 `bad-path` only when the path fails
   `resolveSafePath`. Any other exception answers 500
   `{ ok:false, reason:'unreadable', message:'The snapshot could not be read.' }`
   and logs the error on the server. The garbled-payload case keeps its own
   text, which holds no path: 500 `unreadable` with the parser message.

Where it lives: `server/index.js` (restore, snapshot-create, and browse
routes), `web/api.js` (four GET wrappers), `web/app.js` (`confirmRemove`),
`ARCHITECTURE.md`.

### M1 — `server/reasons.js` (F2, server half)

What it keeps (numbered behaviors, read from `server/index.js` at `dbc1c7b`
plus step 1):

1. `stale-mtime`, `conflict`, `collision`, `manifest-append-failed`,
   `missing-scene`, `missing-scenes` map to 409.
2. `invalid-title`, `bad-path`, `unknown-item`, `expected-mtime-required`,
   `bad-kind`, `bad-order`, `bad-items`, `bad-acts`, `bad-request`,
   `bad-target`, `bad-note`, `bad-scope`, `bad-payload`, `invalid-location`,
   `invalid-preset`, `bad-mode`, `unknown-snapshot`, `no-previous` map to 400.
3. `not-found` maps to 404, except on POST `/api/scene-ensure`, where it maps
   to 400 (today's behavior; kept by a per-route override).
4. Any other reason, or a missing reason, maps to 500.
5. A successful result is sent as 200 with the result as the body, except
   POST `/api/projects`, which sends 201.
6. A failed result keeps its current body per route. Routes that today send
   the whole `result` keep that. Routes that today send
   `{ ok:false, reason, message }` keep that projection.

Interfaces:

```js
// server/reasons.js — pure, no imports.
/** HTTP status for a failed domain result. */
export function statusForReason(reason, overrides = {}) // → number
export const REASON_STATUS // frozen { [reason]: status }, the table in behaviors 1–3
```

```js
// server/index.js — private helper next to sendJson.
function sendResult(res, result, { okStatus = 200, overrides, project = false } = {})
// project=true sends { ok:false, reason, message } on failure; false sends result.
```

Patterns to follow: `server/lint.js` (a pure module with a plain export
surface); `test/lint.test.js` for table-driven tests.

### M2 — `web/api.js` request core (F2, client half)

What it keeps:

1. Every project-scoped request sends `X-Project-Path` when a project is set;
   project-less routes (`/api/config`, `/api/version`, `/api/projects*`) never
   send it.
2. A response body that is empty or not JSON parses to `null`.
3. A `fetch` rejection propagates to the caller unchanged, except in
   `ensureSceneListed` and `getVersion`, which catch it as today.
4. GET wrappers return the body on success and throw `Error(message)` on
   failure. The message is the first of `data.message`, `data.error`, then the
   wrapper's current fallback text (`GET /api/... failed (<status>)`). Step 1
   (B3) already makes every GET wrapper read both fields, so M2 changes no text.
5. Write wrappers return one result shape (D2):
   `{ ok, status, reason, message, data }`. `ok` is `res.ok && data?.ok !== false`
   for routes whose body carries `ok`, and `res.ok` for PUT `/api/note`.
   On failure, `reason` is `data.reason`, else `'stale-mtime'` for 409,
   else `'error'`. `message` follows behavior 4, with the wrapper's current
   stale fallback text on 409.
6. `saveNote` keeps its hybrid: 409 returns the stale result; any other failure
   throws `Error(message)` (the `doSave` catch path depends on it).
7. `ensureSceneListed` never throws; on a network failure it returns
   `{ ok:false, reason:'error', message:'The scene list could not be checked.' }`.

Interfaces:

```js
// web/api.js — private core.
async function call(method, route, { body, project = true } = {}) // → { res, data }
function messageOf(data, fallback) // → string
async function getJson(route, label, opts) // throws Error(messageOf(...))
async function send(method, route, body, { fallback, staleMessage, project } = {}) // → WriteResult
// WriteResult = { ok:boolean, status:number, reason:string|null, message:string|null, data:object|null }
```

Exported names and arguments do not change. Return shapes change only for the
write wrappers: `createItem`, `deleteItem`, `createSnapshot`, `restoreSnapshot`
(were `{ok,status,data}`; gain `reason`, `message`) and `setSceneCharacters`,
`reorderScenes`, `putTimeline`, `setDailyTarget`, `setWordTarget`,
`ensureSceneListed`, `saveNote` success (were `{ok:true, ...data}`; success
fields move under `data`). The caller migration updates every read of those
fields in `web/app.js` and `web/timeline.js`.

Patterns to follow: the current `json()` helper (`web/api.js:20`).

### M3 — `web/session.js` editor session (F1)

What it keeps (read from `web/app.js` at `dbc1c7b`):

1. Opening an editor instance clears the dirty flag and supersedes every
   earlier instance (`renderEditor`, `app.js:1816–1818`).
2. A body edit, a synopsis or status input, or a synopsis paste marks the
   session dirty (`app.js:1877, 1892, 1903, 1963`).
3. Leaving with no dirty edits proceeds with no prompt. Leaving with dirty edits
   asks the injected `confirm`. On OK, the dirty flag clears and the caller sets
   the status line to `Ready.`. On cancel, nothing changes
   (`confirmDiscardIfDirty`, `app.js:1707–1715`).
4. A save takes a ticket bound to the current instance. After any await, the
   save checks `ticket.isCurrent()`. A stale ticket never touches the dirty flag
   (`app.js:2007–2008`, V7).
5. A settled save clears the dirty flag only when the live body, synopsis, and
   status all equal what was sent (`app.js:2059–2061`). Else the flag stays and
   the caller shows `Saved — newer edits are unsaved.`.
6. "Reload from disk" clears the dirty flag only for a current instance. Today
   the handler has no check after its `await getNote` (`app.js:2091–2104`).
   This is B8 (plausible, not reproduced); the session rule closes it.
7. A confirmed remove of the open item clears the dirty flag only after the
   delete succeeds, and only if that item is still the open item (34aa1c9,
   and the B4 fix from step 1).
8. `destroyEditor` and `resetProjectState` end the instance: the dirty flag
   clears and any pending ticket goes stale.
9. `isDirty()` feeds `beforeunload`, `currentSceneStat().unsaved`, the restore
   refusal (`app.js:2781`), and the remove confirm's discard sentence.

Interfaces:

```js
// web/session.js — pure, no DOM.
export function createEditorSession({ confirm }) // → EditorSession
// EditorSession:
//   open() → Instance            behaviors 1, 8 (supersedes the previous one)
//   close() → void               behavior 8
//   isDirty() → boolean          behavior 9
//   markDirty() → void           behavior 2
//   requestLeave(text) → boolean behavior 3 (calls confirm(text) only when dirty)
//   discardIf(instance) → void   behavior 7 (clears only when instance is current)
// Instance:
//   isCurrent() → boolean
//   beginSave(sent) → Ticket     sent = { body, synopsis, status }
//   markClean() → void           behavior 6 (no-op when not current)
// Ticket:
//   isCurrent() → boolean        behavior 4
//   settle(live) → boolean       behavior 5; false and no effect when stale
export function sameFields(a, b) // → boolean; body, synopsis, status strict-equal
```

`web/app.js` keeps one module-level `editorSession = createEditorSession({ confirm: (t) => window.confirm(t) })`.
`state.dirty` and `editorRenderToken` are removed. `confirmDiscardIfDirty()`
stays as a thin wrapper: `requestLeave(TEXT)`, then `setStatus('Ready.')` on a
discard.

Decisions:

- **D1 (M1 scope).** A table plus per-route overrides, not a pure global table.
  Rejected: one global table. It would move `not-found` on `/api/scene-ensure`
  from 400 to 404, which is a behavior change.
- **D2 (M2 shape).** Write wrappers return an envelope with the body under
  `data`. Rejected: spreading the body into the result. The body carries its
  own `ok`, `reason`, and `message`, which would shadow the computed fields.
  Rejected: one shape for reads too. Every read caller uses try/catch today, so
  the change is wide and buys nothing.
- **D3 (M3 seam).** `confirm` is injected; no port for the DOM. One adapter
  (`window.confirm`) plus the test fake. The session holds no DOM.
- **D4 (M3 ticket vs callback).** The save returns a ticket the caller polls
  after each await, not a callback. `doSave` has four await points with
  different early-return texts; a ticket keeps those texts in `app.js`.

## Part 3 — Execution

### Build order

Each step runs on its own branch `step/<n>-<slug>` from `main`. Steps 1, 3, and
4 all edit `web/app.js`, so every step runs in sequence.

1. `step/1-scan-bugs` — B-fixes. Phases: fix, regression tests, runtime QA, docs, close.
2. `step/2-reason-table` — M1.
3. `step/3-api-core` — M2.
4. `step/4-editor-session` — M3.

Steps 2–4 run the five phases:

1. **Interface (orchestrator).** Write the module file with every signature and
   `TODO` bodies (M2: the private core with `TODO` bodies). `npm run check`
   passes. This commit is the step commit and the contract.
2. **Wave (subagents).** Three tasks with disjoint "Owns" lists, at the same time.
3. **Integrate (orchestrator).** Merge the task branches. Re-run `npm run check`.
   Review each diff (`git diff --stat`, then the hunks). Run one mutation per
   behavior class and confirm a named test fails.
4. **Runtime QA (orchestrator).** Browser pass on `node scripts/qa-server.js start --rm`
   (never the real vault).
5. **Docs, then close.** Docs task, gate boxes, merge to `main`, specialist-rag
   reindex if a `story-studio` domain exists, remove task worktrees and branches,
   `node scripts/restart-server.js`.

### Tasks

| Code | Model | Owns | Work |
|------|-------|------|------|
| T1.1 | sonnet | `server/index.js`, `web/api.js`, `web/app.js`, `test/snapshots.test.js`, `test/api-client.test.js` | B1–B4, B6 with regression tests that fail first. |
| T1.2 | haiku | `ARCHITECTURE.md` § Known boundaries, `CHANGELOG.md` | B7 and changelog. |
| T2.1 | sonnet | `server/reasons.js` | Implement M1. |
| T2.2 | haiku | `test/reasons.test.js` | Tests A-M1.* against the contract. |
| T2.3 | sonnet | `server/index.js` | Replace the 10 chains with `sendResult`. |
| T3.1 | sonnet | `web/api.js` | Implement the core and move every wrapper onto it. |
| T3.2 | sonnet | `test/api-client.test.js` | Tests A-M2.* with a fake `globalThis.fetch`. |
| T3.3 | sonnet | `web/app.js`, `web/timeline.js` | Migrate reads of the changed write shapes. |
| T4.1 | sonnet | `web/session.js` | Implement M3. |
| T4.2 | haiku | `test/session.test.js` | Tests A-M3.* against the contract. |
| T4.3 | opus | `web/app.js` | Migrate every `state.dirty` and token site to the session. |
| T*.d | haiku | `ARCHITECTURE.md`, `CHANGELOG.md`, `CLAUDE.md`, living headers | Docs per step. |

T3.1 and T3.3 depend on one contract (D2). The step-3 interface commit writes
the `WriteResult` shape in `web/api.js` before the wave.

### Dispatch rules

- Set `model` on every dispatch.
- One worktree per task: `git worktree add .claude/worktrees/<task> -b <branch> <step-commit>`.
  Copy the git-ignored `web/bundle.js` into the worktree (or run `npm run build`)
  and symlink `node_modules`.
- Every prompt holds: the worktree path; the "Owns" list with "edit no other
  file; stop and report"; the contract file with "do not change a signature;
  stop and report"; the spec sections for the module; the project invariants
  from Part 1 pasted in; the specialist-rag domain if one exists; the commands
  (`npm run check`); the commit rule (Conventional Commits, author Joe, no
  co-author trailer); the report format (files changed, tests run with counts,
  open questions).
- Test tasks follow `~/.claude/standards/advanced/orchestration.md` § Spec rules
  for test-writing waves: assert preconditions first, never rewrite an
  expectation to match an unexplained result, name a red test red.

### Acceptance tests

Step 1:

- A-B1: POST `/api/snapshots/restore` with a payload path outside the project
  answers 400 `bad-payload`; no scene file changes.
- A-B2: POST `/api/snapshots` with a manifest scene missing on disk answers 409
  `missing-scenes`; no snapshot file is written.
- A-B3: with a fake `fetch` that answers 400 `{error:'Project folder does not exist.'}`,
  each of the four GET wrappers throws that exact text. (Lives in
  `test/api-client.test.js`, created in step 1 and extended in step 3.)
- A-B4: runtime QA: delay `DELETE /api/item` 6 s, remove scene A, open scene B,
  type, wait. Scene B stays open with its text, the dirty guard fires on leave,
  and the binder no longer lists A.
- A-B6: browse on a `chmod 000` snapshot answers 500 `unreadable` with no
  absolute path in the body; a garbled snapshot answers 500 `unreadable`; a
  `../` path answers 400 `bad-path`.

M1 (`test/reasons.test.js`):

- A-M1.1: every reason in behavior 1 maps to 409.
- A-M1.2: every reason in behavior 2 maps to 400.
- A-M1.3: `not-found` maps to 404; with `{ 'not-found': 400 }` it maps to 400.
- A-M1.4: an unknown reason, `undefined`, and `''` map to 500.
- A-M1.5: `REASON_STATUS` is frozen.
- A-M1.6 (route): one request per route in `server/index.js` that today has a
  chain gets the same status and body as at `dbc1c7b` (+ step 1). Pin with the
  existing route tests plus new cases for any route with no status test.

M2 (`test/api-client.test.js`, fake `fetch`):

- A-M2.1: a project-scoped GET sends `X-Project-Path`; `getConfig` does not.
- A-M2.2: a GET failure with `{error}` only throws that text; with `{message}`
  only throws that text; with no body throws the fallback with the status.
- A-M2.3: a non-JSON body parses to `null` and the fallback text is used.
- A-M2.4: `deleteItem` 409 `{reason:'stale-mtime', message}` returns
  `{ ok:false, status:409, reason:'stale-mtime', message, data }`.
- A-M2.5: `reorderScenes` 409 with no body returns the current stale fallback text.
- A-M2.6: `saveNote` 409 returns the stale result; 400 throws; 200 returns
  `ok:true` with the body under `data`.
- A-M2.7: `ensureSceneListed` with a rejecting `fetch` returns the fixed error result.
- A-M2.8: `createItem` 200 `{ok:true, path, title}` returns `ok:true` and `data.title`.
- A-M2.9: a body with `ok:false` on a 200 returns `ok:false`.

M3 (`test/session.test.js`, fake `confirm`):

- A-M3.1: a new session is clean; `markDirty` makes it dirty.
- A-M3.2: `open()` clears dirty and makes the previous instance stale.
- A-M3.3: `requestLeave` on a clean session returns true and never calls `confirm`.
- A-M3.4: `requestLeave` on a dirty session calls `confirm(text)` once; OK clears
  dirty and returns true; cancel keeps dirty and returns false.
- A-M3.5: `settle` with equal fields clears dirty and returns true.
- A-M3.6: `settle` with a changed body, synopsis, or status keeps dirty and
  returns false (three cases).
- A-M3.7: a ticket from a superseded instance: `isCurrent()` is false and
  `settle` changes nothing, even with equal fields.
- A-M3.8: `close()` clears dirty and makes the open ticket stale.
- A-M3.9: `markClean` on a stale instance changes nothing; on the current one
  clears dirty.
- A-M3.10: `discardIf` clears dirty for the current instance only.
- A-M3.11: `sameFields` treats `null` and `null` as equal and `null` and `''` as different.

Unchanged tests that must pass with no expectation edit: all of
`test/architecture.test.js` (R-V2, R-H15), `test/api.test.js`,
`test/items.test.js`, `test/snapshots.test.js`, `test/snapshots-diff.test.js`,
`test/reorder.test.js`, `test/word-target.test.js`, `test/daily-goal.test.js`,
`test/timeline.test.js`.

Gate command: `npm run check` (all pass, 0 failures).

Runtime QA (QA fixture, browser), steps 3 and 4:

- Save a scene; the status line reads `Saved — <n> words`.
- Edit, then click another scene; the discard confirm appears; cancel keeps the
  edits; OK opens the other scene.
- Edit synopsis only, then navigate; the confirm appears.
- Save, then type during the save (slow route); status reads
  `Saved — newer edits are unsaved.` and the dirty guard still fires.
- Remove the open scene with edits; the discard sentence appears; after
  removal the corkboard shows.
- Stale delete (manifest touched on disk) asks again.
- Add a scene, add a character to a scene, reorder on the corkboard, set the
  word target: each still works and shows its current text.
- Reload the page with edits; the browser leave prompt appears.

### Gates

- Owner approval of this spec before step 1.
- Per step: `npm run check` green, the gate boxes, and the string-literal diff
  review. Owner review of each step diff is a standing approval per
  `~/.claude/CLAUDE.md` (spec approval covers step merges); the owner-review
  boxes stay for the owner.
- Owner review: the step-1 behavior changes (B-fixes) and the final MVP-style
  pass after step 4.

### Consistency

- The non-goal "PUT `/api/note` bodies do not change" agrees with M1 D1 and M2
  behavior 6.
- The non-goal "GET wrappers keep throwing" agrees with M2 behavior 4 and D2.
- The F3 non-goal leaves the path-compare guards. B4/B5 fixes, if any, add a
  local check and do not build an epoch module.
- Every route chain M1 replaces keeps its status, proven by A-M1.6.

## Bug repro results

Run 2026-12-20 against a temp fixture and `qa-server.js start --rm`. No repo
file and no real vault touched.

- **B3 reproduced.** All four routes return `400 {"error":"Project folder does not exist."}`.
  The real `web/api.js` throws `GET /api/<route> failed (400)` for each.
- **B4 reproduced.** Steps in A-B4. After the delete resolved, the URL was
  `#/corkboard`, the editor was gone, and the typed text was not on disk. No
  prompt appeared. `openItem`/`openNote` never check `state.removing`.
- **B5 not reproduced (confirmed by code only).** A same-project close and
  reopen within one round-trip lets an older `getProject()` overwrite fresh
  state. Same-project data only, so no cross-project leak. Deferred with F3
  (project epoch); not in this spec.
- **B6 reproduced.** EACCES, garbled payload, and `../` all answer 400
  `bad-path`. The EACCES body includes the absolute snapshot path.
- **B8 not run.** "Reload from disk" has no stale check after its await
  (`web/app.js:2091–2104`). M3 behavior 6 closes it without a separate fix.
