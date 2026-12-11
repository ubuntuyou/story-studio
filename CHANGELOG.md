# Changelog

All notable changes to Story Studio are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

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
- Owner-review gates (edit-mode rail, add/remove flow) stay open.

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
  against temp fixture copies of Winter's Fire.
- Docs: README, CLAUDE, ARCHITECTURE, CHANGELOG, DISCOVERY_vault, HANDOFF.

### Notes

- Write guarantee is not yet owner-reviewed (A5–A7).
- Editor is bundled by esbuild into `web/bundle.js` (gitignored).
- No AI coach, no plugins, no multiplayer, no other projects, no DOCX/EPUB
  export, no scene reordering, no snapshots.
