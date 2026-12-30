# Architecture

Story Studio is a local, localhost-only web app for writing long fiction.
One Node server, one vanilla ES-module frontend, one deep filesystem module.
The vault stays the source of truth; the studio writes into it surgically and
never keeps a database.

## Seams: `vault.js` (file operations) and `projects.js` (project lifecycle)

`server/vault.js` is the deep module that hides every note/manifest file-system decision (including
the static-asset read), and `server/projects.js` is the deep module that hides every project-lifecycle
decision (resolve, browse, scaffold). Only those two import `fs`; everything else calls their helpers.
No new file may import `fs` — move the work behind `vault.js`/`projects.js` instead.
`test/architecture.test.js` enforces both directions (allowlist is never extended; entries that
drop the import are removed). `index.js` passes project paths from the `X-Project-Path` header and
does no filesystem work beyond the static asset read.

`server/timeline.js` is the new timeline logic module: validation, normalization, serialization,
`seedTimeline(scenes)` (manifest-ordered scenes, x = 300 + i*340, alternating sides, in memory only),
and whole-file `getTimeline` / `putTimeline` with the exact-mtime stale guard. It is logic-only — no imports
of `fs`, no direct file I/O: all sidecar files live behind `vault.js` (`statTimelineMtime`, `readTimelineRaw`,
`writeTimelineFile`). Sidecar path is `Studio/timeline.json` inside the project folder (the visible
`STUDIO_DIR` folder in `vault.js`, shared with the daily goal and snapshots so vault sync carries it).

`server/lint.js` is the prose-report logic module: `lintScene(body)` / `lintBook(scenes)` —
sentence split, word counting, top-15 stopword-filtered words (min 4 chars), adverb `-ly` hits
(excluding the really/very/just/even set), passive markers (`was/were/been` + participle-like
follow-word) and really/very/just/even hits — pure text heuristics with no fs, mirroring
`timeline.js`'s logic-only discipline. Book-level figures are sums plus weighted `words/sentences`.
Missing scenes contribute zeros and are marked, never invented. One contract caller: the route,
`GET /api/report` — bodies are read fresh per request (`buildProjectWithBodies`), no cache.
Heuristics, stopword list and failure modes: `docs/discovery/DISCOVERY_lint.md`.

`server/vault.js` keeps the file-op rules:

- split frontmatter from body, join them back **byte-identically**
- surgical read/edit/write of one note (no re-serialization of YAML)
- wiki-link index and resolution (basename, case-insensitive, first match)
- excerpt and word count (structural lines are not prose)
- compile (join scene bodies in binder order)
- atomic writes (temp file, fsync, rename), exclusive new-file creation,
  file removal — each guarded or verifiable

Every other server file calls `vault.js` functions. The frontend talks only to
the JSON API in `index.js`. Adding a filesystem capability means extending
`vault.js` and nothing else.

The write contract is the whole product. `writeTextAtomic(absPath, content,
expectedMtimeMs)` is the shared primitive: exact-match mtime guard (no grace
window), refuses with `{ ok: false, reason: 'stale-mtime' }` on mismatch,
returns `{ ok: true, changed: false }` (no write at all) when the content is
identical, and writes atomically (temp file in the same directory, fsync,
rename — the original filename never moves). `writeNote` (one note's
body + targeted frontmatter edits) and the manifest edits both delegate to it.
`writeNewFile` uses exclusive `wx` creation — a new file never overwrites —
and `removeFile` deletes a file the item logic has already verified.

## Deep module: `project.js`

`project.js` owns everything about the manifest and the items:

- reads `longform.scenes` as the authoritative scene order (never filenames
  or the plot note); builds the scene list the UI renders (path, title,
  synopsis, status, word count, excerpt, missing flag); tolerates an empty
  scenes list
- surgical scenes-list append/remove/reorder (`editScenesListAppend` /
  `editScenesListRemove` / `editScenesListOrder`): pure byte-surgery on the
  manifest frontmatter, every other byte preserved, case-insensitive removal,
  throws when the block or entry is missing; the scenes marker line accepts
  block form (`scenes:`) and inline empty form (`scenes: []` — converted to
  block form on append). Non-empty inline lists are refused honestly by the
  caller (`readManifest`)
- Optional project root: `resolveProject(path, { root })` and `createProject({ …, root })` refuse
  a realpath outside `root` (symlink escapes included). `isWithinRoot` holds the rule. The
  server reads the root from `PROJECT_ROOT`; `scripts/qa-server.js` sets it to the fixture, so
  a project path that the browser remembers from the real vault cannot open in a QA session.
  With no `PROJECT_ROOT` (normal use, Tauri app) every folder is allowed.
- `sanitizeTitle` — required, 1–80 chars, no `/\:*?"<>|` or control chars,
  no trailing dot, whitespace collapsed
- item creation (`createItem`): plot note (fixed `Plot/<Title>.md`
  name — recreate-only, refuse if present), character (root `Characters/`
  file, refuse on duplicates), scene (manifest append first, then file —
  file-creation failure leaves the binder honestly "missing" rather than
  orphaning a file)
- item deletion (`deleteItem`): plot/character = file only; scene =
  manifest-mtime preflight refusal BEFORE any deletion, then file first
  then manifest-entry removal (owner-confirmed order); manifest-removal
  failure surfaces as a partial success with an honest warning. Scene
  removal is scoped to the manifest list: `norm` must equal
  `sceneRelPath(manifest, t)` for some listed `t` (checked before the mtime
  guard) — this refuses the manifest itself in every `sceneFolder` layout,
  unlisted scene-folder files, and nested paths with `unknown-item`
- tests build synthetic projects with `test/helpers/fixture.js`
  (`makeProjectFixture` — real file names/keys, filler bodies); no test
  reads the live vault (rule `R-V1` in `test/architecture.test.js`)
- scene reorder (`editScenesListOrder` + `reorderScenes`): pure byte-surgery
  on the scenes-list item lines only — the original item bytes are emitted in
  their new positions, blank lines keep their place, every other byte
  (other keys, the block end, the body) is untouched; validates the order is a
  permutation of the manifest's scene titles (case-insensitive, same length,
  no duplicates, no unknowns, no missing); mtime preflight before any write,
  atomic temp+fsync+rename via `writeTextAtomic`, no-op → `changed: false`
- book word target (`editWordTarget` + `setWordTarget`): pure byte-surgery on
  the manifest's `wordTarget` key — insert a missing key at the end of the
  `longform:` block (sibling indent, same line ending), replace an existing
  value in place, or remove the line when the target is cleared (`null`);
  every other byte (other keys, the scenes list, the body) is untouched; >1
  `wordTarget` key → refuse; mtime preflight before any write, atomic
  temp+fsync+rename via `writeTextAtomic`, no-op → `changed: false`

## Deep module: `projects.js`

`projects.js` owns everything about project lifecycle — which folder is a
project, how to scaffold one, and how to choose another:

- `resolveProject(rawPath)` — validates an absolute directory: exactly one root `*.md`
  with a parseable `longform:` block (subfolders never scanned) → `{ ok, dir,
  manifestAbs, manifestName, title }`; zero/multiple matches refused with an honest reason.
- `createProject({ title, location })` — exclusive-by-construction scaffold: `<location>/<Title>/`
  with `<Title> Manuscript.md` (block-form empty `scenes:`, `title`, `sceneFolder: Beats`),
  `Plot/<Title>.md` (tag-only seed), `Characters/`, `Beats/`. No overwrite, no recycle of
  an existing folder; collision → 409. Default location = the configured vault root.
- `browseDir(rawPath)` — immediate child directories of an absolute path, alphabetical,
  hidden skipped, `parent` field for one level up → `{ ok, current, parent, entries }`.
- `sanitizeTitle` — required, 1–80 chars, no `/\:*?"<>|` or control chars, no trailing dot
  (shared by project creation and item creation).
- `listManifests` / `parseLongformTitle` / `longformRegion` / `hasManifest` — the "what is a
  project?" checks, shared with `project.js` (which calls `findManifest` for every vault operation).

## Server: `index.js`

`index.js` is deliberately thin. It serves static files from `web/` and the
JSON API. Static text assets are gzip-compressed when the client accepts it
(compressed bytes cached in memory, keyed by path + mtime + size) and carry a
weak `ETag` (size + mtime) with `Cache-Control: private, no-cache`, so a
matching `If-None-Match` answers 304 with no body; JSON responses over 1 KiB
gzip the same way. `npm run build` minifies `web/bundle.js`.

Every request passes `checkRequest` (`server/request-guard.js`, pure) before
routing (S4, `R-S4`). The `Host` must be `127.0.0.1:<port>` or
`localhost:<port>` (else 403 `forbidden-host`). An `Origin`, when present,
must be the same local origin (else 403 `forbidden-origin`). A write request
with a body must send `Content-Type: application/json` (else 415
`unsupported-media-type`). The guard blocks cross-site and DNS-rebinding
writes. A malformed `Host` still gets 400 from the URL parse first.

- `GET /api/project` — binder metadata, scene list, `totalWords`,
  `wordTarget`, `manifestMtimeMs`
- `GET /api/note?path=<rel>` — frontmatter, body, mtime, word count
- `PUT /api/note` — atomic save; 409 on stale mtime
- `GET /api/manuscript` — compiled manuscript string
- `GET /api/report` — per-scene and book-level prose-lint stats (`ok: true`, `scenes` with zeros + `missing` flags for absent files, `book` with sums); bodies re-read per request
- `POST /api/item` — `{ kind, title? }` → 200 / 409 conflict / 400
  invalid-title or bad-kind / 500
- `DELETE /api/item?path=<rel>` with `{ expectedMtimeMs? }` — 200 (including
  partial-success warnings) / 400 expected-mtime-required, unknown-item,
  bad-kind / 404 not-found / 409 stale-mtime
- `PUT /api/scenes/order` with `{ order, expectedMtimeMs }` — 200
  (`{ ok, changed }`) / 409 stale-mtime / 400 bad-order,
  expected-mtime-required, bad-request
- `PUT /api/project/word-target` with `{ target, expectedMtimeMs }` — 200
  (`{ ok, changed, wordTarget }`) / 409 stale-mtime / 400 bad-target,
  expected-mtime-required, bad-request
- `GET /api/timeline` and `PUT /api/timeline` with `{ items, expectedMtimeMs }` — 200
  (`{ ok, changed, items, mtimeMs }`) / 409 stale-mtime / 400 bad-items,
  bad-request

It is the only module that parses HTTP. It never touches the filesystem
directly; it calls `project.js` and `vault.js`. Every project route resolves
`X-Project-Path` through `resolveProject` first (400 otherwise) and passes the
absolute directory down. New lifecycle routes:

- `GET /api/config` — `{ defaultLocation }` (the configured vault root; the only thing stored here)
- `GET /api/version` — build identity `{ version, commit, dirty, startedAt }` computed once at startup (short git HEAD, uncommitted tracked edits flagged dirty). The status bar chip shows it so a stale browser is visible after a server restart
- `GET /api/projects/open?path=<abs>` — `{ ok, dir, title }` / 400
- `GET /api/projects/browse?path=<abs>` — `{ current, parent, entries }` / 400
- `POST /api/projects` — `{ title, location? }` → 201 scaffold / 409 collision /
  400 invalid-title|invalid-location / 500
- `POST /api/scene-ensure` — `{ title }` → `{ ok, restored }`; stitches a scene back into the manifest block form when an external tool (e.g. the Longform plugin) rewrote it as inline `scenes: []` / 400 invalid-title / 409 append-failed

The path guard (`resolveSafePath`) still runs on every client-supplied relative
path inside a project — anything escaping the project folder is rejected with 400.

**Reason table (M1).** Every domain-result route sends through the private
`sendResult` helper, which maps the result's `reason` to an HTTP status via
`server/reasons.js` (`statusForReason` / frozen `REASON_STATUS`) and keeps the
route's existing body shape (whole result, or the `{ ok, reason, message }`
projection). Per-route `overrides` keep `not-found` at 400 on
`/api/scene-ensure` (404 elsewhere); unknown reasons map to 500. `sendResult`
is not exported; `reasons.js` imports nothing.

## Tauri shell

`src-tauri/src/main.rs` spawns the Node server as a sidecar and opens one
window on it. The server exports `startServer({ port, host = '127.0.0.1' })`,
which resolves when the server listens and rejects on a listen error.
Running `node server/index.js` calls `startServer` only when the file is
the entry script, so the browser workflow keeps its port rules and log
lines. The sidecar is a pinned Node binary (v22.24.0,
`scripts/fetch-node-sidecar.sh`, checksum-verified) shipped as a bundle
resource and spawned with `std::process::Command` on `server/index.js`
with `PORT=4600`. It ships as a resource, not a Tauri `externalBin`:
Tauri re-signs externalBin with the Hardened Runtime flag, which breaks
Node's JIT. The shell polls `GET /api/version` for up to 10 seconds
before showing the window, shows an error dialog and exits when the
server does not answer, and kills the sidecar on `ExitRequested` / `Exit`.
A crash skips those events, so the shell also holds the write end of the
sidecar's stdin and sets `EXIT_WITH_PARENT=1`: the OS closes the pipe when
the shell ends for any reason, and `server/index.js` then exits.
The shell accepts webview downloads (manuscript export) and
`capabilities/print.json` lets the app page call only the print command;
macOS blocks both by default.
`shell_rules.rs` also allows `blob:` URLs of the app origin, because WebKitGTK
checks that rule before a download. Release builds go through
`scripts/tauri-build.sh`, which keeps the builder's home path out of the binary.
The app uses the fixed port 4600, so `localStorage` keeps the theme and
recent projects across launches. `src-tauri/src/shell_rules.rs` holds
the pure navigation rules (`is_app_url`, `navigation_action`);
`main.rs` supplies only the Tauri calls and reads no vault or project
files. The app enforces a single instance, opens external http/https
URLs in the default browser, denies other navigation, and asks
`Stay` / `Leave` on close when the page's read-only
`window.__storyStudioDirty` getter (over the editor session's dirty
flag) reports unsaved text. `npm run app` runs the repo's current code
via `tauri dev`; `npm run app:build` packages an ad-hoc-signed
`src-tauri/target/release/bundle/macos/Story Studio.app` (115.6 MiB,
vs 263 MiB for the Electron build). The same shell packages as native
Windows (`nsis`, x64) and Linux (`AppImage`/`deb`, x64) apps with
`npm run app:build:win` and `npm run app:build:linux`; each build runs
on its native host, and no Proton or Wine is involved. The default
vault path uses `os.homedir()` so Windows (`%USERPROFILE%`) resolves
the same way macOS and Linux (`$HOME`) do. Project-relative paths use
`/` on every platform: `relPath` in `server/vault.js` and
`path.posix.join` build them, never a bare `path.relative`. The app
keeps its own storage, separate from the browser's; the dictionary
still loads from the project's `Studio/dictionary.json`.

## Manifest ownership vs external tools

Line endings (S2, `R-S2`): every manifest edit keeps the file's dominant line
ending. `editScenesList*` split on `\r?\n`, and every server `joinNote` call
passes `dominantLineEnding(text)`.

The manifest uses the `longform:` block as its format; the studio parses it
itself and no plugin is required. An external actor can rewrite `scenes:`
as inline `scenes: []` and add
`ignoredFiles: []` at any time. Story Studio never removes scenes automatically —
it only appends (create) or edits the note. When the user saves a scene, the app
calls `ensureSceneListed()` (server/project.js → `scenes:` block form, no-op when
already listed) so the rail matches what is on disk at save time. It cannot stop
the external rewrite from happening again; it only re-stitches the list.

## Frontend

`web/app.js` holds the UI state (picker ↔ project mode, projectPath, open item
path, note path,
editor, dirty flag, inline add-prompt state, removing state, add-error
state) and wires API → DOM. Nothing outside `api.js` talks to the filesystem.

**API result shapes (M2).** `web/api.js` keeps one private request core:
`call` (headers + body parsing), `getJson` (reads: return the body, throw
`Error(message)` on failure, message from `data.message` then `data.error`
then the `GET … failed (<status>)` fallback), and `send` (writes: one
`WriteResult` envelope `{ ok, status, reason, message, data }` with the
response body under `data`; `saveNote` keeps its hybrid — 409 returns the
stale result, other failures throw). `openProject`, `browseDirectories`,
`createProject`, and `getVersion` keep their special return shapes.

Project lifecycle is the one state-machine area worth naming: a per-project
slice (all keys between the `// per-project keys` marker and `// session`
marker — note paths, editor, add/removing/reorder, panelPicker, target/daily
editors, live baseline/delta, snapshots) plus a small session slice that
survives project opens (view, pickerDir, pickerError, picker, createForm,
recentProjects). `openProjectByPath()` resets the per-project slice before
setting `projectPath`; `closeProject()` resets it as well and clears the
stored project + `X-Project-Path` header; `resetProjectState()` is the
single reset of that slice, and an architecture test (`R-H15`) pins the
marker line and the key-list completeness. The reset is self-sufficient:
it destroys the editor, the timeline instance, and both popovers itself and
bumps `timelineMountId` / clears `timelineReady`, so a pending timeline GET
from the previous project can never mount into the new one (architecture
test `R-V2` pins this). Guards in `refreshProject()` (stale project path)
and `openProjectByPath()` (post-open failure) drop late responses that land
after a close→reopen cycle so a stale late response can never paint the
previous project into the new one.

The editor session (`web/session.js`, pure and unit-tested) owns the dirty
flag, the editor-instance token, the save-settle rule, and the leave guard.
`web/app.js` holds one session created with the single `window.confirm`
adapter. `open()` supersedes every earlier instance and clears dirty;
`close()` (called from `destroyEditor()`) does the same. `doSave()` saves
through an instance-bound ticket: a save superseded by a navigation only
sets a status line naming the saved note and never touches the session's
dirty flag, the live baseline/delta, or the editor UI; `ticket.settle(live)`
clears dirty only when body, synopsis, and status all still equal the sent
values, so text typed during a save stays unsaved. Synopsis and status edits
set dirty on `input` like body edits. `confirmDiscardIfDirty()` is a thin
wrapper over `session.requestLeave()` (confirms only when dirty; OK clears,
cancel keeps); `beforeunload` and the snapshot-restore refusal read
`session.isDirty()`. `confirmRemove()` clears dirty through
`session.discardIf(currentEditorInstance)` only after the delete succeeds
and the item is still open — never before the attempt.

- `web/index.html` — shell: binder (scenes, plot, characters, each with a
  per-section `+ Add` slot), corkboard, editor, note view, compile view.
- `web/app.js` — renders the rail for any section (scene / plot / character),
  opens the editor for any section (kind-aware: scenes get Synopsis + Status
  fields; plot/characters get body only), inline add prompts (no modals),
  per-section right-click remove menu (one item, exact-consequence
  confirmation), view switching (Alt+1/2/3/4 — corkboard / timeline / editor / compile, matching the tab order; Escape — ignored in editable content),
  and the shortcuts overlay (`?`, closes on Escape/`?`/backdrop click, ignored in editable content incl. the editor - display-only, no arrow-key nav).
  Keyboard shortcuts also write the URL hash (see below).
  View switching always goes through `showView()` — that's also the single
  route-construction point: it pushes `#/corkboard | #/editor[/path] | #/note/path | #/compile` into history (replaceState during restore).
  Boot parses the hash defensively (garbage → corkboard) and restores the route;
  browser back/forward re-runs the same restore on `hashchange`. A dirty editor
  confirms before any in-app leave; a refresh on an unsaved editor is guarded by
  the standard `beforeunload` dialog (no custom overlay).
- `web/api.js` — fetch client: every project-scoped call carries the open
  project's absolute path in `X-Project-Path`; new `getConfig` / `openProject` /
  `browseDirectories` / `createProject` RPCs; `setProjectPath()` sets the header.
- `web/app.js` — compile view: appends a freshly fetched Report section (`getReport()` -> `GET /api/report`; never cached client-side; re-renders on view switch and project refresh). Zeros render as zeros; missing scenes show zeros + a `(missing)` marker; book-level stats plus the top-15 overused words and a per-scene table; hidden in print.
- `web/app.js` — picker view is the entry state (`#/projects`): a full-width
  file browser (toolbar with Up, clickable breadcrumb, and Jump-to-folder;
  listing of immediate child directories with project/not-a-project badges,
  every folder enterable, Open only for projects, projects sorted first, a
  name filter; sidebar with inline create form and recent projects);
  hash routing and binder/panel/corkboard are inert until a project is open. Stored project in localStorage restores on boot; closing drops it back to
  the picker. The picker remembers its last browsed directory in localStorage
  (`story-studio.picker-dir`) and restores it before the default location
  (the home directory unless `VAULT` is set; `homeDir` from `/api/config`); a *Jump to folder…* field validates a typed
  absolute path before switching, and a failed browse keeps the previous good
  folder. The start order lives in pure `web/picker.js` (`startDirCandidates`);
  the breadcrumb, sort, and filter rules live there too (`pathSegments`,
  `sortPickerEntries`, `filterPickerEntries`).
  `beforeunload` still guards unsaved editor edits.
- `web/timeline.js` — the canvas module (pan via click-hold drag, wheel zoom anchored to the cursor,
  right-click add scene/note, double-click side flip, drag with same-side no-overlap clamp, click-to-open /
  edit note, remove with scene-file-untouched confirm, missing-scene dim + non-editor). The `Add scene…`
  prompt first lists scenes already in the project (`ctx.existingSceneTitles`) that are not on the line —
  picking one re-adds it without creating a file (ids match the manifest-creating path). Pure DOM + pointer state;
  no i/o, no fs imports. The ctx object injects project data (missing set, scenePathFor) and the commit
  callback (`onCommit(items)` → `putTimeline` in app.js).
- `web/index.html` — added `Timeline` tab (`#/timeline`) to the `.views` nav and `<meta>`-less
  `<section id="view-timeline">` view.
- `web/app.js` — owns `state.timelineItems` (null = unloaded; provisional seed on mount),
  `state.timelineMtimeMs`, `state.timelineZoom` (1), `state.timelinePan` ({x:0,y:0}); resets them
  via `resetProjectState()` on open/close; renders the canvas through `mountTimelineView()` with a
  stale-mount guard (`timelineMountId`); commits via `timelineCommit()` (awaits the mount-time
  `getTimeline` before PUT so a provisional seed is never persisted over disk,
  and refuses to PUT if the project switched while the mount was in flight);
  the timeline's `commit()` serializes through a `commitChain` promise, so a
  queued commit reads the newest items/acts when it starts and rapid moves
  land as ordered 200s instead of racing on `mtimeMs`; writes via
  `timelineAddScene()` which reuses `createItem('scene', title)` (manifest-append-first).
- `web/api.js` — `getTimeline()` → `{ items, mtimeMs }`; `putTimeline(items, expectedMtimeMs)` → `{ ok, changed, items, mtimeMs, reason? }`.
- `web/editor.js` — CodeMirror 6 setup, manuscript typography, live word
  count. Bundled by esbuild → `web/bundle.js` (gitignored; rebuild on change).
- `web/markdown.js` — small dependency-free Markdown renderer (headings,
  paragraphs, bold/italic, inline code, wiki links → clickable; v0.4 adds
  the `<u>` unescape and `~~` strikethrough with wiki-link placeholder
  protection; v0.5 adds the Obsidian-style `#tag` pass — see below).
- `web/format.js` — pure text logic for the right-click menu (see
  "Right-click text menu (v0.4)" below).
- Corkboard "Open in editor" unchanged — always opens scenes.
- Wikilink clicks still open the read-only note view (unchanged).

## Why these choices

- **Vanilla ES modules + one bundler step.** The editor is the only
  dependency-heavy surface.
- **No database.** The vault is the database.
- **No framework.** The surface is three-four screens.
- **JSON API, not WebSockets.** One request per view change.
- **`mtime` optimistic concurrency, not locking.** The studio writes a few
  lines per item, once per edit session. A mismatched mtime is the signal
  that an external editor edited the file under us; the honest response
  is to refuse and ask for a reload.
- **Inline prompts, no modals.** The rail is the only chrome; a modal would
  break the rail-editing model. Enter/Add creates, Escape/blank cancels.
- **Kind-aware by path.** Editing a scene opens the scene editor, a plot
  note opens the plot body editor, a character opens the character body —
  never a read-only render.

## Dictionary autocorrect (v0.3)

Dictionary saves run one at a time on `state.dictSaveChain` (S7). Each queued
save reads `state.dictionary` and `state.dictMtimeMs` when it runs, so two
quick mutations never send the same mtime. `resetProjectState` resets the chain.

Save failure (S1): the note save handler treats every `!result.ok` as a
failure. It keeps the dirty flag and the baseline, and never calls
`ticket.settle`.

The autocorrect engine is client-side; the entries are per-project server
state (`Studio/dictionary.json`, see below). It is deliberately narrow:

- `web/dictionary.js` — pure engine, no DOM. `fold` (case-fold + strip
  diacritics + whitespace collapse), `normalizeEntry` (valid entries only),
  `createDictionary` (dedupe + skip ambiguous/empty triggers), `matchAt`
  (longest folded-suffix match anchored at the caret, raw boundary rule,
  D8 canonical no-op), `seedEntries` (title → part entries: persons split at
  ` mac ` / ` Ó ` / single space keeping the diacritic; places full-title).
  See `docs/discovery/DISCOVERY_dictionary.md` for the invariants.
- `web/editor.js` — thin shell over CodeMirror. A `Prec.highest` keydown
  handler fires on any non-letter/number boundary character plus Enter (and
  only while the session-scoped toggle is on), reads the dictionary via an
  injected getter, matches the word run before the caret, and dispatches one
  transaction replacing the matched range with `spelling + boundary` (or
  `spelling + '\n'` for Enter). One transaction = one undo step.
- `web/field-autocorrect.js` — the same correction for plain fields: the synopsis,
  the two timeline note fields (through `ctx.onNoteField`), and the snapshot note.
  It uses `execCommand('insertText')` to keep native undo. Enter, Cmd/Ctrl+S, and
  blur also correct the last word, but only after the user typed.
- `server/dictionary.js` — deep module owning `Studio/dictionary.json`
  (`{ version: 1, entries }`). `parseDictionary` repairs on read (drops
  invalid entries, first per folded trigger wins); `validateEntries` refuses
  bad writes (`bad-entries`); `putDictionary` writes whole-file atomically
  under an exact mtime guard (stale → 409, missing mtime → 400). Validation
  reuses the pure `fold`/`normalizeEntry` from `web/dictionary.js`. IO goes
  through the `stat/read/writeDictionary*` trio in `vault.js`.
- `web/app.js` — owns `state.dictionary` (per-project; loaded via
  `GET /api/dictionary` on open, saved via `PUT /api/dictionary` with the
  last-seen `dictMtimeMs`; a failed save reloads from disk) and the rail
  section (`#binder-dictionary`, inline add prompt, exact-consequence remove
  confirm, vault-scan import button). The legacy global `localStorage` key
  migrates once, into the first project opened with no sidecar file, then is
  removed. The right-click menu's Add/Remove reuse the same load/save path.
- Session-scoped toggle: `state.autocorrectEnabled` (default true, never
  persisted). The editor is never re-inited on toggle.

Paste also triggers the autocorrect: the editor evaluates the pasted fragment
on its own. See `archive/tickets/TICKET-dictionary-paste.md`.

## Right-click text menu (v0.4)

A right-click menu in the CodeMirror editor applies Markdown formatting to
the selection and manages the dictionary. It is deliberately additive — the
left-rail Dictionary section, the autocorrect toggle, and the save/guard flow
are all untouched.

- `web/format.js` — pure module, no DOM. `toggleWrap` (wrap/unwrap the exact
  marker pair; returns the new text plus inner start/end offsets for the
  editor to re-select), `isWrapped` (the raw-edge unwrap rule, shared with
  the menu's ✓ marker), `tokenAt` (the token used for the dictionary target
  word — boundary caret → token to the left). See `docs/discovery/DISCOVERY_format.md`.
- `web/editor.js` — thin shell. `getSelectionInfo()` returns the selection
  state plus the target word (selected text trimmed/whitespace-collapsed,
  else `tokenAt` on the caret's line). `wrapSelection(open, close)` wraps
  the selection in one dispatch (one undo step), re-selects the inner text,
  and dispatches NO key event (so the autocorrect handler never fires).
- `web/editor.js` clipboard controls: `cutSelection()`, `copySelection()`, and
  `pasteFromClipboard()`. Each edit is one dispatch. A single-line paste gets
  the same autocorrect correction as a native paste.
- `web/app.js` — owns the popover (`role="menu"`, built per open), the
  Cut / Copy / Paste items, the
  four formatting items (Bold `**`, Italic `*`, Underline `<u>`,
  Strikethrough `~~`), Add/Remove to dictionary, the add-spelling prompt,
  and the contextmenu/scroll/outside-click/Escape listeners. The popover is
  shell chrome, not editor content. The menu opens only on right-click on the
  editor surface (SPEC D1) — elsewhere the browser menu is untouched; the
  whole menu is destroyed on close.
- Underline is `<u>…</u>` (HTML) and strikethrough is `~~…~~` (Markdown);
  no `++` underline syntax. The only renderer change is `<u>` unescape
  (one `<u>` before the wiki-link placeholder pass) plus the strikethrough
  pass with placeholder protection.
- Dictionary add/remove reuse the same per-project `Studio/dictionary.json`
  and the same `loadDictionary`/`saveDictionary`/`renderDictionary`/
  `renderDictAddSlot` path as the rail — the menu is a second entry point,
  not a second store. Add mirrors the rail prompt (typed label, spelling
  input, inline validation, Enter=Add, Escape=Cancel); duplicate adds show
  "Already in dictionary." and close; remove reuses the exact-consequence
  `window.confirm`.
- Raw-edge toggle (D3): the menu reads the selection raw — a selection
  wrapped in a *different* marker is not parsed; toggling another marker
  removes the outer pair exactly as it appears and inserts the new one.
  One transaction per toggle; no key event, so the autocorrect handler is
  never tripped by the menu.

Paste autocorrect is a separate path (see `archive/tickets/TICKET-dictionary-paste.md`).
The left-rail
Dictionary section is intentionally unchanged — the rail re-home (menu +
right-hand rail) is a separate later ticket.

## Tags (v0.5)

`web/markdown.js` renders Obsidian-style `#tag` chips in the read-only views
(note view + compile view — both come through `renderMarkdown`). One renderer
feature, no new files, no view/server/editor changes.

- `isTagChar(ch)` — Unicode letters/marks/numbers, `_`, `-`, `/`, and
  non-ASCII symbols (emoji covered by `/\p{S}/u`); ASCII punctuation and
  spaces excluded.
- `tagPass(s)` — a manual left-to-right scanner (not a regex) inside
  `inline()`, running last — after every construct that emits `>` markup
  (wiki-link restore, `<u>` unescape, strikethrough, bold, italic) and
  before the function returns. Emits `<span class="tag" data-tag="<escaped
  name>">#<escaped name></span>` — the text keeps the `#` prefix; `data-tag`
  holds the name without it (the future index key). Tracks `lastWasTag` so
  `#Bob#Alice` parses as two chips. Fenced code blocks never reach
  `inline()` (unchanged). Tags compose with emphasis (`~~#tag~~` →
  `<del><span class="tag">#tag</span></del>`); the `>` of any emitted
  wrapper (`<u>`, `<del>`, `<strong>`, `<em>`) counts as a whitespace-
  equivalent boundary — the one deliberate extension beyond OFM §7.6
  (kept so underline composition is honest without a parser).
  Anchor markup is masked inside the scanner, so `data-link="x #tag"` can
  never false-trigger.
- Placement note: the spec's original D4 (tag pass between the mask step
  and strikethrough) was rejected at build time — it makes the composition
  boxes unsatisfiable (`#` preceded by `~`/`*` is not a boundary). The tag
  pass runs last, after the emphasis passes, with internal anchor masking
  instead. The composition behavior is what the gate checks.
- CSS: one rule, `.manuscript .tag` — small accent-colored pill on a
  surface background with a hairline border, both light and dark schemes via
  the existing vars. The element is a `<span>` (no href, no pointer, no
  underline, no click handler) — NOT under `.manuscript a` styles.
- No tag interaction, no index/collection, no storage. `data-tag` is inert
  metadata for the deferred ticket.

## Right-hand panel (v0.6)

A persistent **third column** in `.layout` (right of the stage) holding
scene-level context. It is the home for the first section — **characters in
scene** — and for later sections (the deferred tag index/collection).

Sections stack top to bottom: **Book** (book total; same shared `renderGoalSection()` as the daily goal), **This scene**
(read-only statistic — the open item's word count, live while typing, else the active scene's
persisted count; no goal, no bar), **Today** (`archive/tickets/TICKET-daily-goal.md`), **Snapshots**, then **Synopsis**.
**Characters in scene** is on the Characters tab. The Synopsis field (`renderSynopsisPanel()`) is the only place to edit a
synopsis: Save reads it, and an edit marks the editor dirty. It is keyed on `openNote.path`, never on `scenePath`. Outside the
editor it is read-only. Status, autocorrect, Reload, and Save are in the pinned editor header. The scene-count
section has no interactive affordance and never claims a goal.
Design decisions (owner-approved 2026-12-13):

- **Panel shell**: third grid column, `280–300px`, `border-left`,
  `overflow-y: auto`, same surface/line vars. Renders in **all four views**
  (corkboard, editor, note, compile). Below 900px it stacks under the stage
  like the binder. A persistent shell with an honest empty state beats hiding
  the panel when no scene is open (rejected alternative).
- **Active scene drives the panel.** The panel shows the characters of the
  active scene — editor current path → binder active scene → note view's
  scene → corkboard active scene. Compile view and corkboard-with-no-active
  scene show an empty state: "Open a scene to see who is in it." The panel
  never invents a scene.
- **Row behavior**: character rows open the **read-only note view** for that
  character (the quick-read path, same as wikilink clicks) — never the
  editor. The panel is context, not the edit path. Each row is the
  character's **title only** (the name as it appears in the note), plus a
  "missing" marker when the listed character has no matching note. No
  synopsis/role line in v1 — duplicating it would rot.
- **Server contract — scene model gains `characters:`** (`GET /api/project`):
  each scene carries `characters: [{ path, title, missing?: true }]`,
  resolved by basename (case-insensitive, first match, `Snapshots/` and
  hidden files skipped) exactly like the existing `links` index.
  Unresolvable names carry `missing: true` with the name as `title`. No other
  API shape changes; no new endpoints.
- **`characters:` parse is a new pure reader** in `project.js` (same surgical
  line pattern as `scenes`), never through the scalar frontmatter parser
  (which refuses block lists by design). Absent/scalar/unsupported shapes →
  `characters: []` with the raw content untouched. `buildProject` resolves
  the list before scenes; a scene with a missing file gets `characters: []`.
- **No editing affordance in v1** — the owner maintains the list in a text
  editor; inline add/remove is a later, spec'd ticket (`archive/tickets/TICKET-panel-characters.md`). No name-scan heuristic (a future
  "hint" affordance at most, never the list's content).
- **Frontend**: `renderPanel()` renders the shell + per-section content,
  called from the same places `renderCorkboard()` is called (refreshProject,
  view switch, item open). Empty states are honest; rows are focusable.

### v0.11 — Word-growth topbar pill + popover (2026-12-18)

The topbar right cell now carries a **growth pill** (current total / compact target, title-attribute full
figures) that opens a **popover** — "Progress" — anchored under the pill (outside-click and Escape close
with focus return to the pill). The pill/popover are project-scoped: hidden in picker mode, pop on every
`refreshProject()` (and on snapshot create), never cached client-side — every popover open re-fetches
`GET /api/snapshots`.

The **word-growth chart** is derived client-side from `GET /api/project` ({ totalWords, wordTarget }) and
`GET /api/snapshots` ({ createdAt, words }) — Option A, zero server changes. `web/growth.js` owns the pure
derivation (`deriveGrowth(project, snapshots)` → { total, target, hasTarget, fillPct (clamped 0..1, null
without target), points (createdAt ascending, unreadable/invalid ones skipped and counted), skipped,
hasSnapshots }). No calendar bucketing — points plot by createdAt, never a per-day series. The popover
renders: headline ("N of M words" — or the bare total without a target), fill bar (only when a target is
set), an SVG strip chart (points left→right + the current point appended as the highlighted right-most
dot; dashed target line when set; flat line honesty over fake curves), first/now axis labels, an
"unreadable" count when snapshots are skipped, and a footnote that Studio-external writes are invisible.
Empty state: "No snapshot yet" — never an invented line. Target unset → no fill bar, no target line.

### v0.12 — Reading path in the compile view (2026-12-18)

The compile view gains a session-scoped mode (`state.compileMode`, default `'compilation'`):
`Compilation | Reading` segmented toggle in the export bar. Reading renders the compiled manuscript
as display-only prose with a visible-on-screen scene break (`break-before: page` + border top), a
per-scene header (title + word count), and a per-scene beat strip of timeline notes — never editor
chrome, no export buttons, no report. No topbar/Alt+5/overlay changes; the toggle returns the
Compilation view unchanged.

- `web/reading.js` (new, pure — no DOM, no fetch): `splitManuscriptByScenes(markdown, scenes)` —
  aligns chapter bodies to manifest scenes; consumes a `## heading` line only when it matches a
  not-yet-consumed scene title (case-insensitive), so mid-body headings that match no remaining
  scene stay in the body. `assignBeats(items, scenes)` — matches timeline scene items to scenes by
  title; every note goes to the nearest-anchor scene by `|anchor.x - note.x|` (indistances
  `Infinity` on either side → note is unlocated); only non-empty title/text notes and finite-x
  items are valid. When zero scene items exist, all notes are returned as `unlocated`; otherwise the
  nearest-anchor assignment absorbs everything (an unlocated scene with no notes simply renders with
  no strip). Bodies and beats never invent content — missing scene files and absent bodies render
  as an honest note. New per-scene header/title lines are escaped via `escapeHtml` + `textContent`;
  the body goes through `renderMarkdown` (lazy links are inert — clicks on wikilinks inside the
  reading view are swallowed, the link never navigates).
- `web/app.js` — `renderCompile()` branches on `state.compileMode`: reading renders
  `renderReadingCard()` (one `Promise.all` of project + manuscript + timeline, fresh per render,
  never cached); no other chrome. `buildReadingScene()` / `buildUnlocatedNotes()` assemble the DOM.
  `state.compileMode` is session-scoped (like `panelTab`) and lives outside the per-project reset
  slice. The wikilink click handler swallows clicks inside `#view-compile` whenever reading mode is
  active (single early-return before the navigation path). The toggle is two buttons in `.segmented`,
  `aria-pressed`, defaultCompilation — the view renders identically the first time (compilation is
  the default, so nothing about the existing view changes unless the owner opts in).
- `web/style.css` — `.segmented` / `.segmented-btn` (two-off segment control, `.is-active` filled with
  accent, focus-visible outline), `.reading-card` + `.reading-scene` (max-width 760px like `.manuscript`,
  `.reading-scene-break` adds `break-before: page` + a hairline top border on the screen and is the
  scene break), `.reading-scene-header` (title + right-aligned tabular word count), `.reading-beats`
  (surface-2 strip with an accent left border, one note per line, sorted by `x` — NOT a layout
  column; no x-positioning), `.reading-missing` (honest italic note), `.reading-unlocated`.
- Empty project → "No scenes yet — nothing to read." shown once, never fabricated scenes.

### v0.10 — Panel tabs + character continuity index (2026-12-18)

The right panel now carries **two tabs** (`#panel-tab-metrics` / `#panel-tab-characters`,
proper `tablist`/`tab`/`tabpanel` semantics + arrow-key nav). Metrics tab: Book,
This scene, Today, Snapshots, Synopsis (the "book metrics" of the panel — owner Q1a exact
assignment is a build-time confirm). Characters tab: Characters in scene **above** the
global continuity index. The panel default tab is Metrics; the tab switch never touches
the project state or re-renders anything (tabs are pure visibility toggling on two
panels both of which render live — no client cache). Both tabs render on every
`refreshProject()`.

The **continuity index** is derived client-side from the existing `GET /api/project`
payload — Option A, zero server changes. `web/continuity.js` owns the pure derivation
(`deriveContinuityIndex(project)` → rows `{ path, title, sceneCount, totalScenes,
scenesUsed: [{ path, title, missing }] }`, sorted as the server returns them — by
character title; zero-scene characters are always present with an honest note). Scene
chips open the scene via `openItem()` (editor view, same as the binder rows); missing
scenes chip with `missing on disk` in the title tooltip. Character-name buttons open
the read-only note view. No text scanning — only frontmatter `characters:` lists.

## Left-panel delete menu (v0.7)

The binder rows carry no delete control of their own. Right-clicking a row
(scene / plot / character / dictionary) opens a one-item menu —
"Remove <kind> — <title>" — that runs the identical destructive flow as the
old per-row × (native confirm with the exact consequence → `deleteItem` →
`refreshProject()` → status line). This is the left panel only: the
right-hand panel's per-row × (`panel-remove`) is a different surface and is
unchanged.

- **Sibling popover, not a shared path.** Own open/close lifecycle
  (`openItemMenu` / `closeItemMenu`), own Escape handler (capture, so it beats
  the editor's Escape routing), but reuses the v0.4 `.menu` / `.menu-item`
  idiom. One popover at a time: opening another closes the other; closing
  happens on outside pointer-down, Escape, scroll, resize — no focus trap.
- **Pointer-only.** The menu has no keyboard open path ( owner decision,
  2026-12-13): rows themselves stay keyboard-focusable and Enter-activatable.
- **No new state, no changes to the delete API.** `state.removing === path`
  disables the Remove item while one is in flight; cancel leaves state
  untouched; a refused delete shows the same status-bar error and keeps the
  row. Known boundary: the dictionary menu is `disabled === undefined`
  (no in-flight guard — same as the × it replaces).

## Corkboard — full-width cards + drag-to-reorder (v0.8)

The corkboard renders one scene per line, full width of the middle panel
(`.corkboard-grid` is `1fr`). Each card carries an explicit drag grip (28px, in the
gutter under the scene number). The card body is never the drag target; a click
on the card opens the scene. The title is a button, which is the keyboard path; there
is no separate Open button. Native HTML5 DnD only (no library).

- **Drop semantics (owner-decided 2026-12-13).** A dragged scene takes the
  position of the dropped-on card: before when the pointer is in the target's
  top half, after in the bottom half (insert-before/after bar indicator via
  `drop-before` / `drop-after`). Corkboard-only — the rail already renders
  manifest order, so it reflects any committed change for free; no rail
  dragging (owner decision; a follow-up ticket if wanted).
- **One commit path.** The drop recomputes the order, refuses the no-op,
  disables the grips while in flight (`state.reordering`), and commits via
  `PUT /api/scenes/order` → `editScenesListOrder` + `reorderScenes` — the same
  surgical byte-surgery class as the append/remove path, never a
  re-serialization. mtime is preflighted before any write; a 409 shows a
  status-bar notice + a "Reload from disk" button above the corkboard and
  keeps the pre-write order (no silent overwrite, no partial render). On
  success `refreshProject()` re-renders corkboard + rail from manifest order
  (no client-side order cache). Missing scenes stay in the order and are
  draggable like any other card.
- **No keyboard reorder, no undo.** Consistent with v0.2's explicit no-undo
  boundary.

## Book word total pill (v0.9)

The topbar gains a target zone between the project title and the views nav:
the total word count (plain `total words`, or `total / target words` when a
target is set), an inline number input on click, and — when a target is set
— a slim progress bar under the pill. One affordance: the pill only, clickable
in both states (owner-decided 2026-12-13, Q3 as amended); it gets a dashed
border while no target is set. Missing scenes count 0 in the total and stay
visible as missing on the corkboard — the pill never silently renders an empty
book.

- **The pill is read-only display + one inline editor.** No popover library,
  no modal; Enter commits, Escape cancels (draft kept on inline validation
  errors), blank/0 clears the target. In-flight writes disable the pill and
  keep the draft in `state.targetDraft` so a re-render can't sweat it. The
  single affordance is the pill — no separate "Set target" button (that button
  was removed 2026-12-13; the owner's single-affordance decision supersedes
  the earlier Q3 option B).
- **Progress bar** — thin accent fill on a surface-2 track, only rendered
  when a target is set (nothing to measure against otherwise). Fill =
  min(total, target) / target, capped at 100%; honest numbers live in the
  pill and in `aria-valuetext`, so an over-target book reads honestly (a full
  bar plus `12,300 / 10,000 words`). Hidden when the target is cleared.
- **One commit path, one surgical write.** `PUT /api/project/word-target` →
  `editWordTarget` (pure byte-surgery: insert missing key at the block end
  with the sibling indent and the file's line ending, replace in place, or
  remove the line on clear; >1 key refuses) + `setWordTarget` (mtime
  preflight → atomic temp+fsync+rename → no-op `changed: false`).
  `readManifest` parses `wordTarget` (first match, absent/invalid → null);
  `buildProject` returns `totalWords` (sum of scene counts, missing = 0) and
  `wordTarget`. On success `refreshProject()` re-renders the pill from the
  fresh model — no client-side cache. On 409 the status bar shows a notice
  with a "Reload from disk" button that clears the notice and re-reads the
  model; the pill keeps its pre-write values meanwhile (no partial update).
- **Everything about the edit is inline and the input never lies.** Invalid
  (fractional, out-of-range, non-numeric) values are rejected with an inline
  error before any write; bad requests never reach the server.
- **Deliberately out of scope:** per-scene targets, daily/session counts, a
  progress chart, and any auto-save of the target.

## Product decisions (spec-derived)

Decisions from the archived specs (see `archive/specs/`), in condensed form.
Behavior details live in the per-version sections above; this list is the
decision log the per-version sections explain — the when-and-why behind
the shape.

### v0.1 — Story Studio (`archive/specs/SPEC_story-studio.md`)

- Mac-only, local-only. Server binds 127.0.0.1; no cloud service, no runtime
  network call.
- The vault is the source of truth; the studio keeps no database and never
  copies or moves the vault.
- Writes are non-destructive: surgical region edits only, atomic temp +
  rename, no re-serialization.
- Scene order comes from `longform.scenes` in the manifest, never from
  filenames or the plot note's `related:` list.
- Scope is the open project's folder only; nothing outside it is read or written;
  paths that escape the project folder are rejected (400).
- No AI coach, no plugin system, no multiplayer, no multi-project. No
  DOCX/EPUB/PDF export, no snapshots/undo, no image embedding, no keyboard
  reorder (all deferred). Drag-and-drop reordering landed in v0.8 — the
  v0.1 constraint is superseded.
- Wiki links resolve by basename, case-insensitive; ambiguous → first match.
- Minimal dependencies; one bundler step serves the editor only.

### v0.2 — Rail editing (`archive/specs/SPEC_rail-editing.md`)

- **Rail click is the edit path** (all sections, kind-aware); **wikilink
  clicks stay the read-only quick-read path**; corkboard "Open in editor"
  stays scene-only.
- Add/remove per section with inline prompts (no modals). Scenes and
  characters prompt for a title; the plot note has a fixed name (one note,
  `Plot/<Title>.md`).
- **Scene create: manifest append first, then file** (file-creation failure
  leaves the binder honestly "missing"). **Scene remove: file first, then
  manifest entry** (owner-confirmed) — manifest-removal failure surfaces as
  a partial success with an honest warning. Scene deletion refuses a
  stale-manifest mtime BEFORE any deletion.
- Duplicate titles rejected per section before anything is touched.
  Titles: 1–80 chars, no `/\:*?"<>|` or control chars, no trailing dot,
  whitespace collapsed.
- No reordering — new scenes appended to the end of `longform.scenes`.
  (Superseded in v0.8: the corkboard can reorder scene order via the
  surgical manifest write; the append path is unchanged.)

### v0.3 — Dictionary autocorrect (`archive/specs/SPEC_dictionary.md`)

- **Storage is per-project studio data** — `Studio/dictionary.json` per
  project (supersedes the original global localStorage key; legacy global
  entries migrate once into the first project opened with no sidecar file).
- **Hand-maintained, never derived at read time** — vault is used only for an
  explicit one-click import; removal must work unconditionally.
- **Exact folded match, longest wins** — fold (case-fold + strip diacritics +
  quote/dash normalize + whitespace collapse), exact suffix match at the
  boundary; typos/plurals/case-preservation out of scope.
- **Never case-preserves the typed text** — the replacement is always the
  canonical spelling; matches equal to the spelling are a no-op.
- **Firing on any boundary character + Enter** in the editor body only
  (never synopsis/status/note/compile). Possessives and emphasis are
  automatic (no special rules). Paste did not trigger it in v0.3; a later ticket added that.
- **Entry removal confirms the exact consequence**; the toggle is
  session-scoped (default on, never persisted).

### v0.4 — Right-click text menu (`archive/specs/SPEC_right-click-menu.md`)

- **Menu lives on the editor surface only** — right-click elsewhere keeps the
  browser menu. The popover is app.js shell chrome, not editor content; the
  editor exposes only `getSelectionInfo()` and `wrapSelection()`.
- **Raw-edge toggle**, never nested unwrapping: a selection wrapped in a
  *different* marker is not parsed; toggling removes the outer pair exactly
  as it appears and inserts the new one. One transaction per toggle, no key
  event (autocorrect never fires).
- **Underline is `<u>…</u>`, strikethrough is `~~…~~`**, bold `**…**`,
  italic `*…*`. `<u>` is the one and only HTML unescape in the renderer (and
  only as source-typed). No `++` underline.
- **Target word**: selected text (whitespace collapsed) or the token under
  the caret (boundary caret → the token to its left; none → the right).
- **Add captures the target word as the `typed` part** (spelling supplied by
  the owner); duplicates report "Already in dictionary". **Remove** matches
  on the folded trigger + exact-consequence confirm. Menu items with no
  applicable target are **disabled, not hidden**. Popover is transient
  (outside click / Escape / scroll / resize / action); **no keyboard
  shortcuts** in v0.4.

### v0.5 — Tags (`archive/specs/SPEC_tags.md`)

- **Render-only** — chips in the note view and compile view (both via
  `renderMarkdown`); no interaction, no index, no handlers, no storage.
- **OFM §7.6 rules exactly**, manual left-to-right scanner (not regex):
  tag = `#` + ≥1 tag char (letters/marks/numbers, `_`, `-`, `/`, non-ASCII
  symbols) with ≥1 non-digit; runs to the first non-tag char; opens only at
  inline start, after whitespace, or after a just-emitted tag; all-digit is
  not a tag; case preserved exactly; `/` is a hierarchy separator (one chip).
- **Placement (amended at build): the tag pass runs LAST** — after every
  construct that emits `>` markup — with internal anchor masking instead of
  the original between-mask-and-strikethrough placement (rejected: makes
  the composition boxes unsatisfiable).
- **One deliberate extension beyond OFM**: the `>` of an emitted inline-HTML
  wrapper counts as a whitespace-equivalent boundary, so `<u>#tag</u>`
  renders. Nothing else is invented.
- **Chips are inert spans** — `<span class="tag" data-tag="<name>">#<name></span>`
  — no href, no pointer, no click handler; `data-tag` (no `#`) is the future
  index key, not a live behavior. No frontmatter tags; fenced code blocks
  never reach the renderer.

### v0.6 — Right-hand panel (`archive/specs/SPEC_right-panel.md`)

- Panel is driven by the **active scene**, never invented; concrete
  decisions in the section above. `characters:` is a studio-read-only list —
  the owner maintains it in a text editor; studio-side editing is a later ticket.
  The parked tag-interaction/index ticket (`TICKET-tag-interaction.md`)
  inherits this panel as its home.

### v0.7 — Left-panel delete menu (`archive/tickets/TICKET-left-panel-delete-menu.md`)

- The × affordance is gone; delete is a right-click menu on the row, running
  the byte-identical confirm + delete flow. Pointer-only (no keyboard path);
  dictionary entries included. The right-hand panel's × is out of scope and
  unchanged. See the per-version section above.

### 2026-12-20 — Studio is the only editor

- The studio is the only editor of the book. Refused cases (a garbled
  `characters:` block, a multi-line `synopsis:` or `status:` value, duplicate
  manifest keys) point at a text editor as a repair tool, not a second editor.
- The Longform plugin is not required. The `longform:` block is the studio's
  manifest format, parsed by the studio itself.
- Obsidian is the sync carrier only (Remotely Save). Studio data lives in the
  visible `Studio/` folder inside the project.

## Known boundaries

- **Structured data is not normalized.** `synopsis` and `status` are single
  line frontmatter values; a save writes a field only when its value changed
  (client sends only differing fields; the server also skips equal-value
  edits). Lines with line breaks are refused (400 `invalid-value`, zero
  writes). Multi-line and block values are refused, never re-serialized —
  body-only saves pass them through untouched. The client shows such fields
  read-only with "Multi-line value — edit the file in a text editor".
- **One item at a time.** The editor never opens two items concurrently.
- **Order changes are surgical and manifest-only.** The rail and corkboard
  render the manifest order; the studio rewrites the manifest only through
  surgical add/remove/order edits (never a full re-serialization), always
  mtime-guarded.
- **Static bind.** 127.0.0.1 only. No remote access, no auth.
- **Removals are confirmed, not reversible.** Removals are confirmed with
  the exact consequence before they happen, and cannot be undone after.
  Snapshots restore scene text only — they do not restore removals.

## Deep module: `snapshots.js`

Restore scope (S3): every payload path must stay inside the project. Only the
scenes being restored must be current manifest scenes, so a departed scene
blocks a whole-book restore but not a per-scene restore of another scene.
`scenes` must be an array or absent.

`snapshots.js` is the deep module for the snapshot feature:

- `createSnapshot` — captures scene bodies (read once) into
  `Studio/snapshots/<stamp>.md` inside the vault; exclusive create (409 on collision);
  refuses on missing scenes or an empty payload; note capped at 200 chars; the
  file is human-readable (title/created/scenes/words/note header) with a
  machine-readable base64 payload fenced at the bottom.
- `listSnapshots` — reads `Studio/snapshots/*.md`, returns `{ path, createdAt, scenes,
  words, note }` metadata only, sorted by creation time; unreadable files listed
  with an `unreadable: true` flag (never silently dropped).
- `getSnapshot` — parses header + payload back out of a snapshot file; refuses on
  garbled/missing payloads.
- `compareSnapshot` / `comparePayloads` — pure word-count delta vs a baseline (current files or a previous snapshot); the delta sign depends on the mode (`current` mode: now minus snapshot; `previous` mode: snapshot minus previous).
- `restoreSnapshot` — per-scene or whole-book (scope `'all'`); preflights all
  targets against the client-sent `sceneMtimes` and refuses everything (409, zero
  writes) on any stale or missing scene; restores bodies byte-identically via
  `joinNote` (frontmatter preserved, newline ending preserved); skips bodies
  identical to disk.
- All four routes serve the browser through `index.js`
  (`POST /api/snapshots`, `GET /api/snapshots`, `GET /api/snapshots/browse`,
  `POST /api/snapshots/restore`). Snapshot files are never listed in the binder,
  corkboard, panel, or link index.

## UI refinement (2026-12-29)

- **Theme tokens:** each token block in `web/style.css` uses the selector
  `:is(html, .theme-swatch)[data-theme-style][data-theme-mode]`. The settings menu
  previews carry both attributes, so they show the real tokens of each theme. A new
  theme needs no separate preview colors. Query theme buttons with
  `button[data-theme-style]`, because the previews carry the same attribute.
- **Derived tokens:** `--hair`, `--tint`, and `--accent-ink` are computed once on `html`.
  Corkboard cards set their own values, because the paper is pale in both modes.
- **Corners:** a fixed corner size is always `min(Npx, var(--radius))`.
- **`test/style.test.js`** checks that all themes define the same tokens, that every
  `var()` resolves, that shadows are translucent, and that text pairs reach 4.5:1.
- **Scene status:** `web/status.js` is the one place that interprets a raw `status:`
  value. The editor menu keeps an unlisted value verbatim, so a body-only save
  never rewrites it.
- **Save button:** the session calls `onDirtyChange` when the dirty flag moves.
  `syncSaveButton` paints the button from the session. Do not set the button state
  anywhere else.
- **Binder add buttons** are static in `web/index.html` (`.rail-add[data-add]`). The
  `#add-*` slots under each heading hold only the prompt and the error.
