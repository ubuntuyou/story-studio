# Architecture

Story Studio is a local, localhost-only web app for the Winter's Fire novel.
One Node server, one vanilla ES-module frontend, one deep filesystem module.
The vault stays the source of truth; the studio writes into it surgically and
never keeps a database.

## Seam: only `vault.js` imports `fs`

`server/vault.js` is the deep module that hides every file-system decision:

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
- surgical scenes-list append/remove (`editScenesListAppend` /
  `editScenesListRemove`): pure byte-surgery on the manifest frontmatter,
  every other byte preserved, case-insensitive removal, throws when the
  block or entry is missing
- `sanitizeTitle` — required, 1–80 chars, no `/\:*?"<>|` or control chars,
  no trailing dot, whitespace collapsed
- item creation (`createItem`): plot note (fixed `Plot/Winter's Fire.md`
  name — recreate-only, refuse if present), character (root `Characters/`
  file, refuse on duplicates), scene (manifest append first, then file —
  file-creation failure leaves the binder honestly "missing" rather than
  orphaning a file)
- item deletion (`deleteItem`): plot/character = file only; scene =
  manifest-mtime preflight refusal BEFORE any deletion, then file first
  then manifest-entry removal (owner-confirmed order); manifest-removal
  failure surfaces as a partial success with an honest warning

## Server: `index.js`

`index.js` is deliberately thin. It serves static files from `web/` and the
JSON API:

- `GET /api/project` — binder metadata, scene list, `manifestMtimeMs`
- `GET /api/note?path=<rel>` — frontmatter, body, mtime, word count
- `PUT /api/note` — atomic save; 409 on stale mtime
- `GET /api/manuscript` — compiled manuscript string
- `POST /api/item` — `{ kind, title? }` → 200 / 409 conflict / 400
  invalid-title or bad-kind / 500
- `DELETE /api/item?path=<rel>` with `{ expectedMtimeMs? }` — 200 (including
  partial-success warnings) / 400 expected-mtime-required, unknown-item,
  bad-kind / 404 not-found / 409 stale-mtime

It is the only module that parses HTTP. It never touches the filesystem
directly; it calls `project.js` and `vault.js`. It enforces the path guard by
calling `resolveSafePath` on every client-supplied path — anything escaping
the project folder is rejected with 400.

## Frontend

`web/app.js` holds the UI state (current view, open item path, note path,
editor, dirty flag, inline add-prompt state, removing state, add-error
state) and wires API → DOM. Nothing outside `api.js` talks to the filesystem.

- `web/index.html` — shell: binder (scenes, plot, characters, each with a
  per-section `+ Add` slot), corkboard, editor, note view, compile view.
- `web/app.js` — renders the rail for any section (scene / plot / character),
  opens the editor for any section (kind-aware: scenes get Synopsis + Status
  fields; plot/characters get body only), inline add prompts (no modals),
  per-section remove buttons with exact-consequence confirmation, and
  view switching (Alt+1/2/3, Escape — ignored in editable content).
- `web/api.js` — fetch client: GET project, GET/PUT note, GET manuscript,
  POST/DELETE item, all returning `{ ok, status, data }`.
- `web/editor.js` — CodeMirror 6 setup, manuscript typography, live word
  count. Bundled by esbuild → `web/bundle.js` (gitignored; rebuild on change).
- `web/markdown.js` — small dependency-free Markdown renderer (headings,
  paragraphs, bold/italic, inline code, wiki links → clickable).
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
  that Obsidian or the owner edited the file under us; the honest response
  is to refuse and ask for a reload.
- **Inline prompts, no modals.** The rail is the only chrome; a modal would
  break the rail-editing model. Enter/Add creates, Escape/blank cancels.
- **Kind-aware by path.** Editing a scene opens the scene editor, a plot
  note opens the plot body editor, a character opens the character body —
  never a read-only render.

## Known boundaries

- **Structured data is not normalized.** `synopsis` and `status` are single
  line frontmatter values; multi-line values are refused, never re-serialized.
- **One item at a time.** The editor never opens two items concurrently.
- **No reordering.** Rail and corkboard render the manifest order; the
  studio never rewrites the manifest except for surgical add/remove.
- **Static bind.** 127.0.0.1 only. No remote access, no auth.
- **No undo/snapshots.** Removals are confirmed with the exact consequence
  before they happen, not reversible after.
