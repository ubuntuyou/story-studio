# TICKET: Corkboard — full-width single-column cards + drag-to-reorder

Status: **done** — built, verified, and owner-signed off 2026-12-13 (`GATE_corkboard-reorder.md` all boxes checked).

Scope: frontend (`web/app.js` + `web/style.css`) and server
(`server/project.js` + `server/index.js` + `web/api.js`) for the reorder
write. No dependency added; no new API beyond the one route below.

## Context

The corkboard renders scenes in a responsive grid
(`.corkboard-grid { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)) }`,
`gap: 16px`; `.card { min-height: 190px }`) — cards shrink below a comfortable
measure on narrow middle panels. And there is no way to change scene order
today: scenes are added at the end of the manifest and never reordered, so
the binder order may not match story order.

Scene order lives in the manifest's `longform.scenes` list
(`Winter's Fire Manuscript.md`, `server/project.js` — `readManifest`,
`editScenesListAppend`/`editScenesListRemove`). It is the authoritative
order; the corkboard and the scene rail both render it. The rail already
reflects the manifest automatically — it needs no separate sync code.

## Problem

- Cards wrap into a narrow column on normal window sizes and waste the
  middle panel. The owner wants one scene per line, full width, with the
  existing card height.
- Scene order cannot be changed from the studio, so the rail and the
  corkboard cannot follow story order.

## Expected behavior

Layout:

- Single column, full width of the middle panel (`.stage` keeps its 24px
  padding). `.corkboard-grid` becomes a single-column `1fr` grid; cards
  stretch to the column. `.card` keeps `min-height: 190px` and every other
  rule (title, status pill, body, meta, "Open in editor" button) unchanged.
- Cards keep their current internal layout, typography, and hover states.

Reorder:

- Each card gains an explicit drag affordance (a small grip on the card's
  leading edge). The card itself is NOT the drag target — the card keeps its
  role (title + Open-in-editor button); a 44px-height ≥24px grip is the
  target. Clicking the card or its buttons keeps the existing behavior
  (button opens the editor).
- Drag a card onto another card → the dragged scene takes the position of
  the card dropped on. Drop-position semantics (owner-decided 2026-12-13):
  insert before the target card when the pointer is in the target's top
  half, after when in the bottom half (native HTML5 DnD, visual drop
  indicator or a simple before/after highlight — exact styling at build
  time; do not invent a library or a new pattern).
- Drop commits the new order to the manifest — a surgical rewrite of the
  scenes-list items only, every other byte (other keys, body, indentation,
  trailing lines) preserved. mtime-guarded against `manifestMtimeMs` (the
  frontend already receives it from `GET /api/project`).
- On success: `refreshProject()` re-renders the corkboard AND the scene
  rail in the new order automatically (both read manifest order).
- On 409 stale-mtime: status-bar notice + "Reload from disk" affordance
  (the same stale pattern as the panel add/remove writes), and the
  corkboard keeps the pre-write order — no silent overwrite, no partial
  render.
- Drags are disabled while a write is in flight (one commit at a time).
- Missing scenes (file deleted) stay in the order and are draggable like
  any other card.

## Server contract (recommended, build-time)

- New surgical helper in `server/project.js` next to
  `editScenesListAppend`/`editScenesListRemove`:
  `editScenesListOrder(frontmatterText, orderedTitles)` — rewrites the item
  lines to the new order, preserving the block's other bytes byte-for-byte
  (indentation, blank lines, block end).
- New narrow route: `PUT /api/scenes/order` with body
  `{ order: string[], expectedMtimeMs: number }`. Validation: the order is
  an array of strings, a permutation of the manifest's scenes (same
  length, no duplicates, no unknown titles) — else 400. mtime guard → 409
  `stale-mtime`. No change → `changed: false`. Only the manifest frontmatter
  is rewritten; no file touches.
- `web/api.js` gains `reorderScenes(order, expectedMtimeMs)`.
- No editor, note, panel, compile, or vault changes.

## Acceptance criteria (for the future session)

- [x] Single-column full-width cards; 24px stage padding and 190px card
      height preserved; internal layout unchanged; light + dark verified in
      the browser.
- [x] Drag-reorder commits the new order to the manifest; rail + corkboard
      re-render in the new order; the order persists across a reload.
- [x] Manifest rewrite is surgical (temp fixture diffed): other keys,
      body, and every other line byte-identical.
- [x] 409 stale-mtime → notice + reload path; pre-write order kept, no
      silent overwrite or partial render.
- [x] Missing scenes draggable.
- [x] No reorder of plot/character entries (the manifest is scenes-only).
- [x] Tests: `editScenesListOrder` unit tests (first/middle/last moves,
      no-op, bad permutation, unknown titles, duplicate entries, missing
      entries), API round-trip (200 changed / 200 changed:false / 409 /
      400), fixture byte-diff after a reorder write.
- [x] No dependency added; no editor/vault/panel changes.

## Out of scope

- Rail item dragging — out of scope (owner decision, 2026-12-13: the rail
  reflects the new order automatically; rail dragging would be a follow-up
  ticket).
- Keyboard reorder (no nudge buttons, no arrow-key reorder); undo/snapshots
  — consistent with v0.2's explicit no-undo boundary.
- A DnD library: native HTML5 drag and drop only.
- Reordering characters, the plot note, or the right panel.
- Undo after a committed order change.

## Open decisions (owner, at review)

- Q1 — one drag surface or two? RESOLVED 2026-12-13 — corkboard-only; the
  rail already renders manifest order, so it reflects the change for free.
- Q2 — drop semantics: RESOLVED 2026-12-13 (owner-approved) — insert before
  the target card when the pointer is in the top half, after when in the
  bottom half.

## Constraints / design notes for the future session

- The manifest write is a **new write path**: same non-destructive
  guarantees as every other studio write — surgical region edit, atomic
  temp+fsync+rename, exact-match mtime guard (409 → notice + reload, never a
  blind overwrite), no-op → `changed: false`.
- The frontend already receives `manifestMtimeMs` from `GET /api/project`;
  pass it back to the reorder route, never re-derive it.
- Keep the manifest write peer to the existing scenes-list surgery
  (`editScenesListAppend`/`editScenesListRemove`) — a fourth edit on the same
  block, same proof class. Do not add a second, independent manifest-edit
  module or a second writer.
- After a write, `refreshProject()` re-fetches the model — no page reload,
  no server restart.
- Corkboard re-render happens on every view switch and on refresh; cards
  must render from the manifest order with no client-side order cache.

## Notes / gotchas

- `.corkboard-grid` is the only place in the app that uses an auto-fill
  grid; the change is deliberately a single-CSS edit. The corkboard must
  render the same height of cards in the single column — do not reduce
  `min-height` to "save space".
- `counter(scene)` in `.binder-scene::before` (the rail) and `.card h2`
  are independent — no shared counter state, no interference.
- Drag events and `click` on a card can double-fire after a drop; the build
  should suppress the click that follows a drag (or keep the grip separate
  from the card body so the card body never drags).
- The scene model leaves `mtimeMs: null` and `missing: true` for scenes
  whose file is gone; both are still in `manifest.scenes` and therefore in
  the order list and the DnD set.
