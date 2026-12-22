# TICKET: Timeline — pannable/zoomable canvas with scene/note items

Status: **done** — built, verified, and owner attested the full pass 2026-12-17 (`GATE_timeline.md` all boxes checked).

Scope: frontend (`web/index.html`, `web/app.js`, `web/style.css`, new `web/timeline.js`), server (new `server/timeline.js` + two routes in `server/index.js`), tests (`test/timeline.test.js`). No new dependency added. No vault writes: scenes are created through the existing scene path; the timeline itself lives in a studio-owned sidecar file.

## Context

The studio has a corkboard (scene cards, manifest order), a rail (scenes/plot/characters/dictionary) and an editor — but no view where the story's shape can be seen as a spread over time. Scenes live in manifest order; nothing positions them on a timeline. A timeline canvas gives the owner a pan/zoom surface where items (scenes and free-floating notes) sit above and below a horizontal line, connected by vertical lines, and can be rearranged along the line without overlapping.

The timeline is **a display/annotation layer over the project's existing data** — it does not own story order and does not edit the manifest's scene list. The manifest stays authoritative for order; the timeline records where items sit in the canvas. (Rationale and the rejected alternative are in Open decisions Q3.)

## Problem

- No way to see the story as a timeline of events spread over a line.
- No way to place free-floating notes (ideas, chapter markers) at a position in that spread.
- No way to rearrange the spread visually without touching the manifest.

## Expected behavior

**View shell**

- New topbar tab `Timeline` (4th view), icon after the Compile tab, route `#/timeline`, view `#view-timeline` hidden by default. Alt+4 switches to it (same pattern as Alt+1/2/3).
- Escape still returns to the corkboard; existing Escape/overlay rules for fields and editor are unchanged.
- The timeline view renders inside `.stage` like every other `.view`.

**Canvas**

- One full-stage `<div class="timeline-canvas">` with `overflow: hidden`, `cursor: grab` (grabbing while panning).
- Background pan: pointerdown on the canvas background (or empty strip of the line — never on an item) + move → translate the world. Release ends the pan. The pan transform is `translate(panX, panY) scale(zoom)` applied to an inner world container.
- Wheel zoom: `wheel` on the canvas → `zoom' = clamp(zoom * exp(-deltaY * 0.0015), 0.25, 3)`, with the world point under the cursor kept fixed. Never zoom past the clamp; the cursor never drifts from its world point.
- The line: a horizontal baseline drawn at world `y=0`, spanning the full world extent (`x ∈ [-100000, 100000]`), 3px, `--accent`-tinted, drawn inside the world container so it scales with zoom. No grid, no ticks.
- World coordinates are always in unzoomed pixels; zoom never mutates stored coordinates. Positions render as `x` world px + `side` (`'above'` | `'below'`) + `kind`.

**Items**

- Item card: title (scene) or note text (notes, clamped ~140px tall), kind badge (scene icon / note icon), 200px wide (build-time measure), clickable to open.
- Item is placed at `(x, side)`: above the line → connector line from item bottom edge down to the baseline at `y=0`; below the line → connector from item top edge up to the baseline. The connector is a vertical line at the item's `x`.
- Click on an item body: scene → open that scene in the editor (same path as a corkboard "Open in editor" click); note → inline textarea popover for editing the note text (Enter/blur commits; Escape cancels).
- Double-click on an item body: flip `side` (above ↔ below), keeping the same `x`. The connector re-renders on flip. (Owner decision Q4 — double-click flip is the recommendation; a dedicated flip button is an alternative.)
- Right-click on an item body: custom menu with a single item — `Remove from timeline…` — followed by an exact-consequence confirm popover ("Removes this timeline entry only — the scene file is not touched." / "Removes this note."). Confirm drops the timeline entry and commits (nothing else changes; the scene file is never deleted). Cancel leaves the item in place.
- Missing scenes (file deleted): render with the corkboard's `missing` treatment (dimmed, "missing" badge, not editor-openable). They are still timeline items and are draggable.
- Dragging: pointerdown on an item body arms a drag (threshold 4px so clicks don't become drags). During drag, the item's `x` follows the pointer in world coordinates, clamped to `[leftNeighbor + minGap, rightNeighbor - minGap]` when same-side neighbors exist (minGap = `(itemWidth + sameSideNeighborWidth)/2` in world px, a constant ~226px at zoom 1 — no cascading reorder; the dragged item stops at the neighbor boundary and does not push). Items on the **opposite side** never constrain each other. Drag end commits the write (see persistence). A click that did not exceed the drag threshold opens the item normally. Suppression of the post-drag click uses the same grip-separation strategy as corkboard grips: the drag affordance is the item body itself; the click/drag double-fire is prevented by suppressing the synthetic click after a committed drag.
- The canvas edge: no hard boundary; the view is infinite in both directions (no world bounds, no auto-centering). Panning to anywhere is allowed.
- Empty timeline: a centered hint inside the canvas — "Right-click the line to add a scene or a note" — visible when there are zero items. No lorem ipsum, no fake content.

**Right-click add**

- `contextmenu` on the canvas: the browser menu is suppressed everywhere on the canvas; the menu target decides which custom popover opens. On empty canvas / the line / the baseline → a custom `role="menu"` popover (same shell pattern as the right-click text menu — transient, built per open, destroyed on close, Escape cancels, click-outside closes):
  - `Add scene…`
  - `Add note…`
- The add position is the world `x` of the pointer at the time of the right-click, recorded in the item.
- **Add scene**: reuses the existing scene creation flow exactly — same title prompt UI (inline, not a modal), same validation (1–80 chars, no `/\:*?"<>|`, no trailing dot, whitespace collapsed), same route (`POST /api/item { kind: 'scene', title }`), same scene-add order (manifest append first, file second, honest-missing on file failure). On success the scene appears as a timeline item at the clicked `x` with side `'above'`. On 409 duplicate or 400 invalid-title: inline error in the prompt; no item appears. No vault write happens on cancel.
- **Add note**: inline popover with a textarea ("Note text", required, 1–500 chars). On Enter/blur commit, the note item appears at the clicked `x`, side `'above'`, in memory, and is written on commit (see persistence). Escape/blank cancels — nothing created.
- A note item stores only `text`; no title, no tag, no metadata.

**Non-overlap rule (the constraint that governs the visual)**

Two items on the same side may not overlap: `|x_i - x_j| >= minGap` where `minGap = (width_i + width_j) / 2` in world px. This is enforced on drag (clamp) and never by cascade. When the owner zooms, the gap is constant in world px (it does not change with zoom). Items on opposite sides may share the same `x`.

**Persistence**

- Sidecar file inside the project folder: `.story-studio/timeline.json` (hidden dotdir, invisible to Obsidian; same pattern as `.snapshots/`). Created on the first commit, never on view. Hidden nested file: `{ version: 1, items: [...] }`. Item shape: `{ id, kind: 'scene'|'note', title?: string, text?: string, x, side, createdAt }` where `id` is a client-generated UUID, `title` is required for scenes (the only stable key for scene items — titles are unique per studio validation), `text` required for notes.
- Write semantics: atomic temp+fsync+rename (same primitive class as every other studio write); exact-match `expectedMtimeMs` guard — 409 `stale-mtime` on mismatch; no-op → `changed: false`. No-op → no write at all.
- The file is whole-document rewritten on each commit — we own the format; there is no byte-surgery requirement here (contrast with the manifest's surgical region edits). Every committed change is a full atomic replace of this file, or no change.
- `GET /api/timeline` → `{ items: [...], mtimeMs: number|null }` (`mtimeMs: null` when the file is absent).
- `PUT /api/timeline` with `{ items: [...], expectedMtimeMs: number|null }` →
  - 400 invalid body (schema validation — see below);
  - 409 `stale-mtime` on guard mismatch;
  - 200 `{ ok: true, changed: boolean, items, mtimeMs }` otherwise.
- Schema validation (server side, never trust the client): `version === 1`; `items` array, each item matching its kind — `scene` requires `title` (1–80 chars, no `/\:*?"<>|`, no trailing dot, no duplicate `id`s, no duplicate titles across scene items); `note` requires `text` (1–500 chars); `x` finite number; `side ∈ { above, below }`; `createdAt` any string. Any failure → 400 with a readable reason.
- The file never contains scene file content, paths, or vault references other than the scene title. Scene deletion never happens via the timeline; deleting a scene from the vault leaves its timeline item as "missing". Deleting a timeline item (scene or note) NEVER deletes the scene file — removing a timeline item only removes that timeline entry. (Owner decision Q6 — no timeline-removal button is specified; instead a right-click-on-item remove confirm is offered; see Q6.)
- Missing scenes and duplicate-title scenes: the sidecar allows only one scene item per title; a duplicate scene title in the file → the whole file is rejected (400), not silently deduped.
- New deep module `server/timeline.js` owns: sidecar path resolution, read/validate, atomic write, mtime guard. The file shape lives in this one module (deletion test holds — callers would re-duplicate the schema otherwise).

**Seeding**

- First open of the timeline with no sidecar: scenes in manifest order, placed at `x = 300 + i * 340` (world px, zoom 1), alternating `above`/`below` sides for visual rhythm (matches the spec's "placeable above and below" placement pattern), in memory only — NOT written to disk.
- The first user action (drag commit, add, side flip, note edit, removal) writes the whole list (seeded + the user's change collapsed into one atomic replace). One file write per logical action, never per pointermove.

**Drag performance**

- During drag: only the transform of the dragged item is updated via `style.transform` (no full-list re-render, no re-fetch, no server write). Re-render only on commit.
- A stale 409 on commit → status bar notice + "Reload from disk" affordance (same pattern as corkboard reorder 409), keeping the pre-commit layout.

## Server contract (recommended, build-time)

- New module `server/timeline.js` — schema validation, read, atomic write, mtime guard. Owns sidecar layout, no other responsibility. Follows the `.snapshots/` hidden-dotdir pattern. `index.js` passes the project path through the same `X-Project-Path` header; no filesystem code in `index.js` itself.
- New routes in `server/index.js`: `GET /api/timeline` and `PUT /api/timeline`.
- `web/api.js` gains `getTimeline()` and `putTimeline(items, expectedMtimeMs)`.
- No scene creation route changes: scene creation stays on the existing `POST /api/item` path; the timeline item is created/placed client-side after a 200.
- Architecture note (update `ARCHITECTURE.md` at build time): no new fs imports. The sidecar IO lives in `vault.js` (same fs boundary as every other file op, zero `architecture.test.js` changes); the new `server/timeline.js` is logic-only (schema validation, seeding, path resolution via vault.js) and imports nothing from fs.

## Acceptance criteria (for the future session)

- [x] Timeline tab visible + route `#/timeline` + Alt+2 (renumbered from Alt+4 when Timeline took the slot; see `GATE_timeline.md`) + Escape-to-corkboard unchanged; default landing after project open is still corkboard.
- [x] Pan: pointerdown on background + move translates the world; release ends pan; cursor changes (grab/grabbing); pan clamped by nothing (infinite canvas).
- [x] Zoom: wheel zooms around the cursor with the world point under the cursor kept fixed; zoom clamped at 0.25–3; pan preserved across zoom.
- [x] Baseline drawn at world y=0 spanning full world extent; unzoomed world coordinates; zoom never mutates stored x.
- [x] Scene item renders title + kind badge; note item renders text with clamp; missing scenes render with the corkboard's missing treatment.
- [x] Item click: scene → editor opens with that scene (same path as corkboard "Open in editor"); note → inline textarea popover (Enter/blur commits, Escape cancels).
- [x] Double-click flips side, connector re-renders to the new side.
- [x] Non-overlap enforced on drag: same-side items clamp at minGap; opposite-side items never constrain; drag end commits exactly one write.
- [x] Post-drag click is suppressed (no double-fire between drag end and click).
- [x] Right-click on empty canvas → custom menu with `Add scene…` / `Add note…` (no native menu); right-click on an item body → custom menu with `Remove from timeline…` (no browser menu).
- [x] Add scene reuses the existing title prompt + validation + manifest-append-first write path; on 409 duplicate or 400 invalid-title, inline error; no timeline item created. On success, scene item appears at the clicked x with side 'above'.
- [x] Add note: textarea popover; blank → cancel; required text commits and appears immediately.
- [x] Sidecar file format is `{ version: 1, items: [...] }`; first open seeds scenes evenly without writing to disk; any user action writes the whole list atomically on commit.
- [x] PUT 200 changed:true / no-op changed:false / 409 stale-mtime / 400 schema violation (missing side, non-finite x, empty title, empty text, duplicate title, wrong version) — all verified against a throwaway fixture.
- [x] Whole file atomic write (temp + fsync + rename); stale guard (exact mtime match) before any write.
- [x] Missing scene in vault: timeline item renders dimmed, draggable, not editor-openable.
- [x] No vault writes outside the existing scene paths; no timeline write path touches the manifest or scene files.
- [x] Empty timeline state shows the hint text.
- [x] Tests: schema validation unit tests (all kind/side/x/text failure modes, duplicate title+id, wrong version); sidecar read/write tests with byte-identity of committed file after a drag commit; stale-guard test; API round-trip for GET/PUT; drag-commit integration test (two items, one drag, one 200).
- [x] No dependency added; corkboard, editor, compile, panel unchanged.

## Out of scope

- Timeline → manifest reorder (the timeline is NOT a story-order editor; moving an item along the line never touches the scene order). Manifest order stays authoritative for corkboard/rail/compile. An owner-decided alternative — timeline positions as the source of truth for order — is explicitly rejected by this spec and would require a new ticket.
- Visual theme / fancy editor of connectors (no curves, no highlight arcs); straight vertical lines only.
- Keyboard nudging of items; arrow-key reorder. No undo/redo of timeline changes — consistent with v0.2's no-undo boundary.
- Zoom-to-fit / center-on-items button; the owner may add this as a follow-up.
- Scene bodies, synopses, word counts — not rendered on the timeline (title + kind only).
- Timeline persistence inside the manifest frontmatter (rejected in Context; owner sees both options at review).
- Multi-select / multi-item drag.
- Filters/search across items.
- Auto-centering on first open.
- Reordering opposite sides.

## Open decisions (owner, at review)

- Q1 — Sidecar vs manifest: recommendation is `.story-studio/timeline.json` (hidden dotdir, snapshots-precedent, zero vault-visible changes). Alternative: a `longform:` frontmatter block like the word target. **Recommend sidecar**.
- Q2 — Seeding: recommend in-memory seed on first open, no disk write until user action. Alternative: write on first view. **Recommend in-memory seed**.
- Q3 — Timeline is display-only over manifest order (recommended). The rejected alternative — positions as the source of truth for story order — would require a migration, a UI story-order editor replacing the corkboard's drag-reorder, and a second order system across corkboard/rail/compile. **Recommend display-only**.
- Q4 — Side flip: recommended double-click on item body. Alternative: a dedicated flip button on each item. **Recommend double-click** (no chrome cost; consistent with existing double-click patterns).
- Q5 — Drag-commit timing: recommend one write on drag-end, not per pointermove. (Alternative: write-through on every frame would make the file live but thrash the server and produce a write per ms.) **Recommend drag-end commit**.
- Q6 — Timeline item removal UI: recommendation — right-click on an item opens `Remove from timeline…` (with a confirm showing that the scene is untouched); removing the item NEVER deletes the scene file. Alternative: no removal UI in this ticket (follow-up). **Recommend the confirm path**, because a timeline without any delete affordance makes items undeletable after a mis-click.

## Constraints / design notes for the future session

- No new fs imports: the sidecar IO lives in `vault.js` (`readTimelineRaw`/`writeTimelineFile`); `server/timeline.js` is logic-only and never imports fs. `architecture.test.js` is untouched.
- Never touch the real vault in tests or browser QA — QA fixture via `scripts/qa-server.js`.
- Whole-file sidecar rewrite on commit with exact-mtime guard — same atomic-write primitive guarantees as the manifest writes, but no byte-surgery is needed because we own the file format end to end.
- The scene title is the only stable handle for a scene item (titles are unique per studio validation — duplicate titles are rejected at creation). Never store a path — paths change if the vault reorganizes.
- Deterministic, stable item ordering in the file: keep insertion order; do not re-sort on read.
- The client owns position bookkeeping (`state.timelineItems`); no server-side derivation. `state.openNote`-style per-project reset keys are added for `timelineItems` + `timelineZoom` + `timelinePan` in the per-project reset pattern (mirrors H15) — see note below.
- Per-project reset: the timeline view is per-project; opening/closing projects must drop cached timeline items and re-seed from the new project's manifest. This mirrors `resetProjectState()` and the editor-state work in `TICKET-editor-state.md`. Explicit acceptance item.

## Notes / gotchas

- Right-click on an item body is handled by the item's own custom menu (`Remove from timeline…`); both paths suppress the browser menu.
- Wheel `deltaY` direction may vary by platform/browser (e.g. trackpad aggression); the 0.0015 coefficient at zoom 1 feels tight enough on trackpads. Tune at build time — do not change the clamp or the math, only the coefficient.
- `suppressClick` after a committed drag: native click fires after pointerup even when a click never happened; corkboard grips handle this with an explicit flag; this ticket reuses the same pattern. The double-fire must be suppressed on EVERY path — not only on drop-commit — because a failed write still moved the dragged item.
- During drag of a 200px item, opposite-side items are NOT clamped — their `x` is unchanged, they may share x with the dragged item; only same-side neighbors clamp.
- Pan bounds: infinite. No clamp, no edge snap, no "return to fit" — owner chose infinite canvas.
- Connector vertical-line z-order: the connector sits behind the item card (it is drawn beneath the card); the baseline is drawn behind both.
- The timeline does not render synopses, word counts, or statuses (title + kind only) — visually small.
- Alt+4 needs to be added to the shortcuts overlay in the same edit.
- The `state` literal already carries per-project keys with a marker comment; `timelineItems`, `timelineZoom`, `timelinePan` join the per-project marker list (H15-style) — the R-H15 completeness test will need updating as part of this ticket. Do not invent a parallel per-project mechanism.
