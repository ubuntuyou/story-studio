# TICKET: Dictionary per project — one `Studio/dictionary.json` per project

Status: **spec for owner approval**. Build starts only after the owner approves
this spec; the companion gate (`GATE_dictionary-per-project.md`) is created at
that approval, per the Definition of done. Builder: Muse (pi).
Branch: `ticket/dictionary-per-project` (from `main`).

## Part 1 — General

### Scope

Today the dictionary is one global `localStorage` key (`story-studio.dictionary`
in `web/app.js`). Entries typed for one book autocorrect in every other book.
This ticket makes the entries unique per project: each project owns
`Studio/dictionary.json` on disk, loaded through `X-Project-Path` like the
timeline sidecar. The autocorrect engine, the rail UI, and the import-from-titles
behavior do not change.

Decisions locked by this spec (owner approval of the spec locks them; the
builder does not revisit them):

- **D1. Storage home.** Server sidecar `Studio/dictionary.json`, mirroring
  `server/timeline.js`. Rejected: a per-project `localStorage` key (browser-local,
  lost on data clear, orphaned when a folder moves) and a manifest `longform:`
  key (pollutes the book's manifest with studio state).
- **D2. Migration of the existing global entries.** The first project opened
  with no sidecar file inherits the global `localStorage` entries, written once
  via a normal PUT, then the global key is removed. Only the first project gets
  them — the global bucket cannot be split fairly. If the PUT fails, the key
  stays for the next open.
- **D3. Write contract.** Mtime guard like the timeline: PUT refuses a stale
  `expectedMtimeMs` with 409 `stale-mtime`; a PUT without a mtime against an
  existing file is 400 `expected-mtime-required`. No last-write-wins.

### Constraints

- Only `server/vault.js` and `server/projects.js` import `fs`. All other
  modules call their exports.
- The autocorrect toggle stays session-scoped and global (`state.autocorrectEnabled`).
  Only the entries become per-project.
- Do not rebuild `web/bundle.js`. This ticket does not change `web/editor.js`.
- Do not start, stop, or restart the `:4599` server.
- Tests never touch the real vault. Tests use `makeProjectFixture` or a
  `mkdtempSync` temp directory under `/tmp/`.
- Do not add a dependency.
- Commits use Conventional Commits. Do not add a co-author trailer.
- Write comments and docs in short, active, present-tense sentences.

### Non-goals

- No engine change: `web/dictionary.js` (`fold`, `normalizeEntry`,
  `createDictionary`, `matchAt`, `seedEntries`) is untouched.
- No editor change: `web/editor.js` still reads entries through the injected
  `getDictionary()` getter. No `web/index.html` or `web/style.css` change.
- No manifest change. The `longform:` block does not gain a dictionary key.
- No change to import-from-titles, the inline add prompt, or the right-click
  menu add/remove flows. They call the same five mutation sites, now async.
- No shared/global dictionary, no per-entry project tags, no export/import of
  dictionary files.
- No change to `server/projects.js`, `server/snapshots.js`, or the project
  scaffold.

## Part 2 — Product

### What to build

1. A server deep module `server/dictionary.js` that owns the
   `Studio/dictionary.json` format, validation, and the mtime-guarded write.
2. Three raw-IO helpers in `server/vault.js` next to the timeline trio.
3. `GET`/`PUT /api/dictionary` routes in `server/index.js`.
4. `getDictionary` / `putDictionary` wrappers in `web/api.js`.
5. `web/app.js`: async load on project open, async save on the five mutation
   sites, `dictionary` / `dictAddOpen` / `dictError` moved to the per-project
   state block, and the one-time legacy migration (D2).

### Where it lives

- `server/dictionary.js` (new). Imports `fold` and `normalizeEntry` from
  `../web/dictionary.js` — that module is pure (no DOM, no `fs`, no imports),
  so Node loads it directly and the validation rules stay single-sourced.
  No `fs` import here.
- `server/vault.js`
  - Add `statDictionaryMtime`, `readDictionaryRaw`, `writeDictionaryFile`
    mirroring `statTimelineMtime` / `readTimelineRaw` / `writeTimelineFile`
    (near line 584). A missing file reads as `null`, never an error.
    `writeDictionaryFile` creates parent folders before calling
    `writeTextAtomic`.
- `server/index.js`
  - Import `getDictionary` and `putDictionary` from `./dictionary.js`,
    bare, like the timeline import above it.
  - Add `GET /api/dictionary` and `PUT /api/dictionary` next to the timeline
    routes (near line 280). Both call `projectDirFromRequest` first.
  - GET failure: send 400 `{ ok: false, reason, message }` from the result,
    like the timeline GET. PUT: `sendResult(res, result, { project: true })`.
- `server/reasons.js`: add `'bad-entries': 400` to the 400 block. No other
  entry: `stale-mtime` and `expected-mtime-required` already exist;
  `invalid-file` / `version-unsupported` only leave the GET route, which does
  not use `sendResult`.
- `web/api.js`: add `getDictionary()` and `putDictionary(entries,
  expectedMtimeMs)` next to `getTimeline` / `putTimeline`.
- `web/app.js`
  - State: move `dictionary`, `dictAddOpen`, `dictError` from the
    session-level block to the per-project block; add
    `dictMtimeMs: null` there. `resetProjectState()` assigns all four
    (`dictionary: []`, `dictAddOpen: false`, `dictError: null`,
    `dictMtimeMs: null`) — the `R-H15` architecture test then covers them.
    Update the `resetProjectState` header comment: dictionary is no longer a
    session-level key.
  - `loadDictionary()` becomes `async`. It fetches, runs the legacy
    migration (D2), sets `state.dictionary` / `state.dictMtimeMs`, and
    renders. It never throws: a fetch failure sets entries to `[]`,
    `dictMtimeMs` to `null`, and the status line reports
    `Dictionary could not be loaded — ${message}.`
  - `saveDictionary()` becomes `async`, returns a boolean. It PUTs
    `state.dictionary` with `state.dictMtimeMs`. On success it updates
    `state.dictMtimeMs` from `result.data.mtimeMs` and returns `true`.
    On failure — a non-ok envelope or a thrown fetch — it reloads from the
    server (`loadDictionary()`), sets the status line to the failure
    message, and returns `false`. Callers set their success status only
    when it returns `true`.
  - Call `await loadDictionary()` in `openProjectByPath()` after
    `setProjectPath` + a successful `refreshProject()`, before
    `showView('corkboard')`. Call it in `boot()` after the stored-project
    probe succeeds and `setProjectPath` is set, before `getProject()`.
    Remove the boot-time `state.dictionary = loadDictionary()` and the
    `renderDictionary(); // dictionary rail does not depend on the project
    model` line — the binder is hidden in picker mode, so an empty
    dictionary until a project opens is correct.
  - The five mutation sites become `async` and `await saveDictionary()`:
    `submitDictAdd`, `confirmRemoveEntry`, `importFromVault` (only when
    `added > 0`, unchanged), the menu add `submit`, and `onRemoveClick`.
    Their local `state.dictionary` mutation and `renderDictionary()` stay
    as-is; only the success `setStatus` is gated on the save result.
  - Project-switch guard: `loadDictionary` and `saveDictionary` capture
    `state.projectPath` before the await and discard the result when it has
    changed (the `refreshProject` / `timelineCommit` pattern). A save that
    resolves after a switch never PUTs into the new project.
  - `DICT_STORAGE_KEY` stays, as the legacy global key. It is read and
    removed only by the migration inside `loadDictionary()`. Nothing writes
    it again.

### Interfaces

File format (version 1), key order as written:

```json
{
  "version": 1,
  "entries": [
    { "typed": "aine", "spelling": "Áine" }
  ]
}
```

```js
// server/dictionary.js
export const DICTIONARY_DIR = STUDIO_DIR;
export const DICTIONARY_FILE = 'dictionary.json';
export const VERSION = 1;

export function dictionaryPath(dir)          // path.join(dir, STUDIO_DIR, DICTIONARY_FILE)
export function parseDictionary(raw)         // { ok: true, entries } | { ok: false, reason, message }
export function validateEntries(entries)     // { ok: true, entries } | { ok: false, reason, message }
export function serializeDictionary(entries) // JSON.stringify({ version: VERSION, entries }, null, 2) + '\n'
export async function getDictionary(dir)     // { ok: true, entries, mtimeMs } | parse failure
export async function putDictionary(dir, { entries, expectedMtimeMs = null } = {})
                                            // WriteResult: { ok, changed?, entries?, mtimeMs? }
```

Rules:

- `parseDictionary(null)` returns `{ ok: true, entries: [] }` — a missing
  file is a fresh start. Unparseable JSON → `invalid-file`. Non-object or
  array top level → `invalid-file`. `version !== 1` →
  `version-unsupported`. `entries` not an array → `invalid-file`.
  Each entry runs through `normalizeEntry`; invalid entries drop, and the
  first entry per folded trigger wins. The read path repairs; it never
  refuses a file for a bad entry.
- `validateEntries` refuses, with `reason: 'bad-entries'`: non-array input;
  any entry `normalizeEntry` rejects; any entry whose folded trigger is
  empty; any duplicate folded trigger. PUT refuses rather than silently
  dropping user data on write. The client already dedupes before saving,
  so a refusal here means the caller bypassed the client rules.
- `getDictionary(dir)` returns the parsed entries and
  `statDictionaryMtime(abs)`. A parse failure returns the parse result
  unchanged.
- `putDictionary`: validate first. When the file exists and
  `expectedMtimeMs` is not a number → `expected-mtime-required`. Serialize
  and write through `writeDictionaryFile`. A stale write returns
  `{ ok: false, reason: 'stale-mtime', message: 'The dictionary changed
  since it was read. Reload before saving.' }`. Success returns
  `{ ok: true, changed, entries, mtimeMs }` with `mtimeMs` the new mtime
  when `changed`, else the stat taken before the write.
- `GET /api/dictionary` returns
  `{ ok: true, entries, mtimeMs }`.
- `PUT /api/dictionary` takes `{ entries, expectedMtimeMs }` and returns the
  `putDictionary` result through `sendResult(..., { project: true })`.

```js
// web/api.js
export async function getDictionary() {
  const data = await getJson('/api/dictionary', 'GET /api/dictionary');
  return { entries: data.entries ?? [], mtimeMs: data.mtimeMs ?? null };
}
export async function putDictionary(entries, expectedMtimeMs) {
  return send('PUT', '/api/dictionary', { entries, expectedMtimeMs }, {
    fallback: 'PUT /api/dictionary failed',
    staleMessage: 'The dictionary changed since it was read. Reload before saving.',
  });
}
```

Legacy migration (D2), inside `loadDictionary()` after a successful GET:

1. If the GET reports `mtimeMs !== null` (a sidecar file exists), do
   nothing. The file is the source of truth.
2. If `mtimeMs === null`, read `DICT_STORAGE_KEY`. Missing, corrupt, or
   non-array → no migration, `state.dictionary = []`. Normalize and dedupe
   with the same rules as the old `loadDictionary()`; empty after that →
   no migration.
3. PUT the migrated entries with `expectedMtimeMs: null`, calling
   `putDictionary` directly (not `saveDictionary()`, to avoid recursion).
   On success, remove the global key. On failure, keep the key, keep the
   migrated entries in memory, and report the failure in the status line.
4. The migration runs at most once per project per open: it only runs when
   no file exists, and a successful PUT creates the file.

### Patterns to follow

- `server/timeline.js` + its `vault.js` trio: format module owns the file,
  validation, and write contract; `vault.js` owns the disk.
- `timelineCommit` in `web/app.js`: capture `requested = state.projectPath`
  before the await; re-check after.
- The old `loadDictionary()` repair rules (drop invalid, first per folded
  trigger wins) move into `parseDictionary`.

## Part 3 — Execution

### Build order

1. Add the `vault.js` trio and `server/dictionary.js` with
   `test/dictionary-server.test.js` (parse/validate/serialize/get/put on a
   temp fixture). Run `npm run check`.
2. Add the routes and the `'bad-entries'` reason. Add API round-trip tests
   to `test/dictionary-server.test.js` (spawned server on a temp project,
   following the `test/timeline.test.js` pattern).
3. Add `getDictionary` / `putDictionary` to `web/api.js` with
   `test/api-client.test.js` cases (header, 409 envelope, failure text).
4. Rework `web/app.js`: state moves, async load/save, the two open paths,
   the five mutation sites. Run `npm run check`.
5. Update the docs: `ARCHITECTURE.md` (dictionary section: sidecar storage,
   mtime guard, migration), `docs/discovery/DISCOVERY_dictionary.md` (replace the
   localStorage persistence invariant), `CLAUDE.md` (dictionary persistence
   bullet), `CHANGELOG.md` under `[Unreleased]`.
6. Browser QA on a `/tmp` copy via `node scripts/qa-server.js` (two
   fixture projects). See Browser QA below.

### Acceptance tests

Command: `npm run check`. All tests are in `test/dictionary-server.test.js`
unless stated.

- A-DP.1 `parseDictionary(null)` → `{ ok: true, entries: [] }`. Garbled JSON,
  array top level, `version: 2`, and non-array `entries` → `ok: false` with
  reasons `invalid-file`, `invalid-file`, `version-unsupported`,
  `invalid-file`.
- A-DP.2 `parseDictionary` drops an invalid entry and keeps the first entry
  per folded trigger (`aine` → `Áine`, then `AINE` → `Aine` drops).
- A-DP.3 `validateEntries` accepts a clean list (normalized: whitespace
  collapsed) and refuses non-array, invalid entry, empty folded trigger,
  and duplicate folded trigger, all with `reason: 'bad-entries'`.
- A-DP.4 `getDictionary` on a project with no `Studio/` folder → entries `[]`,
  `mtimeMs: null`, and creates nothing on disk. `putDictionary` creates
  `Studio/dictionary.json` with `version: 1` and returns `changed: true`.
- A-DP.5 A second `putDictionary` with the same entries and the returned
  `mtimeMs` returns `changed: false` and the same `mtimeMs`. A PUT with a
  wrong `mtimeMs` returns `stale-mtime` and leaves the file bytes unchanged.
- A-DP.6 A PUT without `expectedMtimeMs` against an existing file returns
  `expected-mtime-required`; against a missing file it succeeds.
- A-DP.7 API round-trip (spawned server, temp fixture): `GET` without
  `X-Project-Path` → 400; `PUT` with a duplicate trigger → 400
  `bad-entries`; `PUT` stale → 409 `stale-mtime`; a clean `PUT` then `GET`
  returns the same entries.
- A-DP.8 `test/api-client.test.js`: `getDictionary` sends
  `X-Project-Path`; `putDictionary` 409 returns the WriteResult envelope
  with `reason: 'stale-mtime'`; a 500 GET throws with the server message.
- A-DP.9 `grep -n "localStorage.setItem(DICT_STORAGE_KEY" web/app.js` has
  no match. `grep -n "import.*node:fs" server/*.js` matches only
  `vault.js` and `projects.js`.
- A-DP.10 `npm run check` is green with no other expectation changed.

### Browser QA

Run on a `/tmp` copy with `node scripts/qa-server.js` (never the real vault).
Two projects, A and B, opened in one browser session:

- Add `aine` → `Áine` in A. Switch to B: the Dictionary rail is empty and
  typing `aine ` does not correct. Switch back to A: the entry is present
  and typing `aine ` corrects to `Áine `.
- Right-click add and remove in A persist after a page reload; the editor
  autocorrect follows the removal immediately.
- Import from vault in B seeds B's titles only; A is unchanged.
- With a legacy global key seeded in `localStorage`, opening a project with
  no sidecar migrates the entries into `Studio/dictionary.json` and removes
  the global key. Opening a second project afterwards starts empty.

### Gates

The gate file is created after the owner approves this spec. The builder
does not check the Review or Owner boxes.

### Consistency

- "The read path repairs, the write path refuses": GET drops bad entries so
  a hand-edited file never locks the user out; PUT refuses so the studio
  never silently discards an entry it was asked to store.
- "No sidecar file = fresh start" and "migration writes the file": the
  migration PUT creates the file, so the next open takes the file branch.
- "Save failure reloads from the server": the local optimistic mutation is
  discarded in favor of disk truth, matching the stale-mtime reload flow
  for notes.

## Notes

- The real project folder has no `Studio/dictionary.json` today; its entries
  live only in the owner's browser `localStorage`. D2 moves them into the
  project on the first open after this ships.
- `scripts/fixtures/dictionary-paste.json` seeds entries via `localStorage`
  in QA. Update its description and the QA seeding to the sidecar when the
  gate's browser QA runs; the fixture's scene content does not change.
