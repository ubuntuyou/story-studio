# Discovery — timeline.js (web/timeline.js + server/timeline.js)

Living notes on the gotchas and invariants of the timeline feature. Update
when a gotcha appears. Two modules live under one feature:

- `web/timeline.js` — pure DOM + pointer state (no fs, no fetch, no localStorage).
- `server/timeline.js` — pure logic (validation, normalization, whole-file serialize).
  No imports of `fs`; all sidecar files go through `vault.js`
  (`statTimelineMtime` / `readTimelineRaw` / `writeTimelineFile`).

## Trust boundary

- The sidecar is `Studio/timeline.json` inside the project folder (visible
  `STUDIO_DIR`, shared with the daily goal and snapshots). It is NEVER the manifest; the manifest stays the
  authoritative scene order and timeline never rewrites it. Timeline removal only
  drops the sidecar entry — it never touches the scene file.
- Sidecar writes use `writeTextAtomic(absPath, content, expectedMtimeMs)` with
  the exact-mtime match — no grace window. Stale (disk mtime ≠ expected) →
  `reason: 'stale-mtime'` at PUT → 409 at the route → "Reload from disk" notice
  in the canvas. Whole-file rewrite, insertion order preserved.
- **Format v2 (TICKET-timeline-v2):** `{ version: 2, items: [...], acts: [2, 4] }`
  in that key order. `acts` is cumulative **scene** counts (x-sorted, notes never
  count); `[]` = single act. Act names are derived roman numerals, never stored.
  `validateTimelineActs` refuses the whole document (400, nothing written) on
  non-array, non-integer, duplicate, or out-of-range breaks (`1..sceneCount-1`;
  0/1 scenes ⇒ `[]`). Acts-only changes still write (byte-identity no-op covers
  "nothing changed").
- **Old-layout migration:** `migrateStudioData` (`vault.js`) renames a
  pre-existing `.story-studio/timeline.json` into `Studio/` on the first
  request per project per process; a conflict leaves both files in place.
- **v1 migration:** `parseTimeline` accepts `version: 1` (no acts), derives
  even-thirds breaks via `evenThirdsActs` (0/1 → `[]`, 2 → `[1]`, 5 → `[1, 3]`,
  6 → `[2, 4]`), and the next PUT writes v2. Any other version still refuses
  with `version-unsupported`. On load, stored `acts` out of range for the
  current scene set are clamped in memory (`clampTimelineActs` / client
  `clampActs`) and persisted only on the next commit; `commit()` re-clamps
  before every write so a scene removal can never strand a break.
- The `version` field is load-bearing: any future shape change gets an explicit
  `version-unsupported` refusal (never a silent ignore), except the v1→v2
  migration above.

## Whole-file commit

- **No per-move PUT.** One committed action → one write. Drag ends on
  pointerup/pointercancel, not during the move. Intermediate drags write
  nothing.
- **Pending seed guard.** The canvas mounts with a provisional seed (seedTimeline)
  before the fresh `GET /api/timeline` resolves, so the UI is never empty. Every
  commit first awaits the mount's `timelineReady` promise and then writes from the
  **committed items**; the seed is never persisted over a real file.
- **No-op detection is by the write contract** (`writeTextAtomic` no-ops on
  byte-identity → `{ changed: false }`). A drag that lands at its original x is a
  no-op: the PUT is still issued, the file is never rewritten.
- **Commit queue.** `commit()` chains through a `commitChain` promise: a
  commit requested while one is in flight runs after it, and `doCommit`
  reads the newest `items`/`acts` when it starts. Without the queue, two
  rapid commits (e.g. two ArrowRight presses on a handle) both captured the
  same pre-PUT `mtimeMs` and the second got a 409. The queue also keeps a
  stale PUT from ever landing after a project switch: `timelineCommit`
  refuses when the requested `projectPath` no longer matches the open one.

## Content model

- Items normalized by kind: scene → `{ kind: 'scene', title }` only; note →
  `{ kind: 'note', text }` only. `createdAt` is session-level (`null` today) and
  never read by the canvas.
- `id` ≤ 64 chars, unique case-insensitively across kinds; scenes deduped
  case-insensitively by title (matching the manifest's duplicate rule);
  duplicate `scene:<title>` ids are auto-derived from title.
- Scene titles re-validated against `sanitizeTitle` (1–80, no `/\:*?"<>|`, no
  control chars, no trailing dot, whitespace collapsed). Notes deduped by id only
  (text is free-form, §500 chars max in the UI and validateTimelineItems clamps
  to the server bound).
- `x` ≤ |1e6|, finite. `side` must be exactly above/below. Anything else refuses
  the whole file (400 at the route; nothing written).

## Seeding + mount

- First view of a project seeds the in-memory list: scenes in manifest order at
  `x = 300 + i * 340`, alternating sides (above for index 0), plus even-thirds
  `acts` from `seedTimeline` (returns `{ items, acts }`). NEVER persisted —
  only user commits write the file.
- `sceneMeta` (app-built, title-keyed lowercase) feeds card/panel rendering:
  `{ wordCount, status, excerpt, synopsis, mtimeMs, missing, characters }`.
  `timeline.js` stays pure — no `state`, no fetch. The status mapping is
  duplicated from `renderCorkboard()` with cross-pointing comments.
- **Inspector lives in the existing right panel** (owner override of the
  ticket's 340px in-stage column): `mountTimeline` takes `ctx.panelRoot`
  (`#panel`), hides its tab panes (hidden flags saved, restored by
  `destroy()`), and renders Selection / Act balance / Needs attention into
  it. Without `panelRoot` it falls back to an aside inside the stage.
  `showView` calls `renderPanel()` after `destroyTimelineInstance()`, so the
  normal Metrics/Characters panes repopulate on exit.
- If the fresh GET returns anything other than missing-file AND 0 items, replace
  the provisional seed with the disk file. Otherwise keep the seed.
- Per-project reset on close/open (H15 pattern): timeline keys (items, mtimeMs,
  zoom, pan) live in `resetProjectState()` alongside the other per-project keys;
  `test/architecture.test.js` R-H15 pins the marker + the key list.

## Pointer model (web/timeline.js)

- **Item drag** on a card: pointerdown, moving with pointer events accumulates
  movement; threshold 4px grows the "dragging" intent state; above threshold,
  rendering moves live; below threshold, treat as a click. Suppress the
  post-drag click for 250ms via `suppressClickUntil`. Notes are cards too:
  pills sit centred on the baseline (the above/below side rules are
  overridden for `.kind-note`) and drag along the line like scenes.
- **Pan is horizontal only:** `pan.y` never changes — background drags move
  `pan.x` only, and wheel zoom anchors horizontally. The baseline stays
  centred vertically at every pan/zoom.
- **Handles reposition on every render:** `syncHandles()` early-returns when
  the handle count is unchanged, so `render()` calls `updateActVisuals()`
  itself after `syncHandles()` — otherwise the async GET swap (`setItems`)
  moves the dividers but leaves handles at seed positions until the next
  pan or grab.
- **Lanes for clamping:** scenes clamp against same-side scenes; notes sit
  on the baseline, so they clamp only against other notes (`laneItems` /
  `dragBounds` / `clampNewX(x, kind, side)`). Clamping notes against
  above-scenes (their stored `side: 'above'`) made drags stop at the
  nearest scene.
- **Click selects (v2, O3):** a click on a card or note pill selects it and
  fills the inspector; empty-canvas clicks clear the selection (pan moves are
  suppressed via `panning.moved`). `Enter` on a focused scene card opens the
  editor; the note-edit popover is gone — notes edit inline in the inspector.
  Double-click still flips the side.
- All zoom changes happen purely on `zoom` — `item.x` is never rescaled, and
  total world width is always computed from stored unzoomed px.
- Wheel zoom anchored to cursor: `worldX = (cursorX - pan.x) / zoom`; new
  zoom clamped [0.25, 3]; `pan.x = cursorX - worldX * newZoom`; `pan.y` the same
  for y. Zoom changes do NOT mutate stored x.
- Pan is background-only (`:not(.timeline-item)` targets + clickable wrapper
  ancestors); item drag takes precedence by DOM hit order. World transform never
  clamps.
- Double-click flips the item's side (`above` ↔ `below`) and re-renders the
  connector. Scene items only open the editor; missing scenes and notes show
  nothing else. Missing scenes (`is-missing`) carry an honest `missing` badge +
  opacity, and clicking one shows the honest status line (never the editor).

## Right-click

- **Both paths** suppress the native menu (`contextmenu` → `preventDefault` on
  every target). On an empty line/canvas: `Add scene…` / `Add note…` menus.
  On an item body: one-item `Remove from timeline…` menu. **Never a browser
  menu anywhere on the canvas.**
- Scene prompt uses the same `createItem('scene', title)` path as the rail
  (manifest-append-first): on success → commit (seed + new item, side "above",
  fresh id `scene:{title.lower}`); on refusal → inline error, no timeline item
  created.
- Note prompt is inline (no browser `prompt()`), 1–500 chars, clamped to
  `clampNewX` relative to same-side neighbors. Everything commits through
  `onCommit` exactly once per action.

## Click / dblclick / drag gotcha (real pointer events)

Two things silently killed the click path in a real browser while synthetic
dispatches looked fine. Do not "fix" via synthetic dispatch — verify with a
real browser click:

1. `e.preventDefault()` on `pointerdown` suppresses all following mouse events
   (click, dblclick). It must not be called in the card press branch.
2. `canvas.setPointerCapture()` at pointerdown retargets the click/dblclick to
   the canvas wrapper, so `closest('.timeline-item')` returns null. Capture is
   set ONLY once the drag crosses the threshold (pointermove), not at press.
   Panning capture stays at press (pan path has no card click to retarget).

## Numeric constants

- `ITEM_WIDTH` = 200 px; `ITEM_GAP_MARGIN` = 12 px; `MIN_GAP` = `ITEM_WIDTH + GAP` = 212
  px (constrains same-side neighbors).
- Zoom [0.25, 3], wheel factor `exp(-deltaY * 0.0015)`.
- Click timer 240ms (clears on double-click); post-drag click suppression 250ms.
- Drag threshold 4px intent, 2 events per pointermove (mutual exclusion via
  `dragging` / `moved` state).

## Failure mode notes

- A PUT that lands after an external actor rewrote the sidecar → 409 → notice
  bar with a "Reload from disk" button. Reload re-mounts from the fresh file;
  in-memory items are replaced by disk (the local pending seed never resurrected).
- If GET fails (network / project closed under us), keep provisional seed and do
  NOT write over disk; status line reports (or stays silent per canvas state).

## Act delimiters (ruler)

- The ruler is viewport-space (child of `.timeline-main`, not the world):
  44px tall, never pans/zooms. Divider lines live in the world (full-height,
  pan/zoom with the track). Handle screen x is recomputed from world x on
  every `applyTransform()`: `screenX = pan.x + worldX * zoom`, where worldX
  is the midpoint between the two neighbouring scene items' `x` values.
  Ruler labels are centred on their act's on-screen segment and hidden when
  the segment is narrower than 120px.
- Handle drag follows the card gotchas: no `preventDefault()` and no
  `setPointerCapture()` on `pointerdown`; capture only once the 4px threshold
  is crossed (window listeners, so the drag survives leaving the handle).
  On pointerup the break snaps to the nearest scene gap, clamped to its
  neighbours (each act keeps ≥1 scene); exactly one PUT, only when the
  value changed. `←`/`→` on a focused handle moves the break one scene and
  commits, then refocuses the re-rendered handle. Handle count is fixed in
  v2 (no add/remove acts).
