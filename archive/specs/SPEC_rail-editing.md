> **Archived historical spec (2026-12-13).** The durable decisions and
> behavior from this spec live in `ARCHITECTURE.md` (product decisions +
> per-version sections). Treat this file as history, not current state.

# SPEC: Rail editing and item management (v0.2)

Status: APPROVED 2026-12-10 (owner). Built in a fresh session.

Builds on the v0.1.0 app (`SPEC_story-studio.md`, unchanged as a spec). This
spec adds two things: **edit mode for every rail item** and **add/remove
items** from the three binder sections.

## Terms

- **Rail**: the left sidebar. Its sections are Scene, Plot, Characters.
- **Seed template**: the file content written when a new item is created.
- **Deletion**: remove the file (or only the manifest entry, when missing) plus
  a manifest/project change. Always confirmed by the owner.

## Scope

### Phase A — Rail click goes into edit mode (all sections)

1. Every rail item (scene, plot note, character) opens the **editor**, not the
   read-only note view.
2. The editor is one surface, kind-aware by path:
   - Scene (`Beats/<Title>.md`): body editor + **Synopsis** + **Status** fields
     (unchanged from v0.1 save semantics).
   - Plot note (`Plot/Winter's Fire.md`) and character note
     (`Characters/**`): body editor only — no synopsis/status fields. Word
     count, Save, stale-mtime handling, unsaved-changes guard, and the dirty
     status marker all carry over unchanged.
3. The editor keeps section-specific wording where it is section-specific (the
   status line reads `Scene:` / `Plot:` / `Character:`).
4. The active rail item is highlighted for any section (today scenes only).
5. Wikilink clicks keep opening the **read-only note view** — that is the
   quick-read path and it stays read-only. Rail click is the edit path.
6. The existing corkboard "Open in editor" button keeps opening scenes.

### Phase B — Add / remove items

1. Each section gets an **"+ Add"** affordance.
   - Scenes and characters: clicking **+ Add** opens an inline title prompt
     inside the rail (no modals): an input with "Add"/"Cancel".
     - Enter in the input = Add. Escape/blank = Cancel.
     - **Title rules**: required, 1–80 chars, no `/\:*?"<>|` or control
       characters, no trailing space/dot, whitespace collapsed. Rejected with
       a rail-level error notice.
   - Plot: fixed name, no prompt. Clicking **+ Add** recreates
     `Plot/Winter's Fire.md` with the seed template.
2. Each rail item gets a **remove** button (small `×`, labelled
   `Remove <title>`, always focusable). It asks for a confirmation showing the
   exact consequence before anything is deleted.
3. **Scene** (`Beats/<Title>.md`):
   - Create: file with the seed template; **append** `- <Title>` at the **end**
     of `longform.scenes` in the manifest (surgical list edit — every other
     byte unchanged, mtime-guarded like any note write). No arbitrary
     position; reordering stays out of scope.
     - Seed template: frontmatter `cssclasses: [indent]` + `tags: [Beats]`, one
       blank line, then the `[[Winter's Fire]]` title marker, then an empty body.
     - On success the editor opens the new scene immediately.
   - Remove: confirm first → delete the file (if it exists) → remove `- <Title>`
     from the manifest (mtime-guarded). Missing file: skip the delete and
     report it; the manifest entry is still removed.
   - Duplicate title (anywhere in the manifest or in `Beats/`) → conflict,
     nothing created.
4. **Plot** (one note, fixed name — owner confirmed 2026-12-10): the Plot section keeps a
   single note — `Plot/Winter's Fire.md`. Not generalized.
   - Add: the section shows a muted empty state when the note is absent.
     **+ Add** recreates `Plot/Winter's Fire.md` with a seed frontmatter
     (`tags: [Plot]`) and a blank body.
   - Remove: confirm → delete the file. The section shows a muted empty state
     ("No plot note") and the **+ Add** affordance appears. No manifest
     involvement.
5. **Characters** (`Characters/`): the section keeps the existing recursive walk
   (subfolders included), sorted by title.
   - Create: new `Characters/<Title>.md` with blank body (no frontmatter
     seed — characters currently carry none).
   - Remove: confirm → delete the file. No manifest involvement.
6. After every add/remove, the project model is refreshed and the rail,
   corkboard, and compile view re-render. If the removed item was open in the
   editor, the editor is destroyed and the corkboard is shown.
7. **Deletion order for scenes** — owner confirmed 2026-12-10: file first,
   then the manifest entry. If the manifest edit fails after the file is deleted,
   report honestly: "File deleted; the scene is still in the manifest — the
   binder marks it missing until you remove it."
8. The binder shows a "missing" marker (existing behavior) for scenes whose
   files are absent — this is the honest failure state after a partial removal.

### API additions

- `POST /api/item` — body `{ kind: "scene"|"plot"|"character", title }`.
  Creates the file (and the manifest entry for scenes). Returns
  `{ ok: true, path, title }` or 400 (invalid title) / 409 (conflict —
  duplicate title in the section).
  - For the plot kind, `title` is ignored — the fixed name is used.
- `DELETE /api/item?path=<rel>` — body `{ expectedMtimeMs? }` (manifest mtime
  for scenes — the server refuses with 409 on mismatch, mirroring note saves).
  Returns `{ ok: true, removedFile: bool, removedManifestEntry: bool }`.
- `GET /api/project` response gains `manifestMtimeMs` (the file the client
  would send back for the mtime guard).
- The `plot` shape stays as-is: `{ path, title } | null` (one note, single
  model, no array).

### Frontend changes

- One `openNoteInEditor(path)` path for scene/plot/character rail clicks;
  kind derived from the path. The existing `renderEditor` becomes the
  generic note editor; scene-only fields render when kind === "scene".
- Rail item rows rebuilt by data from `buildProject` — existing render code
  extends to the `×` remove button and, per section, an **+ Add** affordance:
  - Scene / Characters: inline title input (Enter = add, Escape/blank = cancel).
  - Plot: a simple button, no input (fixed name).
- Remove buttons use a `window.confirm` (consistent with the existing
  unsaved-changes guard) showing the exact consequence.
- Empty states: a section with no items shows a small muted "empty" line
  instead of a blank gap.
- Status bar: after add/remove, state the outcome, e.g.
  `Scene added — Portent.` / `Character removed — Ulf.` / `Plot note created.`
- After a scene create/delete, the corkboard and rail re-render; the compile
  view re-renders on open (existing behavior).

### Out of scope (explicit)

- No reordering. New scenes append to the end of `longform.scenes`; the binder
  keeps manifest order. Reorder remains deferred.
- No undo, no snapshots, no file history.
- No editing of plot/character frontmatter (body only; frontmatter passes
  through byte-identically on save).
- No multiple plot notes (single plot note — owner confirmed 2026-12-10).
- No subfolder picker for characters (new characters land in `Characters/`).
- No manifest migration or field changes beyond the scenes-list append/remove.
- No multi-project, no attachments, no AI, no vault-wide search/browse.
- No deletion of the project itself.

### Verification

- Unit tests: surgical manifest append/remove with every other byte preserved
  (append + remove + missing entry cases); title sanitization; duplicate
  rejection; create/delete of a character (flat + subfolder); scene delete
  with missing file; plot add/remove (fixed name).
- API tests: POST/DELETE against a temp fixture copy.
- End-to-end browser pass (temp fixture): rail click → edit for a scene, a
  plot note, a character; add a scene → it appears at the end of the binder
  and opens in the editor; remove it → gone from the binder; add a character
  → appears in the rail; remove it → gone; plot add/remove with the empty
  state.
