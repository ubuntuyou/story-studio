# TICKET: Right panel — inline add/remove for characters in scene

Status: approved 2026-12-13 — spec signed off. Built 2026-12-13
(tests + browser QA on a temp fixture); owner signed off 2026-12-13
(`GATE_panel-characters.md` all boxes checked).

Scope: frontend (`web/app.js` + `web/api.js`), server (`server/vault.js` +
the `PUT /api/note` write path). No editor, rail, manifest, compile-view, or
read-side changes. No new dependency.

## Context

v0.6 shipped the right-hand panel (`GATE_right-panel.md`) with the
characters-in-scene section **read-only**: the panel renders the active
scene's `characters:` block list (resolved against the character notes) and
the owner maintains the list in Obsidian, then reloads. That was an explicit
owner decision — inline add/remove is a later ticket, and the panel's design
was kept clean so this can slot in without redesign (rows are focusable
buttons; the panel is render-only today, with `refreshProject()` re-rendering
it).

## Problem

- Adding a character to a scene means leaving the studio: edit the
  frontmatter in Obsidian, then reload — the panel shows the list but cannot
  change it.
- A stale/missing entry — the failure mode the panel *surfaces* with a
  "missing" marker — can only be fixed outside the studio.

## Expected behavior

Add —

- When a scene is active, the section footer gains a "+ Add character"
  affordance. It opens an **inline picker** (the rail's add-prompt pattern,
  not a modal) listing existing character notes (`state.project.characters`)
  not already in the scene.
- Picking a name appends it to the scene's `characters:` block list —
  surgical write, no other bytes touched — and the section re-renders with
  the new row plus a status line confirming the add.
- A scene with **no `characters:` block** still works: the add inserts a new
  block at the end of the frontmatter (before the delimiter/body), preserving
  every other frontmatter byte and the body exactly.
- The picker never offers a name already in the scene (case-insensitive
  match on the raw entry text, the same semantics as the read path). No
  free-text add, no character creation — the rail owns that.
- A missing scene (`scene.missing`) has no file to edit: the section shows
  the missing state and neither affordance appears.

Remove —

- Every row carries a × affordance (the rail's `remove-btn` pattern).
  Clicking × removes that entry from the list — surgical write, remaining
  entries byte-preserved — then re-renders with a status line.
- Missing rows are removable; removing a stale entry is the fix for a
  missing marker. Removing never deletes the character note (the rail's
  delete owns that).
- Row click still opens the read-only note view (unchanged); the × stops
  propagation and is never a navigation target.
- Supported-shape discipline: the block must be either absent or
  line-parseable (`characters:` line + indented `- <name>` entries). Absent
  → insert a new block (the friendly path). Garbled (scalar, inline list,
  odd nesting) → refuse honestly and leave the file in Obsidian's hands;
  the picker must not offer writes against a scene whose block it cannot
  parse, and remove must not guess either. The read path deliberately
  returns `characters: []` for unsupported shapes, so the *write* path
  must re-examine the raw bytes rather than trusting the model's list.

Safety —

- Same write contract as every other studio write: surgical region edits
  only, atomic temp+fsync+rename, exact-match mtime guard (409 → notice +
  reload, never a blind overwrite), no-op content → `changed: false`.
- The write path must never re-serialize or round-trip frontmatter through a
  YAML parser (the scalar parser refuses block lists by design). Only the
  `characters:` block's bytes change.
- After a write, `refreshProject()` re-fetches the model — no server
  restart, no reload of the page.
- Line endings: preserve the file's dominant line ending byte-for-byte
  (see Notes / gotchas).

UI —

- All four views render the panel, but the affordances render only when
  `activeScene()` is non-null. Compile view (and corkboard with no active
  scene) keeps the honest empty state, unchanged.
- No modal confirmation on remove: this is a surgical list edit, the same
  class as the synopsis/status save — not the rail's file delete. A
  stale-mtime or write failure shows the same notice + reload pattern the
  note view uses.

## Server contract (recommended, build-time)

- New surgical helper in `server/vault.js` next to `editFrontmatter`:
  `editCharactersList(fmText, { add?, remove? })`. Reuse the
  `parseCharactersList` line-finding pattern (`/^\s*characters:\s*$/`,
  indented `- ` entries) — extract the shared reader rather than duplicating
  it, and never the scalar parser.
- Wire through the existing `PUT /api/note` (add `characters: { add, remove }`
  alongside body/synopsis/status + `mtime`) — one write path, one mtime
  guard, one stale-409 pattern. A narrow dedicated endpoint is the
  alternative if wiring gets awkward; decide at build time.
- `web/api.js` gains a `setSceneCharacters(path, { add, remove }, mtimeMs)`
  wrapper. `project.js` and the scene model are unchanged (the resolved
  list is already in the model; `scene.mtimeMs` is the mtime source).

## Tests (must pass before owner review)

- Unit: `editCharactersList` — add into absent block, add with existing
  block (order preserved, existing bytes untouched), remove middle/first/
  last, missing-row remove, absent/garbled block refusal, no-op (name
  already present → `changed: false`), untouched frontmatter keys
  byte-identical.
- Integration: `PUT /api/note` with a `characters` payload — 200 +
  `changed: true`, 409 on stale mtime, 400 on path escape, fixture bytes
  diffed after the write.
- Browser QA: a temp fixture (extend `scripts/fixtures/panel.json` or add
  `panel-edit.json`) — add and remove on Portent (which carries the missing
  `Nobody` entry), verify note bytes, 0 console errors, never the real
  vault.

## Acceptance criteria (for the future session)

- [x] Add via inline picker, existing characters only; order preserved;
      absent-block insert works; no re-serialization (fixture diffed).
- [x] Remove per row; remaining bytes byte-preserved; missing rows removable.
- [x] mtime guard: stale write → 409 + UI notice, no silent overwrite.
- [x] Row click still opens the read-only note view; × is never a nav target.
- [x] Affordances hidden when no scene is active or the scene file is missing.
- [x] Picker excludes already-listed names (case-insensitive).
- [x] No character creation, no deletion, no reordering, no name-scan hints.
- [x] Unit + integration tests pass; browser QA on a temp fixture.
- [x] No server restart required after a write.

## Out of scope

- Creating or deleting character notes (the rail owns that).
- Reordering scenes, reordering the list, free-text add, name-scan
  "hint" affordances (v0.6 explicitly deferred these).
- Editor-side characters editing, frontmatter editing in the panel.
- Tag index/collection (its home is this panel — `TICKET-tag-interaction.md`;
  this ticket must not design that).

## Constraints / design notes for the future session

- The characters write is a **new write path**. It needs the same
  non-destructive guarantees as the existing write path (atomic, mtime-
  guarded, surgical) and its own owner-review gate at build time
  (`GATE_panel-characters.md` from this spec) — the open A5–A7 write-proof
  items in `GATE_story-studio.md` are the precedent for that guarantee class.
- The v0.6 panel owner review (2026-12-13) covered the **read-only** build
  only; this feature needs a fresh owner review.
- QA fixtures are declaration-driven (`scripts/fixtures/*.json`); the
  current `panel` fixture already carries a missing entry (`Nobody`) — reuse
  it for the remove-stale path. Never QA against the real vault.
- The vault is edited by Obsidian in parallel; writes will collide. The mtime
  guard is the only honest mechanism — do not add a polling/"reload on
  write" path.
- `scene.mtimeMs` (already in the scene model) is the mtime source; a scene
  with a missing file has `mtimeMs: null` and must hide the affordance.

## Notes / gotchas

- `joinNote` (`server/vault.js`) re-joins frontmatter with `\n` even for
  CRLF files; do not route the characters write through it in a way that
  silently rewrites line endings of an untouched file. Preserve the file's
  dominant line ending byte-for-byte and never touch the body.
- The read path is line-oriented and splits on `/\r?\n/`, so a CRLF file
  parses fine; the write path must be equally line-preserving.
- Missing rows render disabled buttons with a "missing" tag — the × must
  sit outside the disabled row or be independently enabled, or it is
  unclickable by construction.
- The panel's `state.removing` / `confirmRemove` pattern in `web/app.js`
  is the closest existing precedent for the remove flow — mirror its
  failure handling (status line + recoverable UI), not its modal dialog.
