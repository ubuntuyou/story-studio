# Gate: Corkboard — full-width cards + drag-to-reorder

Companion to `TICKET-corkboard-reorder.md` (APPROVED 2026-12-13). The build
is done when every box is checked. The agent verifies behavior with tests and
a browser pass against a temp fixture (never the real vault); the owner marks
the experience gates.

Scope: frontend (`web/app.js` + `web/style.css`) and server (`server/project.js`
+ `server/index.js` + `web/api.js`) for the reorder write. No dependency added.

## Behavior acceptance tests

Agent-verified 2026-12-13 against throwaway `/tmp` fixtures (never the real
vault) — tests + two browser passes (light + dark) — plus unit/API suites.

- [x] Cards render single-column, one per line, full width of the middle
      panel (`.stage` keeps its 24px padding); `.corkboard-grid` is `1fr`
      single-column; cards stretch to the column. Verified in the browser,
      light + dark, against a temp fixture.
- [x] Cards keep `min-height: 190px` and every other rule — internal layout,
      status pill, body clamp, meta, "Open in editor" button — unchanged.
      (CSS rules untouched; browser geometry verified: full-width cards,
      content-driven height ≥ 190px.)
- [x] Each card carries an explicit drag grip (leading edge; ≥24px target,
      44px height). The card body and its buttons keep their click behavior —
      the card is not itself a drag target (click vs drag does not double-fire).
      (DOM verified: grip 34×44 on each card, `draggable` only on `.card-grip`;
      Open-in-editor click still opens the editor.)
- [x] Dragging a card onto another card inserts before the target when the
      pointer is in the target's top half, after when in the bottom half
      (owner decision, 2026-12-13).
      (Live-verified both halves: Tír na nÓg → after Imbolc (bottom half);
      Tír na nÓg → before Imbolc (top half); each order verified on disk.)
- [x] Drop commits the new order to the manifest: `editScenesListOrder`
      rewrites only the scenes-list items; every other frontmatter byte
      (other keys, indentation, body, trailing lines) is byte-identical
      (API round-trip tests use temp fixtures with byte-diff; both live drags
      verified against the manifest on disk).
- [x] The new order persists across a reload; corkboard + scene rail both
      re-render in the new order (both read manifest order — no client-side
      order cache). (Verified: fresh navigation after the write renders the
      same card + rail order; cards and rail are byte-for-byte equal.)
- [x] 409 stale-mtime → status-bar notice + "Reload from disk" affordance;
      the corkboard keeps the pre-write order; no silent overwrite and no
      partial render. (Verified: mtime bumped on disk before the drop → 409
      → notice + inline button + pre-write order kept + reload clears it.)
- [x] Drags are disabled while a write is in flight (one commit at a time).
      (Live-verified: delayed `/api/scenes/order` via route interception →
      350ms into the 1800ms window all 7 grips `draggable=false` + `is-disabled`
      class + status "Updating scene order…"; after the write resolved, all
      grips re-enabled and status "Scene order updated." The one-commit
      serial property is the same guard + disabled set as the happy path.)
- [x] Missing scenes (file deleted) stay in the order and are draggable.
      (Verified: Confrontation file deleted from the fixture → card renders
      "missing" with its grip → dragged onto Birth of a Flame's bottom half →
      new order written, rail re-rendered.)
- [x] No reorder of plot/character entries (the manifest is scenes-only).
      (Only `.card-grip` renders per-scene; rail rows carry no drag affordance.)
- [x] New route `PUT /api/scenes/order` (`{ order: string[], expectedMtimeMs }`)
      validates a permutation of the manifest's scenes (same length, no
      duplicates, no unknown titles) — else 400; mtime guard → 409
      `stale-mtime`; unchanged order → `changed: false`. Verified against the
      temp fixture. (13 unit + 7 API round-trip tests; 409 live-hit through
      the real route in the browser pass.)
- [x] Unit tests: `editScenesListOrder` (first/middle/last moves, no-op, bad
      permutation, unknown titles, duplicate entries, missing entries).
      (test/reorder.test.js — 13 unit tests.)
- [x] API round-trip tests: 200 changed:true / 200 changed:false / 409 / 400;
      fixture byte-diff after the write. (test/reorder.test.js — 7 API tests;
      full suite 154/154.)
- [x] No dependency added; editor, vault, panel, and compile views unchanged.
      (package.json diff carries only metadata + a `check` script; editor/vault/
      panel/compile untouched in the diff; Open-in-editor + editor still work.)

## Owner review gates

- [x] The owner reviews the drag-reorder flow live — card grip, insert-by-
      pointer-half, rail/corkboard sync after the write, reload persistence,
      and the stale-mtime failure path — against a temp fixture. **Owner
      sign-off required before the feature is declared done.** This feature
      adds a new manifest write path (same guarantee class as the open A5–A7
      write-proof items in `GATE_story-studio.md` and the scene create/delete paths); the
      owner's sign-off is required for that reason, not just the UX.
      **Owner sign-off received 2026-12-13** — owner (live session): "Reorder
      works as I would expect, survives a reload, and syncs properly with the
      rail." Note: the 409 stale-mtime failure path was agent-verified before
      sign-off (notice + pre-write order kept + reload clears); the owner's
      statement covers the happy path, reload and sync, not the failure path
      separately.

## Out of scope (verified NOT touched)

- Rail item dragging (owner decision, 2026-12-13: corkboard-only; the rail
  reflects the order automatically). Rail dragging would be a follow-up
  ticket.
- Keyboard reorder (no nudge buttons), undo/snapshots — consistent with
  v0.2's no-undo boundary.
- Drag-and-drop library (native HTML5 DnD only).
- Reordering characters, the plot note, or the right panel.
