> **Archived historical spec (2026-12-13).** The durable decisions and
> behavior from this spec live in `ARCHITECTURE.md` (product decisions +
> per-version sections). Treat this file as history, not current state.

# SPEC: Right-hand panel + characters-in-scene

Status: APPROVED 2026-12-13 (owner). D1–D7 confirmed; D8 (no studio edit affordance)
confirmed as the v1 boundary — inline add/remove affordance is a later ticket.

Builds on v0.1–v0.5 (`SPEC_story-studio.md`, rail editing, `SPEC_tags.md`).
This spec adds the **right-hand panel** as a persistent third column and its
**first section: characters in scene** for the active scene. It is the
parked owner idea (`TICKET-tag-interaction.md`) made concrete.

## Motivation

The left rail is the navigation surface. The owner wants a persistent
context surface on the right — the home for scene-level context and, later,
the tag index/collection and any other per-note or per-scene views. Per the
owner's direction (2026-12-13), the first section is **characters in scene**:
who is present in the scene that is currently open.

Render-only, read-only. No vault writes. No editor changes. This mirrors the
v0.5 tags discipline: the panel renders what the vault records, nothing more.

## Terms

- **Panel**: the third column of `.layout`, right of the stage. A vertical
  stack of sections. Always rendered; sections render their own empty states.
- **Section**: one titled block inside the panel (today: "Characters in scene").
  The panel is extensible by design — the tag index (`TICKET-tag-interaction.md`)
  and any future section slot in here, not in a one-off view.
- **Active scene**: the scene whose path is currently "open" in the studio —
  the editor's current path, or the binder/corkboard's active scene, or the
  note view's scene. No single active scene → the panel shows its empty state.
- **`characters:` list** — the scene's frontmatter block list of character names.

## Design decisions

These are decided in this spec. D1–D7 were confirmed by the owner
2026-12-13. Each item keeps its rationale and its rejected alternatives for
the record.

- **D1. Derivation of "characters in scene" — APPROVED (owner, 2026-12-13): O1a.**
  Recommendation (**O1a, frontmatter block list**): the scene records its
  characters in its own frontmatter as a YAML block list, e.g.

      characters:
        - Áine Ó Faoláin
        - Muirgheal mac Seáin

  Names are character titles as written (basename, no `.md`). The owner
  maintains this in Obsidian (or the studio, later) exactly like the
  `related:` list. The studio **reads** it — the vault stays the source of
  truth — and never writes it.
  Rationale: scenes are prose with plain names; there is no character link
  in the body (only `[[Winter's Fire]]`), and a prose name-scan is a heuristic
  that invents answers — "The Dagda" (title) matches prose "Dagda",
  "Donn" vs "Donn", first-token rules are false-positive prone. Wrong answers
  presented as fact are worse than an empty state.
  Alternatives:
  - O1b: single-line comma-separated value (`characters: Áine, Muirgheal`) —
    parses through the existing scalar reader, but loses Obsidian's idiom
    and makes names with commas ambiguous (none exist today).
  - O2: name-scan of the body against character titles — rejected as the
    primary source; may be revisited later as a "hint" affordance, never as
    the list's content.
- **D2. Panel shell — layout and placement — APPROVED (owner, 2026-12-13)**: the panel is a third grid column in
  `.layout` (`280px minmax(0, 1fr) <panel>px`, panel default ~280–300px,
  `border-left`, `overflow-y: auto`, same surface/line vars). It renders in
  **all four views** (corkboard, editor, note, compile). Below 900px the
  panel stacks under the stage like the binder does today.
- **D3. Active scene drives the panel — APPROVED (owner, 2026-12-13)**: the panel shows
  the characters of the **active scene** (editor current path → binder active
  scene → note view's scene → corkboard active scene). In the compile view and
  in the corkboard with no active scene, the panel shows an empty state:
  "Open a scene to see who is in it." It does not invent a scene.
  Alternative: hide the panel entirely when no scene is active — rejected:
  the panel is the home for future sections; a persistent shell with an
  honest empty state is cheaper to extend.
- **D4. Row behavior — click — APPROVED (owner, 2026-12-13)**: a character row opens the
  **read-only note view** for that character (the quick-read path, same as
  wikilink clicks), NOT the editor. The panel is context, not the edit path.
  Rows also show a missing marker when the listed character has no matching
  note (the frontmatter is honest about what the owner wrote; the panel
  never silently drops a name).
- **D5. Display content — APPROVED (owner, 2026-12-13)**: each row is the character's
  **title only** (the name as it appears in the note, resolved against the
  vault), plus a small "missing" marker when unresolved. No synopsis or role
  line in v1 — the character notes carry that, and duplicating it would rot.
- **D6. Server contract — scene model gains `characters:` — APPROVED (owner, 2026-12-13)**:
  `GET /api/project` — each scene gains
  `characters: [{ path, title, missing?: true }]`, resolved by basename
  (case-insensitive, first match, `Snapshots/` and hidden files skipped)
  exactly like the existing `links` index. Unresolvable names carry
  `missing: true` with the name as `title`. No other API shape changes;
  no new endpoints.
- **D7. `characters:` parse is a new pure reader — APPROVED (owner, 2026-12-13)**: the
  block list is read by a small surgical reader in `project.js` (same
  surgical-line pattern as `scenes`), never through the scalar frontmatter
  parser (which refuses block lists by design). Rejected/unsupported shapes
  (e.g. non-list scalar) render as `characters: []` with the raw content left
  untouched — no re-serialization, no vault writes.
- **D8. No editing affordance in v1 — APPROVED (owner, 2026-12-13)**: the
  owner maintains the list in Obsidian. The studio does not render add/remove
  affordances for `characters:` (that is a write path, out of scope; see
  non-goals). Follow-up ticket: inline add/remove affordance (deferred by the
  owner, 2026-12-13).

## Scope

### Phase A — Panel shell

1. `web/index.html`: third `<aside class="panel" aria-label="Right panel">` in
   `.layout`, between the `<section class="stage">` and the status bar. A
   single `<div id="panel-sections">` whose children are rendered by app.js.
2. `web/style.css`: `.panel` column styles; responsive stack at ≤900px.
3. `web/app.js`: `renderPanel()` — renders the panel shell and, for each
   active-scene-driven section, the section content. Called from the same
   places `renderCorkboard()` is called (`refreshProject`, view switch,
   open/close item). Nothing outside `api.js` talks to the filesystem.
4. Empty state + header per section, focusable rows, keyboard-safe.

### Phase B — Characters-in-scene section (the first section)

1. Server: `project.js` reads the active scene's `characters:` block list
   (D7) and resolves each name (D6) into the scene model.
2. Frontend: `renderCharactersInScene(scene)` renders the section:
   - header: "Characters in scene" + the active scene's title
     (e.g. "Characters in scene — Birth of a Flame")
   - one row per entry: character title button (→ read-only note view) +
     missing marker when needed (D4/D5)
   - empty states: no active scene → "Open a scene to see who is in it.";
     scene with no list → "No characters recorded for this scene yet."
3. No click-through takes over the editor; note view opens in place, the
   panel re-renders for the new active scene.

## Non-goals

- **No editor affordance for `characters:`** — editing the list happens in
  Obsidian. (A studio edit flow is a future ticket.)
- **No name-scan heuristic** (O2) as list content.
- **No tags, no index/collection** — `TICKET-tag-interaction.md` stays
  deferred; its future home is this panel, not a new view.
- **No wikilink-click changes** — chips and wikilinks stay read-only as-is.
- **No snapshots/undo**, no reordering, no panel reordering, no drag.

## Expected behavior

- Corkboard, `Birth of a Flame` active: panel shows its recorded characters.
- Editor open on `Birth of a Flame`: panel shows the same list (the panel
  does not blank during editing).
- Note view of a scene: panel keeps the scene's list; note view of a
  character/plot: empty state.
- Compile view: empty state (no scene is open).
- A character entry whose note is missing: row renders with a "missing"
  marker; click → no navigation (the note is absent; honest no-op).
- Re-renders: on `refreshProject` (item create/delete), on view switch, on
  item open. Never stale past the next render.

## Acceptance criteria (for GATE after sign-off)

- [ ] Panel renders in all four views, empty state when no scene is active.
- [ ] Active scene's characters render as rows; click opens the read-only
      note view for that character.
- [ ] A scene with no recorded `characters:` (or unreadable list) shows the
      honest empty state, never an invented list.
- [ ] Unresolvable names render with a missing marker; no silent drops.
- [ ] Server scene model carries `characters:`; unknown/absent field → `[]`.
- [ ] No vault writes; no editor changes; no new endpoints; `web/bundle.js`
      untouched (editor.js unchanged).
- [ ] Browser QA on a temp fixture (never the real vault).

## Origin

Owner direction 2026-12-13: "spec the right-hand panel — the first thing I'd
like to go in it is a section for characters in scene." Supersedes nothing;
positions the parked right-hand-panel idea (`TICKET-tag-interaction.md`,
`SPEC_tags.md` D4) as the eventual home of the tag index/collection.
