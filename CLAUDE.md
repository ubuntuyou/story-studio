# CLAUDE.md — Story Studio

Project-specific instructions and living memory for agents working in this repo.

## What this is

Desktop app for writing long fiction (see `archive/specs/SPEC_story-studio.md`).
Node server on localhost + vanilla ES-module frontend. Reads and writes the
Obsidian vault at `~/Obsidian/My Vault` — never copies it. The
studio is the only editor of the book; Obsidian stays only as the sync
carrier (Remotely Save).

## Ground rules

- **Nothing outside `vault.js` and `projects.js` imports `fs`.** `vault.js` covers
  note/manifest file operations; `projects.js` covers project lifecycle (resolve,
  scaffold, browse). Everything else calls their exported functions.
- **Surgical writes only.** A save edits only the target region. Never
  re-serialize frontmatter. Keep unknown fields and their order byte-for-byte.
- **The real vault is the owner's source of truth.** Never clobber bytes. Never
  write outside the open project's folder.
- **Tests never touch the real vault.** The vault module and API tests run
  against a temp copy under `/tmp/`. Never author test prose into the repo —
  The owner's novel stays out of git: no prose, title, scene titles, or character
  names in code, tests, docs, commits, or screenshots. Tests and QA use the
  synthetic project "Harbor's Edge" (`.gitignore` covers `node_modules/` and
  `web/bundle.js`; the vault is outside the repo).
- **Owner-review gates stay open.** The spec review, the non-destructive write
  proof (A5–A7), and the MVP UX review are the owner's to sign off. Do not
  check those boxes, and do not declare the studio done without them.
- **Only rebuild `web/bundle.js` when `web/editor.js` changes** — it is
  gitignored and buildable with `npm run build`.
- **The default :4599 server is retired (owner, 2026-12-21).** The owner uses
  the Tauri app (port 4600). Do not start or restart :4599 at session end.
  If the owner asks for it, start it only with `node scripts/restart-server.js`.

## Commands

```sh
npm install
npm run build   # esbuild bundle of web/editor.js → web/bundle.js
npm start       # node server/index.js — manual start; restart via the script below
node scripts/restart-server.js   # start/restart the :4599 browser server (retired; only on request)
npm test        # node --test "test/*.test.js"
npm run check   # npm test + node --check web/markdown.js
npm run app       # build bundle, then run the Tauri app via tauri dev (port 4600)
npm run app:build # build bundle, fetch the Node sidecar, package the macOS .app
npm run app:build:win   # Windows NSIS installer (build on a Windows host)
npm run app:build:linux # Linux AppImage + deb (build on a Linux host)
```

## Tauri app

`src-tauri/src/main.rs` spawns the Node sidecar (pinned v22.24.0,
`scripts/fetch-node-sidecar.sh`) on `server/index.js` with `PORT=4600`
and opens one window on it. Navigation rules live in the pure
`src-tauri/src/shell_rules.rs` (`cargo test` in `src-tauri/`, A-RW.1);
the shell reads no vault or project files. `npm run check` does not need
Rust or Tauri. Build scripts prepend `$HOME/.cargo/bin` to `PATH`.

## Browser QA

- Load and follow the `browser-qa` skill before any playwright work. Describe
  the tool with `mcp describe <tool_name>` before the first call of a session.
- On any schema error ('required property' / 'additional properties'), stop,
  `mcp describe` the exact tool, then retry with exactly its documented
  parameters. Never retry with the same payload.
- `take_screenshot` requires `scale`; `console_messages` requires `level`;
  `wait_for` takes `time`.
- Snapshot before every ref-based click; re-snapshot after any DOM change
  (navigation, click, animation). Never re-send a failed ref-based call.
- Keep `browser_evaluate` payloads under ~200 chars and valid — no multi-line
  bodies with nested quotes. Prefer a fresh snapshot over a fragile payload.
- Save large results (snapshots, screenshots, evaluate output) to files via
  the `filename` parameter instead of dumping them into context; read one at a
  time.
- The QA server is a throwaway fixture, started and stopped through the
  script — never by hand:
  `node scripts/qa-server.js start [--fixture NAME] [--rm]` (fresh
  synthetic project in /tmp, default port 4612) · `status` · `stop`. `--fixture NAME`
  is a small declaration in `scripts/fixtures/<name>.json`
  (`{ description?, files: [{ path, content }] }` — overwrite/create inside
  the fixture). `stop` removes the meta file and always stops only the PID
  recorded there; the fixture is kept unless `--rm` was passed to `start`.
  Never a broad `pkill`; never hand-manage the default `:4599` server —
  restart it via `scripts/restart-server.js`. Never QA against the real
  vault. The QA server sets `PROJECT_ROOT` to the fixture, so the server
  refuses any project outside it (a remembered real-vault path falls back to
  the picker).
- Verifying everything: `npm run check` (unit tests + `web/markdown.js`
  syntax check).
- Verify the app actually works (real state reads), not just pixels.

## Read scope

Do not re-read large files (`HANDOFF.md`, `ARCHITECTURE.md`, specs, tests)
after a compaction or when context is pressured — the harness injects the
handoff; read targeted sections instead. File reads go through the `read` tool
(or targeted `sed`/`grep`), not dozens of one-liner bash calls; a grep with no
match is a valid answer (`|| true`), not a failure.

## v0.2 rail editing

- Rail click opens kind-aware edit mode for scenes, plot note, and
  characters — not the read-only note view. Corkboard "Open in editor" stays
  scene-only; wikilink clicks stay read-only.
- Per-section add affordances (inline prompts, no modals): scenes and
  characters prompt for a title; the plot note recreates `Plot/<Title>.md`
  immediately. Every item removal requires a confirmation showing the exact
  consequence.
- Scene add order: manifest append **first**, then file. Scene remove order:
  file first, then manifest entry (owner-confirmed). Scene deletion is
  mtime-guarded and refuses BEFORE any deletion on a stale manifest mtime.
- Titles are sanitized (1–80 chars, no `/\:*?"<>|` or control chars, no
  trailing dot, whitespace collapsed). Duplicate titles are rejected per
  section before any file is touched.
- `GET /api/project` carries `manifestMtimeMs`; DELETE sends it back.
- Tests live in `test/items.test.js` (title rules, scenes-list surgery,
  create/delete incl. honest-missing + stale-mtime refusal, API round-trip).

## v0.3 dictionary autocorrect

- Engine is pure (`web/dictionary.js`): `fold`, `normalizeEntry`,
  `createDictionary`, `matchAt` (longest folded-suffix match at the caret,
  D8 canonical no-op), `seedEntries` (persons per-part, places full-title).
  See `docs/discovery/DISCOVERY_dictionary.md` for the invariants and gotchas.
- Editor firing lives in `web/editor.js` (thin shell over CodeMirror):
  `Prec.highest` keydown on any boundary character (non-letter/number) plus
  Enter; reads the dictionary via an injected getter; one transaction.
  Toggle is session-scoped (`state.autocorrectEnabled`, default true, never
  persisted) and never re-inits the editor.
- Persistence is per-project: `Studio/dictionary.json` via
  `server/dictionary.js` (mtime-guarded PUT). `web/app.js` loads on project
  open and saves on every mutation; the legacy global localStorage key
  migrates once into the first project opened with no sidecar file. Rail UI
  lives in `web/app.js` + `web/index.html` (`#binder-dictionary`, inline add
  prompt, remove × with exact-consequence confirm, vault-scan import).
- Paste also triggers autocorrect: the editor evaluates the pasted fragment on
  its own. See `archive/tickets/TICKET-dictionary-paste.md`.

## v0.4 right-click text menu

- Right-click in the editor → transient menu: four formatting toggles
  (Bold `**`, Italic `*`, Underline `<u>`, Strikethrough `~~`) plus
  Add/Remove to dictionary. No keyboard shortcuts, no arrow-key
  navigation, no rail re-home.
- `web/format.js` is the pure logic for the menu (`toggleWrap`, `isWrapped`,
  `tokenAt`) — no DOM. Raw-edge semantics: a selection wrapped in a *different*
  marker is not parsed; toggling another marker removes the outer pair as
  it appears and inserts the new one. See `docs/discovery/DISCOVERY_format.md`.
- `web/editor.js` adds `getSelectionInfo()` (selection state + target word)
  and `wrapSelection(open, close)` (one dispatch, one undo step, no key
  event — the autocorrect handler never fires).
- `web/app.js` owns the popover (shell chrome): `role="menu"`, built per
  open, destroyed on close; ✓ at open time via `isWrapped`; disabled-not-
  hidden items; add-spelling prompt with inline validation; duplicate →
  "Already in dictionary."; exact-consequence remove confirm. Dictionary
  entries reuse the same per-project `Studio/dictionary.json` as the rail —
  the menu is a second entry point, not a second store.
- `web/markdown.js` — the only renderer change: `<u>` unescape (one `<u>`
  before the wiki-link placeholder pass) + `~~` strikethrough with wiki-link
  placeholder protection.
- `<u>` is the sanctioned underline spelling (no `++`). Strikethrough is
  `~~`.
- Owner-review boxes in archive/gates/GATE_right-click-menu.md stay unchecked.

## v0.5 tags (render-only)

- Obsidian-style `#tag` chips render in the note view and compile view via
  one pass in `web/markdown.js` (`tagPass`) — no new files, no view/server/
  editor/vault changes. OFM §7.6 rules (manual scanner, not regex): tag =
  `#` + ≥1 tag char (Unicode letters/marks/numbers, `_`, `-`, `/`, non-ASCII
  symbols) with ≥1 non-digit; runs to the first non-tag char; opens only
  at inline start, after whitespace, after a just-emitted tag, or after `>`
  of an emitted wrapper (`<u>`/`<del>`/`<strong>`/`<em>` — the one deliberate
  extension beyond OFM, kept so underline/emphasis composition works).
  `abc#def` and `#1984` are literals; `#Bob#Alice` is two chips; `#notheading`
  stays a paragraph; `/` is a hierarchy separator (one chip); case preserved.
- `<span class="tag" data-tag="<name>">#<name></span>` — no href, no
  pointer, no click handler. `data-tag` (no `#`) is inert metadata for the
  deferred interaction/index ticket. NOT under `.manuscript a` styles.
- Placement deviation (documented): the spec's original D4 (tag pass before
  strikethrough) was rejected — composition requires the tag pass AFTER the
  emphasis passes. Internal anchor masking replaces it (the scanner still
  never sees `data-link="x #tag"`).
- CSS: one rule, `.manuscript .tag` — pill on `--surface-2` with hairline
  `--line` border, `--accent` text, radius, 0.82em, both light/dark schemes
  via the existing vars. No editor changes — the editor stays raw text.
- Tags are never frontmatter; frontmatter is stripped before the body
  reaches the renderer. Fenced code blocks never reach `inline()`.
- Tag interaction (click → navigation) and index/collection are deferred
  to `TICKET-tag-interaction.md` — do not build them.

## Cautions

- The manifest (`<Title> Manuscript.md`) uses the `longform:` block as
  its format, parsed by the studio itself; the Longform plugin is not required.
  `longform.scenes` is the authoritative scene order — never derive order from
  filenames or the plot note's `related:` list.
- Most scenes have no `synopsis:` in frontmatter; some have `status:`.
  The corkboard falls back to a prose
  excerpt when synopsis is absent.
- Scene bodies use `cssclasses: [indent]` typography and wiki-link day title
  markers (`[[<Title>]]`). These are structural, not prose — strip them
  from excerpts and word counts; keep them in the editor and on disk.
- Obsidian CLI and Remotely Save sync are owner-run (`obsidian command id=remotely-save:start-sync`)
  after a batch of writes — they need Obsidian running. Do not trigger them
  from the app.

## v0.11 word growth — topbar pill + popover (2026-12-18)

- Topbar right cell: **growth pill** (`6,967 / 80k` style — full figures in the title attribute) + **popover** ("Progress"). Hidden in picker mode; popover closes on outside-click/Escape; the popover re-fetches snapshots every open/refresh — no client cache.
- **Chart data is client-derived** from `GET /api/project` + `GET /api/snapshots` (Option A, zero server changes) — pure module `web/growth.js` (`deriveGrowth`). Snapshot points sort by createdAt ascending; unreadable/invalid points skipped and counted, never plotted; current total appended as the highlighted right-most point; dashed target line only when a target is set; fill bar only with a target; empty state is honest.
- Unit tests: test/growth.test.js (7). QA fixture: scripts/fixtures/word-growth.json (synthetic scenes + `wordTarget: 80000`). Screenshot evidence: docs/evidence/word-growth-{light,dark}.png.

## v0.10 right panel — Metrics | Characters tabs + continuity index (2026-12-18)

- Right panel split into two tabs: **Metrics** (Total Words, Scene count, Daily Goal, Snapshots)
  and **Characters** (characters-in-scene + global continuity index). Tabs are pure visibility —
  both panels render live from the same `renderPanel()`/`renderWordTarget()`/`renderDailyGoal()`/
  `renderSnapshotsPanel()` call sites; switching never touches project state. Default tab: Metrics.
- The **continuity index** is client-derived from `GET /api/project` (`web/continuity.js`, pure —
  zero server changes): one row per existing character note, `N / M scenes`, scene chips that open
  the scene via `openItem()` (same as binder rows), missing-scene chips carry a title hint only,
  zero-scene characters render honestly with "Not listed in any scene" and never drop.
- Matching is by character note path; missing entries never claim a note; same scene never counts
  twice. No text scanning — only frontmatter `characters:` lists.
- Unit tests: test/continuity.test.js. QA fixture: scripts/fixtures/continuity.json.

## Result contract + editor session (2026-12-20)

- Server: `server/reasons.js` is the single reason→HTTP-status table
  (`statusForReason`); `server/index.js` maps every write result through
  `sendResult`. Do not re-add per-route `result.reason ===` chains.
- Client: `web/api.js` has one request core (`call` / `getJson` / `send`);
  write wrappers return a `WriteResult` envelope with the body under `data`.
- Editor session seam: `web/session.js` owns the dirty flag, instance
  token, save-settle rule, and leave guard. `web/app.js` holds one session
  behind the single `window.confirm` adapter; `state.dirty` and
  `editorRenderToken` no longer exist.

## UI refinement (2026-12-29)

- `web/status.js` interprets the raw `status:` value. Never rewrite an unlisted value.
- Paint the Save button only through `syncSaveButton` (session `onDirtyChange`).
- Use tokens for color and `min(Npx, var(--radius))` for corners. `test/style.test.js`
  enforces token coverage and contrast. See `ARCHITECTURE.md` § UI refinement.

## Doc layout

- The root holds active work only: `SPEC_*.md`, `TICKET-*.md`, `GATE_*.md`.
- When every box in a gate is checked, move the gate, its spec, and its ticket
  to `archive/gates/`, `archive/specs/`, and `archive/tickets/` with `git mv`.
  Do it in the same change. Correct the `Status:` line and the path references
  in living docs and code comments.
- Keep a ticket in the root while any part of it is not built.
- `DISCOVERY_<module>.md` files are living docs. Keep them in `docs/discovery/`.

## Keeping docs alive

Update `ARCHITECTURE.md` when a seam or decision changes. Update `HANDOFF.md`
after every change. Update `CHANGELOG.md` per the Keep a Changelog convention.
Update `docs/discovery/DISCOVERY_vault.md` when a gotcha appears.

HANDOFF.md stays lean (~60 lines): current state only. Session history,
QA evidence, and acceptance boxes live in `CHANGELOG.md`, `GATE_*.md`, and
`archive/` (archived history) — update those instead of
restating them in HANDOFF.md. The rule is also in the file's header; follow it.

The files in `archive/` are frozen history. Durable decisions live in
`ARCHITECTURE.md` (product decisions + per-version sections) — update that
instead of an archived spec, and never edit the archived files except to
fix a reference.
