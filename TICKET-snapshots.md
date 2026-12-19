# TICKET: Snapshots (create, list, browse, restore)

Status: **done** — built, verified, and owner-signed off 2026-12-15 (`GATE_snapshots.md` all boxes checked).
Companion gate: `GATE_snapshots.md` (live owner review of the built flow is a gate box here).
Restore is a new write path of the same guarantee class as scene
create/delete/reorder — owner sign-off required (see gate).

Scope: server (new `server/snapshots.js` module — or extended
`server/project.js` if it does not genuinely hide behind a seam),
`server/index.js` routes, `web/api.js` client, `web/app.js` snapshot surface,
`web/index.html` + `web/style.css` for the section and its buttons. New
storage root lives inside the vault (a dotfolder in the project dir) — see Q2.

## Context

There is no way to capture the current draft. Writes are guarded against a
stale mtime, but an accepted write is still irreversible from the studio: an
aspiring writer revising a scene during a long session has no "put it back"
checkpoint. This is F2 from the writer-facing gaps analysis (2026-12-13).

## Problem

No draft history or checkpoints. Every reference platform offers this in some
form (Scrivener snapshots, Word track changes, Notion page history) — for an
aspiring writer it is the difference between "I might try a scary edit and
recover" and "I will never try a scary edit."

## Expected behavior

- **Create** — a "Snapshot" affordance in the right-hand panel (or compile
  view; default: panel, same home as characters list). Prompts for an
  optional note (short free text). Creates one snapshot file per action.
- **List** — a Snapshots section showing each snapshot: created timestamp,
  word count, scene count, optional note. Read-only.
- **Browse** — clicking a snapshot opens a read-only view of the payload
  manuscript (scene bodies re-rendered as markdown, same renderer as the
  compile view). No editor, no buttons.
- **Restore** — per-scene by default (owner decision, 2026-12-13): each scene
  in the browsed snapshot view gets its own "Restore this scene" action; a
  snapshot-level "Restore all" also exists. Either is confirmed in a browser
  dialog before any write. Per-scene mtime preflight against the
  client-reported current scene mtimes (GET /api/project) — refuses with 409
  if any scene it would touch has changed on disk since load; all-or-nothing
  per operation: no partial restore. A per-scene restore guards and writes
  only that scene; a "Restore all" guards every scene in the snapshot. On
  success, the restored project re-renders (cards, rail, manuscript if open).

Storage (Q2, owner to confirm at review):

- One file per snapshot inside the vault's project dir under `.snapshots/`
  (a dotfolder Obsidian does not show and the link index already skips) —
  recommended. The repo already guarantees other files in this directory are
  not reachable by the studio except through vault.js; keep snapshots inside
  that boundary.
- Snapshot file format: a human-readable header (project name, created
  timestamp, scene count, word count, optional note) + a fenced base64
  payload block carrying JSON `[{ title, path, body }]` in manifest order.
  The payload makes the snapshot byte-exact for restore; the header makes it
  human-readable and lets the list show metadata without decoding.
- Exclusive creation (`wx`), never an overwrite; a crashed create never leaves
  a half-written snapshot.

## Server contract (build-time, recommended)

- Module: new `server/snapshots.js` (own file — one concept, one module),
  peer of `project.js`; filesystem only via `vault.js` (the fs boundary is
  unchanged — no code outside `vault.js` touches the disk).
- `POST /api/snapshots` — body `{ note?: string }`. Creates the snapshot file.
  Returns `{ ok, path, createdAt, words, scenes }`. Collision (same second,
  same name) → 409-ish honest refusal with message; never overwrite.
- `GET /api/snapshots` — returns `{ snapshots: [{ path, createdAt, words, scenes, note? }] }`,
  sorted by creation time. Never returns the payload.
- `GET /api/snapshots/<rel>` — returns `{ ok, header, manuscript }` for the
  selected snapshot; `manuscript` is the decoded payload re-rendered as
  markdown text (same shape as GET /api/manuscript). Path guarded
  (resolveSafePath; only `.snapshots/*.md`).
- `POST /api/snapshots/restore` — body `{ path, sceneMtimes: { [relPath]: mtimeMs }, scenes?: string[] }`.
  Validates `path` (guarded, inside `.snapshots/`, decodable). If `scenes` is
  present, the restore is limited to those scene paths; otherwise it restores
  every scene in the snapshot. Preflight: refuses with 409 `stale-mtime` if any
  scene in scope has a current mtime ≠ the client-sent expected value (client
  passes mtimes from the last GET /api/project). No writes on stale. On a clean
  preflight, writes each in-scope scene body atomically (temp+fsync+rename,
  per-file, via vault.js — same guarantee class as every other write). Returns
  `{ ok, restored: [titles] }`; a per-file write failure → honest
  partial-success response with a warning (same pattern as deleteItem).

## Out of scope

- Delete / rename / edit / duplicate snapshots — follow-up tickets.
- Auto-snapshot on every write or on a schedule — owner decision; deferred.
- Snapshots of auxiliary notes (characters, plot, dictionary) — deferred;
  manuscript scenes only.
- A sidecar storage root outside the vault (e.g. ~/Library/...) —
  **rejected 2026-12-13** (owner decision Q2): the in-vault dotfolder stands.
- Old-format compatibility — no migration; snapshots are byte-identical on
  create and byte-verified on restore.

## Acceptance criteria (for the future session)

- [x] Create: one snapshot file per action, exclusive (`wx`), never an
      overwrite; exclusive failure is honest, not silent.
- [x] List: metadata only (timestamp, words, scenes, note); sorted; no payload
      crosses the API except on browse/restore.
- [x] Browse: restores the manuscript to a read-only view using the same
      renderer as the compile view; no editor or buttons.
- [x] Restore — per-scene: confirmed flow; mtime preflight for that scene only;
      409 refuses with zero writes; the restored body is byte-identical to the
      payload (verified by diff); reload after restore shows the restored scene.
- [x] Restore — whole-book: same guarantees across every scene in the snapshot.
- [x] Every route guarded by the existing resolveSafePath boundary; restore
      and browse never touch a path outside `.snapshots/`.
- [x] Tests: create/list/browse/restore unit tests + API round-trip against a
      temp fixture (never the real vault); byte-exact restore verified by
      diff.
- [x] Light + dark verified in the browser (snapshot section + buttons).

## Decisions (owner, 2026-12-13 — live review still pending)

- Q1 — **per-scene restore** (owner 2026-12-13): per-scene restore is in scope,
  alongside whole-book. (Whole-book = restore every scene in scope.)
- Q2 — **in-vault dotfolder** `.snapshots/` (owner 2026-12-13): the in-vault
  dotfolder stands; no sidecar directory.
- Q3 — **unresolved** (owner 2026-12-13): default is a confirm dialog with
  scene list; the owner will tweak the shape after the build. Recorded in the
  gate as such; not blocking the spec.
- Q4 — **yes** (owner 2026-12-13): snapshots capture the last saved
  manuscript, not in-flight editor buffer edits. The owner's direction to
  auto-save documents on change like Obsidian is **deferred** by the owner
  2026-12-13 — not part of F1–F3; the explicit-save flow and unsaved-changes
  guard stand; snapshots keep capturing last-saved state. Recorded in the gate
  and in HANDOFF.

## Constraints / design notes for the future session

- Restore is a new write path of the same guarantee class as scene
  create/delete/reorder — atomic per-file writes, mtime preflight before any
  write, exact byte-identical preservation of untouched parts. Reuse the
  existing `writeTextAtomic` + `resolveSafePath` primitives — do not invent a
  second write path.
- All filesystem access goes through `vault.js` (fs boundary unchanged).
- Snapshots capture the last saved manuscript — do not snapshot editor buffer
  state; the editor must save first (consistent with the unsaved-changes
  guard).
- Snapshots are a feature with NO recurring write path beyond explicit
  create/restore — never from renders, auto-saves, or timers.
- Light + dark screenshots of the new section; no changes to the editor,
  binder, corkboard geometry; panel gets one new section.

## Notes / gotchas

- `markdownBasenames`/`buildLinkIndex` already skip dot-entries and any
  directory named `Snapshots` (see `server/project.js` ~line 340) — keep the
  snapshot dir named `.snapshots` (dot) so new files are invisible to both
  Obsidian and the studio's link index; do not name it `Snapshots` (exact
  capitalization matters for the link-index skip).
- The payload is JSON of `{title, path, body}` in manifest order; body bytes
  are exactly what `readNote(absPath).body` returns — restore must not re-
  serialize or trim. Byte-exactness is verified by diff against the pre-restore
  payload, not by re-reading the file after the write.
- Base64 payload in a fenced block with strict anchors (`<!-- story-studio:payload -->`
  … `<!-- /story-studio:payload -->`) — a tolerance for partial/garbled payloads
  should be an honest refusal, never a best-effort parse.
- Exposed paths are project-relative (`.snapshots/<name>.md`); resolve and
  guard before reading or restoring — never construct absolute paths from
  client input.
- The restore flow must disable the button while a restore is in flight and
  keep the confirm dialog modal-like (pointer-only, same menu idiom as the
  existing menus).
