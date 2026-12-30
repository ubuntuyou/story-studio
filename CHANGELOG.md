# Changelog

All notable changes to Story Studio are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

## [0.11.0] — 2026-12-30

### Added
- Dictionary autocorrect works in the synopsis, timeline notes, and the snapshot
  note. It also corrects a name at the end of the field when you leave the field.

### Changed
- Corkboard cards have no Open button. A click anywhere on the card opens the scene,
  and the title is the keyboard control.

## [0.10.2] — 2026-12-30

### Fixed
- The right panel no longer flashes when you switch scenes. The snapshot list stays
  on screen while it reloads.

## [0.10.1] — 2026-12-29

### Changed
- The Metrics and Characters tabs have equal widths.

### Fixed
- The editor page stops at the writing width, so its scrollbar stays on the page
  edge in a wide window.

## [0.10.0] — 2026-12-29

### Changed
- **Settings menu** — each theme is a row with a preview in its own colors. The
  selection has a check. "Close project" is a quiet row.
- **Scene cards** — the number and drag handle share the gutter. Status, word
  count, and Open share one footer line. A click on the card opens the scene.
- **Binder** — compact rows with plain numbers. A plus button in each heading
  replaces the dashed "Add" boxes, and the prompt opens under the heading.
- **Metrics panel** — one row pattern: label on the left, value on the right.
- **Top bar** — icons without boxes and a drawn settings icon.
- **Editor header** — a status menu (with a Custom entry), a labeled Autocorrect
  toggle, and a Save button that fills only while there are unsaved edits.
- Cmd+S also saves from the status and synopsis fields.
- Timeline cards show the word count only. The edit date stays in the inspector.

### Fixed
- The selected theme and mode in the settings menu are readable.
- The Classic theme shadow is translucent again.
- Cards have a fill in the Classic, Editorial, and Field Journal themes.
- Editorial ruled lines no longer cross card text.
- The focused editor no longer shows dotted lines beside the page.
- "Add" button text stays visible on hover.
- The project picker no longer shows an empty Metrics panel.
- Secondary text reaches 4.5:1 contrast in every theme.
- The build ID no longer uses the accent color.
- Menus and fields follow the corner size of the theme.

## [0.9.0] — 2026-12-29

### Changed
- **Field Journal theme** — fifth style (`journal`): sage/moss on cream in
  light, forest floor in dark. Center panel and timeline use a faint
  flowing-line texture (the mock-up's dot grid was dropped), cards are
  clean paper with the accent top rule, italic serif title/synopsis, and
  dashed status outline. Settings theme buttons now lay out in a 3-column
  grid so all five fit.
- **Scrollbars follow the theme** — scrollbars and native controls set
  `color-scheme` to the resolved mode, and scrollbar thumbs use each theme's
  `--line`/`--muted` tokens on a transparent track. Dark themes no longer show
  light browser scrollbars; Firefox gets `scrollbar-color`/`scrollbar-width`.

## [0.8.1] — 2026-12-29

No feature changes. This release replaces the older downloads.

### Changed
- **Synthetic names only** — tests, fixtures, docs, and screenshots use the
  invented project "Harbor's Edge". Screenshots that showed real titles or
  names are deleted or retaken (`docs/evidence/README.md`).
- **QA server** — `scripts/qa-server.js` starts from the synthetic test
  project. It no longer copies a real vault unless `--source` names one, and
  `--source` cannot be combined with `--fixture`. New `demo` fixture.
- **Neutral placeholders** — the binder title reads "Project" until a project
  loads, and the dictionary prompt examples use an invented name.

## [0.8.0] — 2026-12-29

### Changed
- **Editor header** — Save moved from the bottom toolbar to the top right of
  the center pane as a 44×44 tab-shaped button with a floppy-diskette icon
  (same style as the topbar view tabs); word count, autocorrect, and
  Reload-from-disk joined it in the pinned header. Only the writing area
  scrolls now (the stage no longer does), so the title and controls stay
  visible. Writing text is 18px (was 15px) on a centered 800px column.
  Synopsis is a single-line input in one compact 48px row with Status
  (was a 3-row textarea stacked over Status). QA fixture:
  `scripts/fixtures/editor-header.json`.
- **Editor extras** — the right-click menu now opens with Cut / Copy / Paste
  (via new `web/editor.js` clipboard controls; single-line pastes keep the
  autocorrect correction). Autocorrect is a 44×44 tab-shaped toggle button
  with an a→b icon, accent-filled when on (`aria-pressed`). Synopsis moved
  out of the editor into the Metrics panel under Snapshots, where it is
  the editable surface (Save reads it; edits mark the editor dirty);
  status sits beside the scene title in the header. The header word count
  was removed — the Metrics panel already shows the scene count. The
  panel synopsis is a textarea that flexes to fill the remaining Metrics
  panel height (Metrics tabpanel is a flex column; the textarea scrolls
  internally), still stored as a single line.
- **README** — describes the current editor, Metrics panel, right-click menu,
  and macOS first launch. The screenshots now show a synthetic demo project.

### Fixed
- **Synopsis is per scene** — the Metrics panel synopsis looked global:
  switching scenes showed the previous scene's synopsis. The panel was
  keyed on `scenePath`, but the view switch re-rendered it while
  `openNote` still held the previous scene, so it rebuilt with the old
  note's synopsis under the new scene's key and the real load then
  early-returned. The panel is now keyed on the note that owns the value
  (`openNote.path`), the cached input is dropped when the editor is
  destroyed, and `currentSynopsisValue` only trusts an input built for
  the open note. Storage was already per scene (each scene file's
  `synopsis:` frontmatter). QA fixture:
  `scripts/fixtures/synopsis-per-scene.json`.

## [0.7.0] — 2026-12-22

### Changed
- **Desktop shell: Electron → Tauri** — the app now runs the existing
  Node server as a pinned, checksum-verified Node sidecar (v22.24.0)
  inside a Tauri shell on the system webview. `server/` and `web/`
  behavior is unchanged; the macOS build drops from 263 MB to 115.6 MB
  and `codesign --verify --deep` passes. Navigation rules moved to
  `src-tauri/src/shell_rules.rs` (`cargo test`, A-RW.1); the
  `startServer` tests moved to `test/start-server.test.js`. `electron/`
  and the `electron`/`electron-builder` dependencies are removed.
  First launch after the rewrite starts with a fresh webview profile;
  the dictionary still loads from the project's `Studio/dictionary.json`.

### Changed
- **Root folder cleanup** — finished gates, tickets, and specs moved to
  `archive/`; `DISCOVERY_*.md` moved to `docs/discovery/`; `GATE.md` renamed to
  `archive/gates/GATE_story-studio.md`. The root holds active work only. Older
  entries below cite these files by bare name.

### Fixed
- **Windows desktop launch** — the Tauri shell removes the `\\?\` prefix from
  the paths it gives Node; Node exits with `EISDIR` on that form. The app and
  its sidecar no longer open a console window.
- **Shell crash left the server running** — the Node sidecar now exits when the
  shell ends for any reason, a crash or a force-kill included. Before, it kept
  port 4600 and blocked the next launch.
- **Manuscript export and print in the desktop app** — export now saves the file in
  the Downloads folder on macOS, Windows, and Linux. The Tauri shell cancelled the
  download on macOS and denied its `blob:` URL on Linux. The macOS app page may now
  call the print command.
- **Home folder path in release binaries** — `scripts/tauri-build.sh` removes the
  builder's home folder from the source paths that Rust stores in the binary.
- **App icon** — `tauri.conf.json` lists the bundle icons. The macOS app had no
  icon, and the Linux AppImage build failed without the list.
- **A-PERF.5 test** — builds its own folder listing and no longer depends on
  the size of the home directory.

## [0.6.2] — 2026-12-21

### Fixed
- **Project picker alignment** — the name, path, and badge of each browser card
  now line up across rows. `.project-row-meta` takes the free space in the row.

## [0.6.1] — 2026-12-21

### Added
- **Public repository** — `README.md` rewritten for new users (download,
  features, project format, build from source) and an MIT `LICENSE`.

### Security
- **QA server confined to its fixture** — `scripts/qa-server.js` starts the
  server with `PROJECT_ROOT` set to the fixture. The server refuses to open,
  read, or create a project outside that root, so a real-vault path that the
  browser remembers can no longer load in a QA session. Normal use is
  unchanged. Tests: `test/projects.test.js` (root confinement, 3 tests).

## [0.6.0] — 2026-12-21

### Performance
- **Faster loads** — static assets are gzip-compressed and carry a weak
  `ETag` (size + mtime), so reloads revalidate cheaply and unchanged assets
  answer 304 with no body; JSON API responses over 1 KiB are gzipped too;
  `npm run build` now minifies `web/bundle.js` (949 KB → 510 KB, 176 KB
  gzipped). Measured on a 200-scene fixture: first load 348 KB → 140 KB,
  reload 348 KB → ~9 KB. Tests: `test/static-perf.test.js` (A-PERF.1–A-PERF.5).

### Added
- **Picker as a file browser** — the open/create project screen now fills
  the window (picker mode collapses the hidden binder/panel grid tracks),
  with a toolbar (Up, clickable breadcrumb, Jump-to-folder) above a folder
  listing and a sidebar (Create, Recents). Every folder can be entered,
  projects sort first, and a filter narrows the listing by name.
  Tests: `test/picker.test.js` (A-T1–A-T3).

## [0.5.0] — 2026-12-20

### Security
- **Local-only requests** — the server refuses a foreign `Host` (403), a
  foreign `Origin` (403), and a write body that is not JSON (415). A web page
  can no longer create folders or write notes through the localhost API (S4).

### Added
- **Windows and Linux native apps** — `npm run app:build:win` packages an
  NSIS installer and `npm run app:build:linux` packages an `AppImage` and a
  `deb` (x64, built on each native host; no Proton or Wine). The default
  vault path now uses `os.homedir()` instead of the unset-on-Windows `HOME`.
  Tests: `test/platform-defaults.test.js` (A-WL.1–A-WL.2).
  Windows fixes found on a native host: a save no longer fails with `EPERM`
  (`fsync` now uses the write handle), and project-relative paths use `/`
  on every platform (`relPath`).
- **Picker memory** — the project picker remembers its last browsed
  directory (`story-studio.picker-dir`), restores it before the default
  location, and falls back to the home directory when the default is
  missing. A *Jump to folder…* field validates a typed absolute path
  before switching, and a failed browse keeps the current folder.
  Tests: `test/picker.test.js` (A-P.1–A-P.3, A-P.5).
- **Electron wrapper** — Story Studio now runs as a macOS app.
  `electron/main.js` starts `startServer({ port: 4600 })` in the app process
  and opens one window on it; `electron/shell-rules.js` holds the pure
  navigation rules. `npm run app` runs the repo's code and
  `npm run app:build` packages an ad-hoc-signed
  `dist/mac-arm64/Story Studio.app`. The browser workflow is unchanged.
  Tests: `test/electron-shell.test.js` (A-EW.1–A-EW.6).

### Changed
- **Default location is the home directory** — when `VAULT` is unset, the
  picker starts at the user's home directory instead of
  `~/Obsidian/My Vault`, so the app works for users without Obsidian.
  The remembered browsed directory and `VAULT` still take precedence.
  Tests: `test/platform-defaults.test.js` (A-WL.1).
- **Dictionary per project** — entries move from one global `localStorage`
  key to a per-project `Studio/dictionary.json` sidecar (`server/dictionary.js`,
  mtime-guarded `GET`/`PUT /api/dictionary`). Entries no longer leak between
  books and travel with the project. The legacy global entries migrate once,
  into the first project opened with no sidecar file. The engine, rail, and
  import behavior are unchanged. Tests: `test/dictionary-server.test.js`
  (A-DP.1–A-DP.7), `test/api-client.test.js` (A-DP.8).
- **Studio is the only editor** — messages that pointed at Obsidian now point
  at a text editor (garbled `characters:` blocks, multi-line `synopsis:` /
  `status:` values, duplicate manifest keys, the growth popover note). The
  Longform plugin is not required; the `longform:` block is the studio's
  manifest format. Obsidian remains only as the Remotely Save sync carrier.
  No behavior changed.
- **Studio folder** — studio-owned data moves from hidden paths into a
  visible `Studio/` folder so vault sync carries it: timeline to
  `Studio/timeline.json`, daily goal to `Studio/daily-goal.json`, snapshots
  to `Studio/snapshots/`. On the first request per project, the server
  migrates old-layout files with renames only (never overwrites, never
  deletes a file; conflicts leave both files in place). File formats are
  unchanged; snapshot `rel` values gain the `Studio/snapshots/` prefix.
- **M3 editor session** — the dirty flag, editor-instance token,
  save-settle rule, and leave guard moved into a pure `web/session.js`
  with unit tests (`A-M3.1`–`A-M3.11`). `web/app.js` holds one session
  behind the single `window.confirm` adapter. No behavior changed.
- **M2 API request core** — `web/api.js` now routes every wrapper through
  one private core (`call` / `getJson` / `send`). Write wrappers return a
  single `WriteResult` envelope with the response body under `data`
  (previously `{ ok, status, data }` or spread-body shapes); read wrappers
  still throw `Error` with `data.message` preferred over `data.error`.
  `saveNote` keeps its hybrid (409 returns the stale result, other failures
  throw). No user-visible text changed.
- **M1 reason table** — the ten per-route reason-to-status chains in
  `server/index.js` are replaced by `sendResult` over a pure
  `server/reasons.js` table (`statusForReason`, frozen `REASON_STATUS`).
  Statuses and bodies are unchanged, including the `not-found` 400
  override on `/api/scene-ensure` and the 201 on project creation.

### Fixed
- Scene add, remove, and reorder keep CRLF line endings in the manifest; a
  no-op reorder no longer rewrites the file (S2).
- Per-scene snapshot restore works when another scene in the snapshot has
  left the manifest (S3).
- A failed atomic write no longer leaves a `.tmp-` file in the vault (S5).
- A note save that the server refuses with a non-stale 409 no longer shows
  "Saved" or clears the dirty flag (S1).
- The Electron app keeps its server when the owner picks Stay at the
  unsaved-changes prompt on quit (S6).
- Two quick dictionary edits no longer lose the second entry (S7).
- **Selected-item and button text on accent fills** — binder `.is-active`
  items (scenes, characters, plot) set the accent background but no `color`,
  so text inherited `--text` (dark on light themes, light on dark themes).
  They now use `--accent-text`. Classic Dark `--accent-text` is `#23150c`
  (near-black, matching Corkboard Dark's identical accent) instead of white,
  and the project picker `.open-btn` / `.create-btn` use `--accent-text`
  instead of hardcoded white.
- **Scan bugs B1–B4, B6, B7** — restore with an escaping payload path now
  answers 400 `bad-payload` (was 500); snapshot create with a missing scene
  file answers 409 `missing-scenes` (was 500); the four snapshot/timeline
  GET wrappers surface `data.error` when the server sends no `message`, so
  the project-path guard shows its real reason; a confirmed remove no
  longer clears a different item opened during the delete (its editor and
  dirty flag survive); snapshot browse answers 500 `unreadable` for
  unreadable/garbled snapshots instead of leaking the absolute path as
  400 `bad-path` (path escapes still answer 400 `bad-path`).
  `ARCHITECTURE.md` no longer claims "No undo/snapshots" — snapshots ship
  and restore scene text only.

## [0.4.0] — 2026-12-20

### Fixed
- **Review fixes V4–V10** — client lifecycle: a stale delete now asks again
  instead of silently retrying (one DELETE per confirmation; on `stale-mtime`
  it refetches, re-renders, and re-confirms); synopsis and status edits are
  dirty-tracked; `themeMediaQuery` is created before `loadTheme()` so a
  stored `system` mode resolves against the OS at boot; a save superseded by
  a navigation no longer clears the next note's dirty state
  (`editorRenderToken` guard); `resetProjectState()` destroys the editor,
  timeline, and popovers itself and invalidates the timeline mount
  (`timelineMountId` bump, rule `R-V2`), and `timelineCommit` refuses to PUT
  after a project switch; timeline `commit()` is serialized through a
  `commitChain` so rapid moves land as ordered 200s instead of racing on
  `mtimeMs`.
- **Review fixes V3** — wiki-link text is escaped once in `web/markdown.js`
  (the input was already escaped before the link pass, so `[[Harbor's Edge]]`
  rendered `Harbor&#39;s Edge` in the page); `data-link` is unchanged.
- **Review fixes V1–V2** — tests no longer copy the live vault: new
  `test/helpers/fixture.js` (`makeProjectFixture`) writes a synthetic
  Harbor's Edge-shaped project (real file names/keys, filler bodies) into
  `mkdtempSync`; `test/api`, `items`, `reorder`, `snapshots`, `vault`, and
  `word-target` use it, and rule `R-V1` bans live-vault references in
  `test/**`. Scene deletion is now scoped to the manifest list in
  `deleteItem`: the manifest itself, unlisted scene-folder files, and
  nested paths refuse as `unknown-item` before the mtime guard and before
  any deletion.

### Changed
- **Timeline notes & pan (follow-up)** — note pills are centred on the baseline
  with a sticky-note icon (square, curled corner) and drag along the line;
  canvas panning is horizontal only, so the baseline stays vertically centred.

### Added
- **Timeline v2 (TICKET-timeline-v2.md)** — sidecar v2 with `acts` (cumulative
  scene counts, server-validated, v1 files migrate to even thirds on read),
  draggable act delimiters on a viewport-fixed ruler (snap to scene gaps, one
  PUT per drag, arrow-key moves), rich scene cards + note pills, click-to-select
  with the inspector (selection, act balance, needs attention) replacing the
  existing right panel, and per-style timeline treatments in all four themes.
  Tests: test/timeline.test.js (+10). Browser-verified against a temp fixture.

### Added
- **Dictionary paste (TICKET-dictionary-paste.md)** — pasting a trigger word into the editor now
  autocorrects like typing. Pure `correctPastedText(index, text)` in `web/dictionary.js` evaluates
  the pasted fragment standalone via `matchAt` (left-boundary rule plus a right-boundary rule, so
  `ednax`/`xedna` stay put while `edna's`/`edna...` correct; multi-word triggers match as one unit).
  `web/editor.js` gains a `Prec.highest` paste handler beside the keydown handler: toggle-gated,
  `text/plain` only, empty/multi-line pastes fall through to default insertion, and a differing
  correction replaces the selection in one dispatch (one undo step). Unit tests:
  test/dictionary.test.js (+8). QA on temp fixture (light + dark).
- **Word-growth visual (TICKET-word-growth.md)** — Topbar pill + popover showing the book
  target vs current total and the arc over snapshots (Option A, client-derived — zero server changes).
  `web/growth.js` owns the pure derivation: current total, optional target (integer 1–1,000,000 or null),
  fill clamped at 100%, snapshot points sorted by createdAt ascending (no calendar bucketing), skipped
  unreadable/invalid snapshots counted honestly and never charted. The popover renders a headline
  ("N of M words"), the target fill bar (only when a target is set), an SVG strip chart with a dashed
  target line, the current point highlighted at the right edge, and an "events" footnote documenting
  that Studio-external writes (Obsidian) are invisible. No snapshots → honest "No snapshot yet" empty
  state (never a fake line); target unset → no fill bar, no target line. Chart re-fetches on open and
  on refresh (no client cache). Unit tests: test/growth.test.js (7). QA on temp fixture (light + dark).
- **First-project flow (TICKET-first-project-flow.md)** — presets + onboarding on the New project form.
  Server: `createProject` takes an optional `{ name, wordTarget }` preset; no-preset create is byte-identical.
  The preset writes a single `wordTarget:` line at scaffold time (Novel ~80,000 / Short story ~12,000 / Series ~120,000) —
  no fabricated prose, scenes, or synopsis text. API: `POST /api/projects` accepts `preset`; invalid preset → 400.
  Frontend: preset select with live word-target hint under the picker, 3-step "First steps" onboarding note
  (one line per step) beneath the form, dismissible via `localStorage` (`story-studio.onboarding-dismissed`).
  README gains a 5-minute quickstart (run → create → write one scene → compile, aspiring-author voice).
  Unit + API round-trip tests green; QA on temp fixture (light + dark).
- **Snapshot diff (F2, TICKET-snapshot-diff.md)** — Modal diff over the snapshot list:
  `GET /api/snapshots/diff?rel=<rel>&vs=current|previous` compares word counts in a snapshot
  against current files or against the previous snapshot. Both affordances per row ("Compare"
  on every row; "vs prev" on the latest). Per-scene table (Scene / Δ / Snapshot / Now-or-Previous /
  Note) with delta column first, whole-book total line (with missing-scene count), `missing` scenes
  shown honestly, and zero writes to anything. Pure logic in `server/snapshots.js` (`compareSnapshot`
  / `comparePayloads`); QA on temp fixture (light + dark screenshots in docs/evidence/).
  Heuristic notes: DISCOVERY_snapshots.md.
- **Prose lint (F1, TICKET-prose-lint.md)** — Local self-editing report on the compile view:
  `GET /api/report` reads scene bodies fresh per request and returns per-scene and book-level
  stats (words, sentences, mean sentence length, top-15 stopword-filtered words, adverb `-ly`
  hits excluding really/very/just/even, passive markers, really/very/just/even hits). Missing
  scenes contribute zeros and are marked, never invented; the frontend shows honest zeros, a
  `(missing)` marker, and nothing fabricated. No write path, no verdict — numbers only.
  Heuristics + failure modes: DISCOVERY_lint.md. Pure logic module `server/lint.js` (no fs).
- **Character continuity index (TICKET-character-continuity.md)** — The right panel gains two tabs
  (Metrics | Characters), real `tablist`/`tab`/`tabpanel` semantics + arrow-key nav. Metrics tab:
  Total Words, Scene count, Daily Goal, Snapshots (exact assignment is the owner's build-time call).
  Characters tab: characters-in-scene above a new **global continuity index** — one row per existing
  character note (`N / M scenes`, clickable scene chips opening the scene, honest "Not listed in any scene"
  rows — zero-scene characters never drop). Derived client-side from `GET /api/project`
  (`web/continuity.js`, pure — zero server changes, zero dependency, no vault writes). No text scanning;
  only frontmatter `characters:` lists. Unit tests: test/continuity.test.js (6).

- **Reading path (TICKET-reading-path.md)** — The compile view gains a Compilation | Reading toggle.
  Reading renders the compiled manuscript display-only: per-scene header (title + word count),
  `break-before: page` scene break, and a per-scene beat strip of timeline notes matched by scene
  title (notes sorted by x; missing/absent matches degrade to no strip — scenes never invent data).
  Unmatched notes (only when zero scene items exist) render as an honest "Unlocated notes" section.
  Empty project → honest empty state. No editor chrome, no export buttons, no report, no topbar/Alt+5/overlay changes.
  `web/reading.js` (pure — no DOM/i/o) owns manuscript split (heading lines only consumed for an
  unconsumed scene title) and beat assignment (nearest anchor by |Δx|); QA on temp fixture light + dark
  (toggles both ways, strips, missing-file note, unlocated notes). 9 unit tests: test/reading.test.js.

### Changed
- Right panel is split into the Metrics and Characters tabs; both tabs render live on every
  `refreshProject()` / view switch (no client cache). Tab order: Metrics | Characters. Default tab: Metrics.
- Timeline topbar tab moved to right after the Corkboard tab (order: Corkboard / Timeline / Editor / Compile). The Alt-key mapping now matches tab order — Alt+1 corkboard, Alt+2 timeline, Alt+3 editor, Alt+4 compile (Alt+4 was previously advertised in the overlay but never implemented). Shortcuts overlay row updated to "Corkboard / Timeline / Editor / Compile". No other behavior changed; 270/270 tests green; browser-verified (tab order + Alt+1..4).

### Fixed
- Timeline: Scenes removed from the line could not be re-added without creating a duplicate file.
  `Add scene…` now first lists the project's scenes that are not on the line — picking one re-adds it
  in place (side 'above') with no new file — and the existing New-scene prompt remains for creating
  genuinely new scene files (`Create scene`). Verified in QA fixture browser pass (remove + re-add,
  sidecar committed, scene file untouched).

## [0.3.0] — 2026-12-18

### Added
- **Path and render safety (TICKET-path-render-safety.md)** — the renderer escapes `"` and `'`
  (attribute-safe wiki-link rendering; emphasis inside a link target stays out of data-link),
  delete paths pass one contract (absolute refuses, raw `..` refuses, normalize, then exactly one
  classification), snapshot restore validates every payload path as a current manifest scene before
  writing, `sceneFolder: /` normalizes to scenes at project root, the URL/Host parse is inside the
  guarded section (malformed Host → 400, server keeps serving), and the
  fs-boundary is shrinks to `{vault.js, projects.js}` (all fs work behind those two).

### Fixed
- HANDOFF.md no longer tracked (F59, low, from the 2026-12-16 review):
  `git rm --cached HANDOFF.md` + `HANDOFF.md` in `.gitignore` — the file
  stays at the repo root as local session state and is never committed.

- Editor error-state fixes (2026-12-16, `TICKET-editor-state.md`, H13-H16):
  H13 — panel mtime update after add/remove scene character sets the open note's
  `mtimeMs` when `openNote.path` matches, so a follow-up Save does not spuriously
  409 (observed in browser QA: remove Kit → Save 200). H14 — `doSave()` reports
  "Saved — newer edits are unsaved." when the body captured pre-await diverges from
  the live editor value after the save resolves (races the ack); Enter in a textarea
  and the paste-flatten helpers are path-independent of dirty state. H15 —
  closeProject() / openProjectByPath() fully reset all 38 per-project state keys
  via `resetProjectState()` (single reset helper) on close and on open, dropping
  stale scene paths, editor, dirty flag, add-prompt, target/daily editors, snapshots,
  etc.; `openNote` is included. H16 — `refreshProject()` and `doSave()`'s fresh
  re-fetch both capture the requested project path, and stale responses are
  dropped on resolve (late response after a close→open B never overwrites B's
  binder). The H13-H16 fixes are pinned by `R-H15` (per-project key-list completeness
  in `test/architecture.test.js`). 254/254 tests.
- Frontmatter integrity on scene save (2026-12-16, `TICKET-frontmatter-integrity.md`):
  a newline in synopsis/status is refused (400 `invalid-value`, zero writes) — the
  synopsis field blocks Enter and flattens pasted line breaks. An unchanged
  synopsis/status is never re-serialized (server skip on equal parsed value; client
  sends only differing fields). CRLF frontmatter keeps `\r\n` through
  `editFrontmatter` and `writeNote`. Block/multi-line values no longer block the body
  save — body saves pass them through untouched; editing the field is refused honestly
  (400 naming the field), and the client renders such fields read-only with a
  "Multi-line value — edit in Obsidian" note. `readNote` takes text and mtime from
  one fd, so an atomic rename write between the two cannot pair old text with a new
  mtime. `GET /api/note` now returns `blockKeys` (keys whose loaded value is a block
  or multi-line). 253/253 tests (14 new: R-H1 rule, H2 five-save and round-trip table,
  H3 CRLF edit, H4 block-synopsis save/edit, H5 fd read, API refusal + unchanged-skip + block body save).

### Added

- Build chip in the status bar (2026-12-16): new route `GET /api/version`
  (`{ version, commit, dirty, startedAt }` computed once at startup — short git HEAD,
  tracked edits flag the build dirty, untracked files ignored); the footer shows the chip
  next to the status text so a stale browser after a server restart is visibly detectable.
  235/235 tests (1 new `test/api.test.js` contract).

- Save-time scene-list stitch (2026-12-16): when the user saves a scene, the app ensures
  the title is in the manifest's scenes list (block form) via `ensureSceneListed()`
  (server/project.js → `POST /api/scene-ensure`). Repeated no-op when already listed;
  surgical byte-preserving edits; never removes. External tooling (e.g. the Longform
  plugin) can re-clobber the manifest immediately after save — the rail matches the disk
  state at save time only. 237/237 tests (2 new: stitch + idempotency, empty-title refusal).

### Fixed

- Stale Total Words after save (2026-12-16): `doSave()` re-fetched the project but never
  called `renderWordTarget()`, so the panel showed the pre-save total while daily goal
  updated. Now calls `renderWordTarget()` in the post-save block.

### Added

- Open / close / create projects (2026-12-14, `TICKET-projects.md` + `GATE_projects.md`):
  the studio now opens an existing folder (any `*.md` root with a parseable `longform:` block —
  manifest name no longer assumed; title = manifest `longform.title` else folder basename), closes
  back to the picker, and creates new projects anywhere on disk. Server: new deep module
  `server/projects.js` (`resolveProject`, `sanitizeTitle`, `listManifests`, `findManifest`,
  `parseLongformTitle`, `createProject` — exclusive-by-construction scaffold of
  `<Title> Manuscript.md` + `Plot/<Title>.md` + `Characters/` + `Beats/`, `browseDir`); signature
  change to absolute project directory across `project.js` / `snapshots.js` / `vault.js`; every
  project route resolves `X-Project-Path` first (400 otherwise); new routes `GET /api/config`,
  `GET /api/projects/open`, `GET /api/projects/browse`, `POST /api/projects`. Frontend: picker view
  replaces corkboard/binder/panel when no project is open (recents from localStorage + folder
  navigator with Open badges + inline create form); session restores the stored project on boot;
  Close via the topbar drops back to the picker; hash routing suspends into the picker; back
  navigation never renders a stale project view. No delete. 225/225 tests (16 new
  `test/projects.test.js`); browser pass on the QA fixture light (0 console errors); real vault
  untouched. **Owner sign-off 2026-12-15** — owner boxes in `GATE_projects.md` checked.

- Manuscript export (2026-12-14, `TICKET-manuscript-export.md` + `GATE_manuscript-export.md`):
  the compile view gained an `.export-bar` above the manuscript — "Print / PDF"
  (`window.print()`) and "Download Markdown" (downloads the exact Markdown returned by
  `GET /api/manuscript` via a `text/markdown` Blob — no second compile path, no server
  changes). Same `.btn` idiom as the rest of the app; sidebar-only placement; hidden/inert
  outside the compile view. New `@media print` block in `web/style.css`: hides topbar,
  binder, panel, statusbar, export bar and menus; keeps manuscript serif + comfortable
  measure (~62ch, 12pt); each scene's `<h2>` (except the first) starts a new page
  (`break-before: page`, verified in `page.pdf()` output — 19 A4 pages, scene-per-page
  breaks confirmed per scene). Both actions work against a temp QA fixture (never the real
  vault); download filename `Harbor's Edge — manuscript.md` with an ASCII fallback when the
  title is not safe. Browser QA on light + dark (export bar), window.print spy, print-media
  emulation + PDF visual check, captured blob compared byte-wise with `GET /api/manuscript`,
  0 console errors; corkboard view sanity-checked unchanged. 209/209 tests. **Owner sign-off 2026-12-15** — owner box in `GATE_manuscript-export.md` checked. Not built: DOCX/EPUB (owner-approved follow-up, needs its own TICKET/GATE).

- Snapshots (2026-12-14, `TICKET-snapshots.md` + `GATE_snapshots.md`): a new
  right-panel **Snapshots** section creates a dated snapshot of every scene's
  current body into the in-vault dotfolder `.snapshots/` (`# Snapshot — Harbor's Edge`
  header + `Created / Scenes / Words / Note` metadata lines + a fenced base64
  payload of `[{title, path, body}]` — human-readable and editable in Obsidian,
  with never-overwriting exclusive `wx` creation; a name collision → 409). Create
  reads editor-saved bodies only (never the dirty unsaved editor); missing scenes
  → refused; note capped at 200 chars. List = metadata only, sorted by creation
  time, unreadable files flagged, never payloads or paths in the list rows.
  Browse (`#/snapshot/<enc path>` + boot restore + back/forward) uses the same
  body render as compile view + per-scene Restore buttons + a whole-book Restore
  all — native confirmation for both, stale-mtime (or a missing scene) → 409
  refused with zero writes (mtime preflight before any write). Restore is body-only;
  frontmatter bytes are preserved (newline ending preserved via `joinNote`).
  Per-scene + whole-book restore scope; no delete path (owner decision Q3, parked);
  snapshot files are never overwritten by any route. New routes:
  `POST /api/snapshots`, `GET /api/snapshots`, `GET /api/snapshots/browse?path=`,
  `POST /api/snapshots/restore`. 13 new tests (unit + API round-trip, including the
  byte-identical restore round-trip and the 409 zero-writes path). Browser QA on a
  throwaway fixture (create → list → browse → per-scene restore → disk check; light
  + dark screenshots; never the real vault). **Owner sign-off 2026-12-15** — all boxes in `GATE_snapshots.md` checked (Q1–Q4).

### Added

- Keyboard shortcuts + hash-route refresh persistence (2026-12-14,
  `TICKET-keyboard-shortcuts.md` + `GATE_keyboard-shortcuts.md`):
  Cmd/Ctrl+S fires the same in-editor save path as the Save button (fires inside the
  CodeMirror surface; ignored inside INPUT/TEXTAREA/SELECT so field editing is safe);
  `?` opens a display-only full-screen shortcuts overlay (role="dialog", aria-modal, dim
  backdrop, no arrow-key nav), closing on Escape / `?` / backdrop click, ignored while
  typing in fields AND the editor; Alt+1/2/3 and Escape behavior unchanged (Escape still
  closes the panel picker / add prompt first, else corkboard). View switching is now
  hash-routed: `showView()` is the single choke point that pushes
  `#/corkboard | #/editor[/<encoded path>] | #/note/<encoded path> | #/compile` into
  history (`replaceState` during restore, so back/forward isn't polluted with restore
  entries). Boot parses the hash defensively — garbage/unknown routes → corkboard, bare
  `#/editor` → placeholder with no item open, stale path → the editor's honest empty state;
  note views restore via `openNote()`. Browser back/forward re-runs the same restore on
  hashchange — with a dirty editor the shared confirm guard first (cancel → stay put +
  re-sync URL; accept → drop and navigate). A refresh/tab-close on a dirty editor trips
  the standard `beforeunload` confirm (no custom dialog). No server changes, no new
  dependencies, no changes to `web/api.js` or existing tests. Browser QA on a throwaway
  fixture (never the real vault): Cmd/Ctrl+S saves + writes to fixture (real vault byte-verified);
  ? overlay opens from neutral focus / does NOT open from editor / field (light + dark renders);
  Escape closes overlay; Alt+1/2/3 unchanged; boot restore verified across all four views;
  back/forward restore via synthetic hashchange + browser back/forward; dirty-editor confirm
  on hash-change-away (cancel → stay + URL re-sync + text kept); bare path → placeholder;
  garbage → corkboard with replaceState normalization. Full suite 196/196. **Owner sign-off 2026-12-14 (two stages, both recorded the same day): shortcut halves (`Cmd/Ctrl+S` + `?` overlay) and hash-route refresh persistence (refresh restore, back/forward, beforeunload).

- Two spec tickets APPROVED by the owner (2026-12-13; no code yet, each
  its own session), with live gate files created as companions:
  `TICKET-left-panel-delete-menu.md` + `GATE_left-panel-delete-menu.md`
  (no × affordance in the left panel; delete moves to a right-click menu
  running the identical confirm + delete flow) and
  `TICKET-corkboard-reorder.md` + `GATE_corkboard-reorder.md`
  (single-column, full-width, 190px cards + drag-to-reorder committed to
  the manifest `longform.scenes` order, mtime-guarded; rail re-renders
  automatically from manifest order).

### Changed

- Project picker: the "+ New project" create section (button, or the inline
  Title form when open) now sits above the Recent projects list, right under the
  picker header — owner request 2026-12-16. Presentation-only reorder; the create
  form opens/cancels in place as before.

- Book word total + persisted target (v0.9, 2026-12-13,
  `TICKET-book-total.md` + `GATE_book-total.md`): the topbar gains a pill
  between the title and the views nav — `2,431 words` with no target,
  `2,431 / 50,000 words` with one; an honest partial total even when scenes
  are missing (missing scenes count 0; the missing state stays visible on the
  corkboard). Pill opens an inline number input: Enter commits, Escape
  cancels, blank/0 clears; the input keeps its draft on inline validation
  errors (fractional or out-of-range values are rejected with an inline
  message before any write). One affordance only: the pill — clickable in
  both states, dashed border while unset, no separate "Set target" button
  (owner-amended Q3, 2026-12-13). When a target is set, a slim progress bar
  renders under the pill: fill = min(total, target)/target capped at 100%,
  accent on a surface-2 track, honest numbers in `aria-valuetext` and the
  pill (an over-target book reads honestly — full bar + `12,300 / 10,000 words`),
  hidden when the target is cleared. Target is
  persisted as a `wordTarget` key in the manifest's `longform:` block — new
  write path: `editWordTarget` (pure byte-surgery; inserts missing key,
  replaces in place, or removes the line on clear, preserving every other
  byte including line endings; >1 key → refuse) + `setWordTarget`
  (`server/project.js`; mtime preflight before any write, atomic
  temp+fsync+rename, no-op → `changed: false`) behind the new
  `PUT /api/project/word-target` route (200 `{ ok, changed, wordTarget }` /
  400 bad-target, expected-mtime-required, bad-request / 409 stale-mtime /
  500). `readManifest` now parses `wordTarget` (first match; absent or
  invalid → null) and `buildProject` returns `totalWords` (sum of scene
  word counts, missing = 0) + `wordTarget`. On success `refreshProject()`
  re-renders the pill from manifest state (no client-side cache); on 409 the
  status-bar notice + "Reload from disk" button keep the pre-write pill
  (no partial update). 18 new tests in `test/word-target.test.js` (unit:
  replace/insert/clear/unchanged/invalid/byte-preservation incl. CRLF;
  API: 200 changed / 200 changed:false / 400 / 409 / clear); 172/172 pass.
  Browser QA on a throwaway fixture (never the real vault): light + dark pill
  render, set/unchanged/Escape/invalid flows, stale-mtime path (external edit
  → 409 → notice → reload → pill reflects the external change), clear flow
  (pill back to plain total + no bar; manifest byte-diffed), missing-scene
  honesty (Intersections deleted → total drops by its word count, card still
  shows "0 words · missing"); 0 JS errors (1 expected 409 resource log).
  Amended 2026-12-13 (single affordance + progress bar): browser QA (light +
  dark) — 67% fill at 6,695 / 10,000 words, capped 100% fill over target (1-word
  target: honest `aria-valuetext`, pill keeps the honest numbers), bar hidden
  after clearing; the unset pill is dashed with no separate "Set target"
  button. Owner review SIGNED OFF 2026-12-13 — owner reviewed and approved the
  flow live (pill, inline edit, progress bar, stale path); owner box checked in
  `GATE_book-total.md`. The feature is declared done.

- Corkboard — full-width single-column cards + drag-to-reorder (2026-12-13,
  `TICKET-corkboard-reorder.md` + `GATE_corkboard-reorder.md`): the corkboard
  renders one scene per line, full width of the middle panel
  (`.corkboard-grid` is `1fr`; every other card rule — `min-height: 190px`,
  typography, status pill, body clamp, meta, Open-in-editor — unchanged).
  Each card gains an explicit drag grip (44px tall, ≥24px wide, leading edge);
  the card body and buttons are unchanged and never the drag target. Native
  HTML5 DnD, no library. A dragged scene takes the dropped-on card's position —
  before when the pointer is in the target's top half, after in the bottom half
  (owner decision 2026-12-13) — with a 3px insertion-bar indicator. The drop
  commits to the manifest through one new surgical write path:
  `editScenesListOrder` (pure byte-surgery on the scenes-list item lines only;
  permutation-checked case-insensitively; blank lines kept in place; every
  other byte untouched) + `reorderScenes` (`server/project.js`; mtime preflight
  before any write; atomic temp+fsync+rename; no-op → `changed: false`) behind
  the new `PUT /api/scenes/order` route (200 `{ ok, changed }` / 409 stale-mtime
  / 400 bad-order, expected-mtime-required, bad-request). On success
  `refreshProject()` re-renders corkboard AND rail from manifest order — no
  client-side order cache. On 409: status-bar notice + a "Reload from disk"
  button above the corkboard, pre-write order kept, no silent overwrite or
  partial render. Drags are disabled while a write is in flight
  (`state.reordering`; grips disable live and `dragstart` is refused). Missing
  scenes stay in the order and are draggable. Rail items are unchanged
  (corkboard-only; no rail dragging). New `test/reorder.test.js`: 13 unit tests
  (first/middle/last moves, no-op, original-bytes emission, blank lines,
  duplicates, bad permutation, unknown/duplicate/missing entries, malformed
  order, missing block) + 7 API round-trip tests (200 changed:true with
  fixture byte-diff, 200 changed:false, 409, 400s). `npm test` 154/154.
  Browser QA on a throwaway /tmp fixture (never the real vault; server stopped
  after the pass): light + dark screenshots + DOM geometry (full-width cards,
  190px min-height, 34×44 grip on the leading edge), two live drags verified
  against the manifest on disk + rail re-render + reload persistence
  (Vál de sÓl → after Lupine; Intersections — missing — → after Dream of a
  River), 409 path verified with an mtime bump (notice + pre-write order kept +
  reload clears it), Open-in-editor still opens the editor. Owner sign-off
  received 2026-12-13 — owner (live session): "Reorder works as I would
  expect, survives a reload, and syncs properly with the rail." Owner box +
  every behavior box checked in `GATE_corkboard-reorder.md` (including the
  in-flight drag-disable box, live-verified via a delayed PUT route).

- Left panel — delete via right-click menu (2026-12-13, `TICKET-left-panel-delete-menu.md`): the
  per-row × (`remove-btn`) is gone from every left-panel row (scene / plot / character /
  dictionary). Right-clicking a row opens a one-item popover —
  "Remove <kind> — <title>" — that runs the byte-identical destructive flow the × did
  (native exact-consequence `window.confirm` — including the unsaved-changes clause when the
  open item is the one being deleted — → `deleteItem` → `refreshProject()` → status line).
  Frontend only (`web/app.js` + `web/style.css`); `web/index.html` untouched. New
  `openItemMenu`/`closeItemMenu` sibling popover reusing the v0.4 `.menu`/`.menu-item` CSS
  idiom (own open/close lifecycle, own Escape handler, one popover at a time; closes on
  outside pointer-down / Escape / scroll / resize; pointer-only, no keyboard path). The
  editor's v0.4 menu is untouched (no changes to `openMenu`, `format.js`, or its contextmenu
  path). `npm run check` 133/133. Browser QA on a fresh /tmp fixture (never the real vault):
  light + dark screenshots, DOM checks (no ×, `role="menu"`, one popover), byte-for-byte
  dialog text for scene/plot/character/dictionary + unsaved-changes clause, cancel + failure
  (refused delete → same status-bar error, row kept) + missing-file row + keyboard focus/Enter;
  0 JS errors (1 expected 400 resource log from the deliberately refused delete).
  Owner sign-off received 2026-12-13 — owner reviewed the flow live and was satisfied;
  the owner-review gate box is checked.

- Spec fold (2026-12-13) (2026-12-13): the six per-feature specs moved from the repo root
  to `archive/specs/` as frozen history (one-line archive header each;
  interior cross-references kept same-dir). Every design decision and
  rejected alternative from those specs now lives in `ARCHITECTURE.md` —
  new **Product decisions** section (v0.1 constraints/non-goals, v0.2 rail
  rules, v0.3 dictionary rules, v0.4 menu rules, v0.5 tag rules, v0.6
  panel) plus a new **Right-hand panel (v0.6)** section (the panel had
  never been in ARCHITECTURE). `GATE_*.md` files kept as the live gates;
  `TICKET-*.md` kept for deferred work; references updated in code
  comments, gates, tickets, discovery notes, README, CLAUDE.md, HANDOFF.md.
  No code changed; no rebuild.

### Added

- Daily goal — persisted target + tracked words-added count (2026-12-14,
  `TICKET-daily-goal.md` + `GATE_daily-goal.md`, approved 2026-12-13): the
  right panel gains a `Daily Goal` section above "Characters in scene" — line 1
  `Daily Goal` left + `<goal>` right-aligned (clickable number input inline,
  `Set target` dashed affordance when unset), line 2 `<count>` left (fixed
  width, tabular-nums) + slim progress bar filling the remainder (hidden when
  unset; fill = min(count, target)/target capped at 100%; honest
  `aria-valuetext`). Line-1 click → number input; Enter commits, Escape
  cancels, blank/0 clears, draft kept on validation errors. Count is tracked
  server-side per local day (`YYYY-MM-DD`), never client-cached: a successful
  `PUT /api/note` computes `wordsAdded = countWords(newBody) - countWords(oldBody)`
  (positive deltas only — deletions never subtract; character/status-only saves
  contribute 0) and folds it into a `.daily-goal.json` sidecar keyed by date
  (atomic temp+fsync+rename, no-op when the delta is 0 — no write, no mtime bump,
  never throws); `readDailyGoal` reads the sidecar (missing/corrupt/stale date →
  count 0, date = today). Server: `writeNote` now returns `wordsAdded`; new
  `localDateString()` / `readDailyGoal()` / `recordDailyGoalWrite()`
  (`server/project.js`); `readManifest` parses `dailyTarget`;
  `editWordTarget` generalized to `editManifestKey(frontmatterText, key, target)`
  (byte-preserving; `editWordTarget` kept as a thin wrapper — same guarantees);
  `setManifestKey(vaultPath, key, { target, expectedMtimeMs })` behind two thin
  wrappers (`setWordTarget` / `setDailyTarget`): mtime preflight, atomic write,
  no-op → `changed: false`; `GET /api/project` returns `dailyGoal { target,
  count, date }`; new `PUT /api/project/daily-target` (200 / 400 bad-target,
  expected-mtime-required, bad-request / 409 stale-mtime / 500). On a successful
  save the client re-renders the goal section from the refreshed project model;
  on 409 the inline notice + "Reload from disk" (pre-write state kept). Title
  move: `.project-title` moved from the topbar to the top of the left binder panel
  (above the `Scene` heading) — the topbar keeps brand + pill zone + views nav
  (owner decision 2026-12-13). New `.daily-goal.json` sidecar is an internal
  artifact, never surfaced to readers; sidecar survives invisibly across restarts
  (stale date reads as 0, no rollover job — read-time check only). New
  `test/daily-goal.test.js`: 24 tests (unit: generalized `editManifestKey`
  byte-preservation incl. CRLF / insert / replace / clear / unchanged / dup /
  invalid / missing block; sidecar record/read: missing/corrupt/stale date/no-op
  save; API: GET carries dailyGoal, 200 changed / 200 changed:false, 400, 409,
  save-integration +N words increments count, no count for delta-0 saves). 196/196
  pass. Browser QA on a throwaway fixture (never the real vault): light + dark —
  section render, unset/set states (click → input → 500 committed, persisted
  across reload), count + bar (0/500), 0 JS errors, title move in binder (topbar
  clean). Not browser-clicked this pass: the 409 stale path and the editor save→
  count flow (integration covered by the suite + API test). Owner sign-off 2026-12-14 — owner reviewed and signed off the
  section (incl. live preview); owner box checked in `GATE_daily-goal.md`.

- Daily goal — live preview (2026-12-14, follow-up on the same feature): the
  count shows words typed but not yet saved, as an honest unsaved increment on
  top of the persisted count (`1 + 9 words`, tooltip "Words added today — 9
  unsaved in the editor"), with the bar filling to the live total and
  `aria-valuetext`/`title` noting the unsaved portion; the preview is derived
  in the client from a baseline captured on editor mount (and re-captured on
  every successful save), floored at the persisted count — deletion never
  deflates the display — and it dies with the editor (a view switch restores
  the persisted count). It is never written anywhere: the server only records
  deltas on a real save, so after save the display snaps to the persisted
  number with no double-count. Count `aria-valuetext`/`title` keep the honest
  number even when over target. Browser-verified (light surfaces) on a
  throwaway fixture: typed 9 words → "1 + 9 words" / bar "2% — 10 of 500 words
  (includes unsaved editor changes)"; save → "10 words" / bar "2% — 10 of 500
  words"; deletion → never deflates below the persisted count; closing the
  editor → preview disappears. Static files are served `no-cache` — the
  existing default server serves the updated app.js on next page reload (no
  restart needed). Owner sign-off 2026-12-14 — owner box checked in
  `GATE_daily-goal.md`.

- Scene word count → right panel (2026-12-14, follow-up): the scene/item word
  count moved out of the status bar into the right panel, between **Total Words**
  and **Daily Goal** — a third section, `renderSceneCount()` + `currentSceneStat()`,
  styled like the goal sections (line 1 label + tabular count, line 2 item title)
  but read-only: no target, no bar, no affordances. Live while typing (200ms debounce,
  "— unsaved" marker), the active scene's persisted count on corkboard, empty state on
  compile; status bar drops the count (save confirmation unchanged). QA on throwaway
  fixture (mount → type → save → corkboard → compile; light + dark). 196/196 unchanged.
  Real vault untouched.

- Book word total — pill moved to the right panel (2026-12-14, follow-up):
  the book section and the daily goal are now two visually identical sections in
  the right panel, book total above the daily goal — the topbar pill is gone. A
  single `renderGoalSection()` now drives both (line 1 label + target button or
  inline input; line 2 count + progress bar with honest `aria-valuenow`/`title`;
  hidden bar + `Set target` dashed button while unset; 409 stale-mtime notice +
  Reload from disk, in-flow under the section). The book section keeps its exact
  semantics: `total / target words` is gone — line 1 shows the target only, line 2
  shows the count; honest partial total when scenes are missing; Enter commits /
  Escape cancels / blank/0 clears; no separate button. `editWordTarget` /
  `PUT /api/project/word-target` / `wordTarget` manifest key unchanged — only the
  presentation moved. Browser QA on a throwaway fixture (light surfaces): unset
  state, set target (bar + 13% fill at 6,695 / 50,000 words), Escape cancel
  (pill keeps the committed value), live preview still works on the daily goal
  through the shared renderer (typed 9 words → "9 + 9 words"; book count unchanged),
  closing the editor clears the preview and discards nothing. The real vault was
  not touched (no `wordTarget` key; no QA text). 196/196 tests unchanged.
  Owner sign-off 2026-12-14 — owner confirmed the moved placement alongside the
  daily-goal gate; amendment in `GATE_book-total.md` records it.

- Owner gates SIGNED OFF 2026-12-13: the studio is declared complete modulo
  deferred work. Owner sign-off covers: A5–A7 write proof + the write-proof/UX
  spec gates + real-vault Phase 7 (`GATE.md`), edit-mode rail + add/remove flow
  (`GATE_panel-characters.md`), right-click menu + `<u>`/`~~` render confirm
  (`GATE_right-click-menu.md`), tag rendering confirm + deferred-items parked
  (`GATE_tags.md`) — every box checked in each gate file. Agent did NOT re-perform
  real-vault writes this session; the boxes record the owner's decision.

- Right panel — inline add/remove for characters in scene (2026-12-13): the
  characters-in-scene section of the right-hand panel now edits the frontmatter
  `characters:` block surgical-write-only. Server: `readCharactersBlock`
  (shared reader, absent/garbled/ok modes — the write path re-examines raw
  bytes and refuses garbled blocks on both add and remove) +
  `editCharactersList` (surgical line edits, line-ending preservation,
  byte-identical elsewhere; no-op → `changed: false`) + `writeNote` accepts
  `characters` (characters block edited first on the original frontmatter,
  scalar edits applied after) + `validateCharacterName`/`normalizeEntry` +
  `parseCharactersList` re-based on the shared reader. `PUT /api/note`
  accepts `characters: { add | remove }` (400 on unknown keys, add names not
  matching existing character notes, or no `characters:` keys; 409 stale
  mtime; 404 note missing). Frontend: in-scene affordance only when
  `activeScene()` is non-null — corkboard/editor/note views render it,
  compile view + corkboard-with-no-scene keep the honest empty state,
  missing scenes render the missing state, garbled blocks render a read-only
  note with no affordance. `+ Add character` opens an inline picker (rail
  add-prompt pattern) listing only existing character notes not already in
  the scene (case-insensitive) — no free text, no character creation, no
  reordering. Per-row × remove (missing rows removable, independently
  enabled, never a nav target, × stops propagation). Add inserts the block
  at the end of the frontmatter when the scene has none. 409 stale-mtime →
  inline notice with `Reload from disk` action, no silent overwrite, no
  partial writes; `refreshProject()` re-fetches the model (no restart).
  133/133 tests pass (unit + API integration incl. changed:true / 409 /
  400 path-escape / fixture diff / absent-block insert / CRLF / no-op).
  Browser QA on a temp fixture (never the real vault): add (existing block),
  absent-block insert (Lupine), remove (including a missing row), the
  missing-scene + garbled-block read-only states, note-view click-through,
  stale-mtime notice + reload + retry, compile-view empty state — 0 console
  errors on normal paths (409/404 only in negative tests). Owner review
  SIGNED OFF (2026-12-13): owner reviewed the add/remove flow live and was
  satisfied; owner review box in `GATE_panel-characters.md` checked.


- Right-hand panel owner review SIGNED OFF (2026-12-12): owner confirmed the
  panel renders the characters-in-scene section live and knows how to add
  characters (frontmatter `characters:` block list + server restart). Owner
  review box in `GATE_right-panel.md` checked; HANDOFF.md updated. Remaining
  open gates are unchanged (v0.1 write-proof/UX, v0.2 edit-mode rail,
  v0.4 right-click-menu, v0.5 tags, right-click-menu + right-panel edit
  affordance deferred).

- Default-server restart automation (2026-12-12): `scripts/restart-server.js`
  — one command restarts the default :4599 server. It finds the listener on
  the port, kills only a process whose command line is `node …/server/index.js`
  (browser tabs and anything else on the port are never touched), waits for it
  to exit (SIGTERM only, 5s cap, no SIGKILL), starts a fresh detached server
  (logs to /tmp/studio-server.log), and verifies `GET /api/project` returns a
  non-empty scenes list (10s cap). `DISCOVERY_restart-server.md` records the
  invariants. New project rule: restart the default server via this script —
  never by hand — at session end and at owner-gate time (CLAUDE.md, HANDOFF.md).
  Verified on scratch ports: SIGTERM→fresh→ready (4613) end to end; a
  non-studio listener on the port is refused with exit 1 and left alone.

- QA fixtures declaration-driven (2026-12-13): `scripts/qa-server.js` no longer
  carries a closed `TEMPLATES` map or static fixture files — `--fixture NAME`
  loads a small in-repo declaration from `scripts/fixtures/<name>.json`
  (`{ description?, files: [{ path, content }] }`, overwrite/create inside the
  fixture's project dir; paths validated to stay inside `Harbor's Edge/`;
  unknown top-level/file keys and malformed declarations fail loudly with
  cleanup of the throwaway fixture). `scripts/fixtures/tags.json` (migrated
  byte-identical from the old `tags/` static files) and `scripts/fixtures/panel.json`
  (new: Compass declares `characters: [Édna Ó Marlówe, Kit, Nobody]` —
  two resolvable + one unresolvable name — with Lupine left as the source
  vault's no-field scene). Verified end to end: `start --fixture` → real
  server serves the fixture (Compass resolves 2 + 1 missing; Lupine `[]`),
  `stop` stops the recorded PID, unknown/malformed fixtures fail with exit 2.
  Pre-existing `/tmp` fixture dirs from the tags session left untouched.

- Right-hand panel (2026-12-13, read-only): the aside panel (D1–D8, spec approved
  2026-12-13) renders in all four views, tracks the active scene (view-driven:
  editor → scenePath, note → notePath, corkboard → binder path, compile →
  empty state), and never writes the vault. Server: `readNote` returns the raw
  `frontmatterText`; `project.js` gains `parseCharactersList` (surgical
  block-list reader — absent/scalar/inline/non-block shapes → `[]`) +
  `resolveCharacterEntry` (basename, case-insensitive, first match, `.md`
  tolerated, missing → `{ title, missing: true }`); `sceneModel` gains resolved
  `characters: [...]`; `buildProject` resolves the list before scenes (missing
  scene files → `characters: []`). Frontend: third `<aside class="panel">` in
  `.layout` (300px, ≤900px stack `binder 40vh / stage flex / panel 30vh`,
  `.panel` + `.panel-section`/`-list`/`-row`/`-missing-tag` styles);
  `renderPanel()` + `activeScene()`; empty states are honest ("Open a scene to
  see who is in it." / "No characters recorded for this scene yet."); rows
  click → read-only note view; missing rows are disabled + tagged "missing".
  No studio-side `characters:` editing in v1 — add/remove is a later ticket.
  QA (temp fixture, port 50145): desktop screenshots of the editor view
  (Compass → Édna/Kit/Nobody + MISSING tag) and corkboard with Compass active;
  mobile (700px) stack; compile view honest empty state; note view of a scene
  via wikilink (Lupine); binder→editor→corkboard re-render; panel re-render on
  navigation; console: 0 errors. 116/116 tests pass. Owner review SIGNED OFF
  2026-12-12 (see GATE_right-panel.md).

- Session-review fixes (2026-12-13, owner-approved): CLAUDE.md gains a
  "Browser QA" section (load/follow the browser-qa skill, describe before
  first call, tool-specific requirements, snapshot discipline, file-based
  results, PID/port-only teardown, verify real state) and a "Read scope"
  section (no full-file re-reads after compaction); the global
  `~/.pi/skills/browser-qa/SKILL.md` drops its stale project-specific
  block (NEON SIEGE / RUSTHAVEN / port 5180) and stays project-neutral.

- QA tooling (2026-12-13): `scripts/qa-server.js` (`start` / `status` /
  `stop`) — fresh throwaway fixture in /tmp from the vault's Harbor's Edge/
  (never the real vault), spawns the real server on VAULT/PORT (default 4612,
  `--port`), polls `/api/project` for 200, writes a meta file with pid/port/
  fixture/rm-flag, stops only the recorded PID after `SIGTERM`, cleans stale
  meta, never touches the default :4599 server or anything else. Fixtures are
  kept by default after stop (owner-reviewable); `--rm` removes them.
  `scripts/fixtures/tags/` — the two invented v0.5 tag-fixture files
  (`Compass.md`, `Tags Fixture.md`); `--template tags` copies them into the
  fresh fixture (overwrite Compass.md, add Tags Fixture.md). No per-feature
  generators — add a template per feature if that grows. `npm run check` —
  `npm test` + `node --check web/markdown.js` (exit 0; 104/104).

- Obsidian-style tags (v0.5): `#tag` chips now render in the read-only
  views (note view + compile view — both come through `renderMarkdown`).
  `web/markdown.js` gains `isTagChar(ch)` + `tagPass(s)` — a manual
  left-to-right scanner (not a regex), placed last in `inline()` after the
  escape/wiki-link/`<u>`/strikethrough/bold/italic steps. OFM §7.6 exact
  rules: tag = `#` + ≥1 tag char (Unicode letters/marks/numbers, `_`, `-`,
  `/`, non-ASCII symbols) with ≥1 non-digit; runs to the first non-tag
  char; opens at inline start, after whitespace, after a just-emitted tag,
  or after `>` of an emitted wrapper (`<u>`/`<del>`/`<strong>`/`<em>` — the
  one deliberate extension beyond OFM). `abc#def` and `#1984` are literals;
  `#Bob#Alice` is two chips; `#notheading` stays a paragraph; `/` is a
  hierarchy separator (one chip); case preserved. `<span class="tag"
  data-tag="<name>">#<name></span>` — no href, no pointer, no click handler.
  Fenced code blocks never reach `inline()`; tags inside wiki links never
  fire (anchor markup masked inside the scan); emphasis/strikethrough/
  underline compose (`~~#tag~~` → `<del><span class="tag"…>` etc.).
  `web/style.css` gains one rule, `.manuscript .tag` — small accent-colored
  pill on `--surface-2` with a hairline border, both light and dark. No
  editor changes, no `data-tag` handling, no storage/index — `data-tag` is
  inert metadata for the deferred `TICKET-tag-interaction.md`. 19 new unit
  tests in `test/markdown.test.js`; 104/104 tests pass; browser QA against a
  temp fixture (`/tmp/studio-fixture-tags`) — compile view 19 chips (h2/li/
  blockquote compositions verified), note view 8 chips via a `[[Tags Fixture]]`
  wikilink click; light/dark both render; console clean. Owner review SIGNED
  OFF 2026-12-13: owner reviewed the chips, confirmed the rendering matches
  Obsidian, and confirmed the deferred items (tag interaction, index/collection)
  are parked (owner's message of 2026-12-13); owner review boxes in
  `GATE_tags.md` checked.

- Right-click text menu (v0.4): right-click in the editor opens a transient
  menu with four Markdown formatting toggles — Bold `**`, Italic `*`,
  Underline `<u>`, Strikethrough `~~` — plus **Add to dictionary** and
  **Remove from dictionary**. `web/format.js` is the pure logic module
  (`toggleWrap`, `isWrapped`, `tokenAt`) — raw-edge toggle semantics (a
  selection wrapped in a different marker is not parsed; toggling another
  marker removes the outer pair exactly as it appears and inserts the new
  one), one source of truth for the ✓ marker. `web/editor.js` exposes
  `getSelectionInfo()` (selection state + target word — selected text
  whitespace-collapsed, else the token to the left of a boundary caret) and
  `wrapSelection()` (one dispatch, one undo step, no key event so the
  autocorrect handler never fires). `web/app.js` owns the popover: shell
  chrome (`role="menu"`, built per open, destroyed on close), ✓ marker at
  open time, disabled-not-hidden items, add-spelling prompt with inline
  validation (Enter=Add, Escape=Cancel, maxLength 80), duplicate adds show
  "Already in dictionary." and close, exact-consequence remove confirm.
  Menu reuses the same `story-studio.dictionary` key and the same
  `loadDictionary`/`saveDictionary`/`renderDictionary` path as the rail.
  `web/markdown.js` gains the `<u>` unescape (before the wiki-link
  placeholder pass) and `~~` strikethrough with wiki-link placeholder
  protection — the only renderer change. No keyboard shortcuts, no
  arrow-key navigation, no rail re-home, no autocorrect/paste/save/guard
  changes. 85/85 tests pass (16 format + 8 markdown new); bundle rebuilt.
  Owner review SIGNED OFF 2026-12-13: owner reviewed the menu behavior live and
  confirmed the `<u>` + `~~` tags render in the note view, compile view, and
  Obsidian (owner's message of 2026-12-13); owner review boxes in
  `GATE_right-click-menu.md` checked.

- Dictionary autocorrect (v0.3): the editor now live-fires corrections as the
  owner types. `web/editor.js` (rewrite) mounts a thin shell over CodeMirror
  and, on any boundary character (Space, Enter, punctuation, brackets, quotes,
  emphasis, apostrophes, hyphens — any non-letter/number key) while enabled,
  reads the session-scoped dictionary via a getter, matches the word run
  before the caret via `matchAt`, and dispatches one transaction replacing
  the matched range with the entry's canonical spelling + the boundary
  character (or `spelling + '\n'` for Enter). Modifier keys and IME input
  are ignored; the correction is a no-op when the raw matched text already
  equals the spelling (D8). An "Autocorrect" checkbox in the editor toolbar
  toggles firing on/off (default on, session-scoped — never persisted); the
  editor never re-inits on toggle. `web/app.js` wires the toolbar toggle and
  the localStorage-backed `state.dictionary`. `web/style.css` adds
  `.autocorrect-toggle`. Bundle rebuilt (`web/bundle.js`, gitignored). 61/61
  tests pass.

- Dictionary rail UI + persistence: `web/index.html` gains a Dictionary
  section in the binder; `web/app.js` gains `loadDictionary()` (normalized,
  deduped, corrupt-safe read of `story-studio.dictionary`),
  `saveDictionary()` (try/catch — private mode keeps entries in memory),
  `renderDictionary()` (one row per entry, typed → em-arrow → spelling +
  remove ×), inline typed+spelling add prompt (Enter=Add, Escape=Cancel,
  inline duplicate/validation errors), exact-consequence remove via
  `window.confirm`, and a vault-scan import button seeded via `seedEntries`.
  Entries persist under one localStorage key; never written to the vault.

### Fixed

- Unsaved-changes guard: `state.dirty` is no longer cleared before a remove
  is attempted. Refused deletes (stale-mtime 409, network error) and
  successful deletes of a *different* open item keep the editor open with
  its text, preserving the dirty flag so the existing
  `confirmDiscardIfDirty()` guard asks before discarding. Only the success
  path where the open item is the one being deleted clears the flag (the
  user confirmed the discard and the editor is destroyed).

- Rail delete → re-add same name: the client now refreshes the project
  model before deleting and retries once on a stale-mtime (409) refusal, so
  a manifest that changed since page load (Obsidian sync, manual edit) no
  longer makes the delete fail and leaves the item unable to be re-added.
  Server-side mtime guard unchanged. Added a delete → re-add same-name
  round-trip test (34/34 pass).

## [0.2.0] — 2026-12-10

### Added

- Server: surgical scenes-list append/remove (manifest bytes preserved
  exactly), `sanitizeTitle` (1–80 chars, no `/\:*?"<>|` or control chars, no
  trailing dot), item creation (`createItem`) and deletion (`deleteItem`)
  with manifest-mtime-guarded scene deletion (preflight refusal BEFORE any
  deletion), `writeNewFile` (exclusive `wx` creation), `removeFile`,
  `writeTextAtomic` (shared atomic-write primitive with mtime guard and
  no-op detection).
- API: `POST /api/item` (scene/character/plot creation) and
  `DELETE /api/item?path=` (mtime-guarded for scenes); `GET /api/project`
  now carries `manifestMtimeMs`.
- Frontend: rail click opens kind-aware edit mode for scenes, the plot note,
  and characters — not the read-only note view. Scene editors still show
  Synopsis + Status; plot/character editors show body only. Active rail
  highlight for any section kind. Inline per-section "+ Add" prompts
  (no modals): Enter=Add, Escape/blank=Cancel. Per-item remove buttons with
  exact-consequence confirmation. Empty-state rail rows with add
  affordances. Removed-open-item handling (corkboard shown, editor closed).
- Tests: `test/items.test.js` (15) — title sanitizer, scenes-list surgery,
  create/delete (honest-missing, stale-mtime refusal, conflicts), API
  round-trip. 33/33 pass (18 v0.1 + 15 v0.2).
- Docs: ARCHITECTURE.md and DISCOVERY_vault.md rewritten for the v0.2 seams;
  HANDOFF.md/CHANGELOG.md/GATE_rail-editing.md updated; CLAUDE.md kept current.

### Notes

- Scene add order: manifest first, then file. Scene remove order: file first,
  then manifest entry (owner-confirmed). Manifest-entry removal failure
  surfaces as a partial success with an honest warning.
- The real vault is never touched by tests; QA runs against a temp copy.
- Owner-review gates (edit-mode rail, add/remove flow) — edit-mode rail
  signed off 2026-12-13; add/remove flow signed off 2026-12-13.

## [0.1.0] — 2026-12-10

### Added

- Server: `vault.js` (surgical note read/edit/write, byte-identical round-trip,
  atomic temp+fsync+rename, mtime optimistic lock, path guard), `project.js`
  (manifest parse, project model, compile), `index.js` (static serving + JSON
  API: `GET /api/project`, `GET /api/note`, `PUT /api/note`,
  `GET /api/manuscript`).
- Frontend: binder sidebar (scenes in manifest order + plot/characters),
  corkboard cards (synopsis or prose excerpt, status, word count, missing
  file marker), CodeMirror editor (live word count, synopsis/status save,
  stale-mtime notice + Reload, no-op save detection, dirty-guard with discard
  confirmation, unsaved-changes status marker), note view (rendered Markdown
  with clickable wiki links), compile view (all scene bodies in binder order).
- Keyboard: Alt+1 / Alt+2 / Alt+3 switch views, Escape returns to corkboard
  (ignored while focus is inside a field or the editor).
- Tests: `test/vault.test.js` (16), `test/api.test.js` (2) — `node --test`
  against temp fixture copies of Harbor's Edge.
- Docs: README, CLAUDE, ARCHITECTURE, CHANGELOG, DISCOVERY_vault, HANDOFF.

### Notes

- Write guarantee owner-reviewed 2026-12-13 (A5–A7 + Phase 7; studio may
  write to the real vault — see `GATE.md`).
- Editor is bundled by esbuild into `web/bundle.js` (gitignored).
- No AI coach, no plugins, no multiplayer, no other projects, no DOCX/EPUB
  export, no scene reordering, no snapshots.
