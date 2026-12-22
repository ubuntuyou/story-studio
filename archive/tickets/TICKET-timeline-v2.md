# TICKET: Timeline v2 — C5 combined layout, draggable act delimiters, four theme styles

Status: **done** — built and owner-signed off 2026-12-20 (`GATE_timeline-v2.md` all boxes checked). **Approved 2026-12-20** (owner ruled on all open decisions O1–O5:
all go with the recommended options; see "Decisions" below).
`GATE_timeline-v2.md` created with the approval. Build in a fresh session.
Owner approved the C5 mockup look on 2026-12-20 (draggable act
delimiters, C2 scene/note layout, C4 right panel).

Scope: `web/timeline.js`, `web/app.js`, `web/api.js`, `web/style.css`,
`server/timeline.js`, `test/timeline.test.js`, `DISCOVERY_timeline.md`.
No `web/editor.js`, `web/bundle.js`, `web/theme.js`, `web/index.html`,
manifest, dependency, or vault-format change. The timeline sidecar
format changes (v1 → v2, §1) — that is the one data change, and it is
the reason this is not a frontend-only ticket.

## Context

The timeline today (`TICKET-timeline.md`, `GATE_timeline.md`) is a
pan/zoom canvas: one baseline, bare cards (title + "Scene"), notes as
cards, right-click-only adding, double-click side-flip. Mockups were
built in `docs/mockups/timeline/` (one theme, Nocturne light): C1
Story Spine, C2 Rich cards + Inspector, C3 Find & Frame, C4 Shape of
the story. The owner chose the **C5 Combined** mix:

- **C1 act delimiters**, made **draggable** from a grip handle at the
  top of the panel (the audio/video-editor ruler pattern), snapping
  to gaps between scenes.
- **C2 layout**: rich scene cards (number, status, excerpt, words,
  edited) above/below the line; notes as pills on the baseline.
- **C4 right panel**: selection detail, act balance bars, "Needs
  attention".

The four app themes (`corkboard`, `editorial`, `nocturne`, `classic`)
already exist as token blocks + per-style structural rules in
`web/style.css` (see `TICKET-corkboard-themes.md`). The timeline
today has only generic rules plus one dark-mode media query. This
ticket gives the timeline its own per-style treatment in all four
styles, keyed off `html[data-theme-style]` only, exactly like the
corkboard cards. C3 (search, zoom UI, minimap) and C4's ghost
slots / gap washes were dropped in the C5 mix and stay out of scope.

## Problem

- Acts do not exist: scene order is visible only as x positions, and
  the mockup's even-thirds split breaks on scene counts not divisible
  by 3.
- Cards carry no information a writer scans for (words, status,
  excerpt); notes look like scenes.
- Clicking a scene opens the editor immediately, so there is no place
  to inspect, flip, or edit a note without a popover.
- The timeline ignores the theme system: one generic look in every
  style, one remaining `@media (prefers-color-scheme: dark)` block.

## Expected behavior

### 1. Data model: sidecar v2

File format becomes `{ "version": 2, "items": [...], "acts": [2, 4] }`.

- `acts` is an array of **cumulative scene counts**: `[2, 4]` means
  Act I holds the first 2 scenes, Act II the next 2, Act III the
  rest. It counts **scenes only** (sorted by `x`); notes never count.
  `acts: []` means a single act. Act names are **derived** from
  position (Act I, II, III, … via roman numerals) — no naming UI in
  v2. `acts` is written on every commit, including acts-only changes
  (byte-identity no-op detection covers "nothing changed").
- Validation (`server/timeline.js`, `validateTimelineActs`): `acts`
  must be an array of integers, strictly increasing, each in
  `1 .. sceneCount - 1` where `sceneCount` is the number of
  `kind: 'scene'` items in the same document. With 0 or 1 scenes,
  `acts` must be `[]`. Non-array, non-integer, duplicate, or
  out-of-range values refuse the whole document (400, nothing
  written) — the existing whole-file refusal discipline.
- `serializeTimeline(doc)` writes `{ version: 2, items, acts }` in
  that key order; `emptyTimeline()` returns `{ version: 2, items: [],
  acts: [] }`; `VERSION` becomes `2`.
- **v1 migration (O2, recommended):** `parseTimeline` accepts
  `version: 1` files, derives `acts` by splitting scenes as evenly
  as possible into 3 acts (`floor(n/3)`, `floor(2n/3)`, deduped and
  clamped — 0 or 1 scene → `[]`, 2 scenes → `[1]`), and returns
  `acts` alongside `items`. The next PUT writes v2. This is the one
  exception to the "version-unsupported refusal" rule; it exists
  because refusing v1 would break every existing timeline on first
  commit. Any other version still refuses with
  `version-unsupported`. `getTimeline` returns `{ items, acts,
  mtimeMs }`.
- **Seeding:** `seedTimeline(scenes)` returns `{ items, acts }`
  (items as today: manifest order, `x = 300 + i * 340`, alternating
  sides). Seed acts use the same even-thirds rule. Seed is in-memory
  only, never persisted — unchanged invariant.
- **Clamping on load:** if a stored `acts` is out of range for the
  current scene set (scenes added/removed elsewhere), clamp it in
  memory to a valid strictly-increasing sequence (drop invalid
  entries, then clamp each remaining break into range in order).
  The clamped value is persisted on the next commit, not on open.
- `web/api.js`: `getTimeline()` returns `{ items, acts, mtimeMs }`;
  `putTimeline({ items, acts }, expectedMtimeMs)` sends both.
  `app.js` `timelineCommit(items, acts)` and `state.timelineActs`
  (per-project key, reset in `resetProjectState()` — R-H15 test
  must stay green).

### 2. Client model and layout

- `mountTimeline(container, ctx)` gains `sceneMeta` — a
  title-keyed (lowercase) map built by `app.js` from
  `state.project.scenes`: `{ wordCount, status, excerpt, synopsis,
  mtimeMs, missing, characters }`. `timeline.js` stays pure: it
  never reads `state` or fetches; it renders cards from `sceneMeta`,
  falling back to title-only + `0 words` when a title is absent.
  Status is mapped **exactly** as `renderCorkboard()` does today
  (`done`/`complete`/`final` → `✓ Done`; `wip` → `◐ In progress`;
  anything else → `○ <raw status or "unmarked">`). If that mapping
  is duplicated, a comment in both places points at the other.
- The inspector replaces the app's existing right panel (`#panel`)
  while the timeline is active: `timeline.js` renders Selection /
  Act balance / Needs attention into `ctx.panelRoot`, hiding the
  Metrics/Characters tab panes until `destroy()` restores them.
  (Owner override 2026-12-20 of the original 340px in-stage column;
  `web/index.html` still untouched.)
- Scene order for acts, numbering, and balance is the `x`-sorted
  scene items — not array order. Cards keep their existing
  above/below sides; the number is the scene's rank in that order
  (zero-padded, derived at render time, never cached).
- **Card content (C2):** number, kind label, status pill (glyph +
  text, never colour-only), title, excerpt clamped to 2 lines,
  meta row (`<n> words` · `Edited <short date from mtimeMs>`).
  Missing scenes: dimmed, dashed/danger treatment per style, no
  editor open. **Notes:** pills on the baseline showing `✎ <text>`
  clamped to 2 lines, visually distinct from cards in every theme.
  Card meta text is ≥14px (the mockup's 12–13px micro-labels are
  raised in the build); the kind label is the one exception at
  12px uppercase, matching the corkboard `.card-num` precedent.
- **Selection:** clicking a card or note pill selects it (highlight
  ring) and fills the panel; clicking empty canvas clears the
  selection. Selection is view state only — no commit. (O3: this
  replaces click-to-open; `Enter` on a focused scene card opens the
  editor, and the panel's "Open in editor" button does too.)
- Pan/zoom, item drag along the line with same-side clamping,
  right-click menus (add scene / add note / remove), and the
  stale-mtime notice all stay as built. Dragging an item changes
  `x`, so act assignment and numbers recompute on commit. The
  note-edit popover is replaced by the panel's inline editor (§4).

### 3. Draggable act delimiters (the ruler)

- A ruler strip (44px tall, viewport-fixed at the top of the canvas
  area, scrolling with neither pan nor zoom) shows one act label per
  act (`Act I · 2 scenes · 5,286 words`) centred on that act's
  on-screen segment, hidden when the segment is narrower than
  120px on screen. Divider lines run full-height in world space
  (they pan and zoom with the track).
- Each boundary has a 28×44px grip handle at the top of the panel
  (the audio/video-editor marker): `cursor: ew-resize`, focusable,
  `aria-label` naming the boundary (`Act I / Act II divider — drag,
  or use arrow keys`). The handle's screen position is recomputed
  from world x on every `applyTransform()` (`screenX = pan.x +
  worldX * zoom`), where the boundary world x is the midpoint
  between the two neighbouring scene items' `x` values.
- Dragging moves the handle freely; on pointerup it snaps to the
  nearest scene gap and commits **exactly one** PUT (acts-only
  commits use the same stale-mtime guard). Clamp: each act keeps at
  least one scene; a handle cannot cross its neighbours. Dragging
  below the threshold (4px, the existing drag threshold) is a
  click and commits nothing. Keyboard: `←` / `→` on a focused
  handle moves the break one scene and commits; focus returns to
  the re-rendered handle.
- Pointer handling follows the existing gotchas in
  `DISCOVERY_timeline.md`: no `preventDefault()` on the handle's
  `pointerdown` that would kill follow-up events, pointer capture
  only once a drag is committed.

### 4. Right panel

Sections, top to bottom:

1. **Selection.** Scene: title, status pill, excerpt, word count,
   POV field *dropped* (O1 — no such field exists), characters
   (names, if any), last edited, side, "Open in editor" and
   "Flip above/below" buttons (flip commits once, same path as
   double-click). Note: inline textarea (max 500 chars, existing
   bound) with Save / Cancel; Save commits once. Empty state:
   "Select a scene or note pill to inspect it."
2. **Act balance.** One row per act: name, word total, done count
   (`<done>/<scenes> done`), and a bar (fill = words / largest act
   word total, so the thickest act is 100%). Recomputed from the
   current breaks and `sceneMeta`.
3. **Needs attention.** Deterministic, no hard-coded narrative:
   (a) each missing scene item ("<title> is missing — restore or
   re-add the scene"); (b) each scene with `wordCount === 0` and
   not missing ("<title> is unwritten"); (c) if there are ≥2 acts
   and the thinnest act's words are less than half the thickest
   act's, "Act N is the thinnest". Clicking an entry selects the
   scene and pans the canvas so it is centred. The list is capped
   at 6 entries; an empty list shows "Nothing needs attention."

### 5. Four theme styles

All timeline styling is token-driven, keyed off
`html[data-theme-style]` only (mode differences are token-only,
except Nocturne's glow via the existing `--glow` token). No new
tokens, no new `@media (prefers-color-scheme)` rules, no hard-coded
colours except the Corkboard paper-tint cycle, which the
corkboard already hard-codes. Status pills reuse the
`--done-*` / `--wip-*` / `--unmarked-*` tokens; missing uses
`--danger`. Selected state is a 2px `--accent` ring in all styles
(plus the style's own emphasis below). Handles are 44px tall in
every style; divider lines use `border-left: 2px dashed` except
where a style says otherwise.

- **Corkboard.** Canvas gets the board dot texture (the `.stage`
  treatment). Cards: paper-tint cycle by scene number (`:nth-child`
  on the card wraps, same four tints as corkboard), slight
  alternating tilt (`-1.2°` / `1.1°` / `-0.5°`, reset to `0deg` on
  `:hover` / `:focus-within`), push-pin on the node (node becomes a
  pin: radial-gradient red, as on corkboard cards), tape strip on
  the card top. Divider lines: dashed `--line`, not accent. Handle:
  paper tab (`--surface-2`, `--line` border) with a pin dot via
  `::after`. Note pills: `--surface-2`, dashed `--muted` border,
  italic. Missing: inset 2px `--danger` ring (corkboard card
  precedent). Panel: `--chrome` background, `--line` hairlines.
- **Editorial.** No shadows anywhere. Cards: ruled background
  (`linear-gradient` every 32px, as corkboard), 4px `--accent`
  left rule, serif titles, large serif numerals in `--accent`,
  uppercase small-caps status and panel headings, italic excerpt,
  `border-radius: 2px` via tokens. Baseline: 1px solid
  `--text` (not `--accent`). Ruler labels small-caps; handle: a
  square 28×44 tick in `--accent` (no radius, no shadow). Divider
  lines: solid 1px `--line` with a 12px `--accent` segment at the
  top. Note pills: plain text, 3px `--accent` left rule, no border
  or background tint. Missing: `--danger` left rule instead of
  `--accent`. Balance bars: hairline track, square ends.
- **Nocturne (Ink & Ember).** Canvas: ember radial glow via
  `--glow` (stronger in dark, token-only). Cards: `--surface` →
  `--surface-2` diagonal gradient with inset gold hairline
  (`rgba(232, 145, 79, 0.25)`, the corkboard precedent), italic
  serif titles, ember numerals. Handle: `--accent` tab with ember
  glow shadow. Divider lines: dashed `--accent` at 0.55 opacity
  with a glow drop shadow. Node: `--accent` ring, done nodes filled
  `--accent`. Selected card: ember ring + glow shadow. Note pills:
  `--surface-2` background, dashed `--accent` border, italic.
  Panel headings serif italic; balance bars use a
  `--surface-2` track with `--accent` fill.
- **Classic.** No bespoke rules — the token-only baseline, exactly
  as Classic corkboard cards. Cards: `--surface`, 1px
  `--line`, `--shadow`, `--radius` (10px). Baseline: 3px
  `--accent` at 0.55 opacity (today's treatment). Handle: plain
  `--accent` tab, `--btn-radius` corners, no shadow. Divider
  lines: dashed `--accent` at 0.55 opacity. Note pills:
  `--surface-2`, dashed `--muted` border. Missing: 0.45 opacity
  plus `--danger` "missing" badge (today's treatment).

### 6. Files

- `server/timeline.js` — v2 format, acts validation, v1 migration,
  `seedActs` helper (or a shared even-thirds helper used by both
  server migration and `seedTimeline` — prefer one implementation
  in `web/timeline.js` for seeding and a duplicate-free copy in
  server for migration; do not import `web/` from `server/`).
- `web/timeline.js` — ruler/handles, selection, panel, rich cards,
  note pills, acts in commit path, `seedTimeline` returns
  `{ items, acts }`.
- `web/app.js` — `sceneMeta` construction, `state.timelineActs`,
  `timelineCommit(items, acts)`, `resetProjectState()` key,
  `putTimeline` call shape.
- `web/api.js` — `getTimeline` / `putTimeline` carry `acts`.
- `web/style.css` — timeline section rewrite + four
  `html[data-theme-style="…"]` timeline blocks; remove the
  dark-mode timeline media query (last one in the file).
- `test/timeline.test.js` — acts validation, migration, round-trip,
  seed acts. Client behaviour is browser-verified (no jsdom harness
  exists for `timeline.js`); `npm run check` must stay green.

## Acceptance criteria (for the future session)

- [ ] Sidecar v2 round-trip: PUT with `acts` writes
      `{ version: 2, items, acts }`; GET returns them; acts-only
      change writes (changed: true); identical re-PUT is a no-op.
- [ ] Acts validation: non-integer, duplicate, `0`, `>= sceneCount`,
      non-array, and acts-with-1-scene all refuse with 400 and
      write nothing; boundary values `[1]` for 2 scenes and `[]`
      for 0/1 scenes accept.
- [ ] v1 migration: a v1 fixture file loads with derived thirds
      acts, the next commit writes v2; version 3 (or other) still
      refuses `version-unsupported`.
- [ ] Seeding: `seedTimeline` returns `{ items, acts }`; acts for
      0/1/2/5/6 scenes are `[]`, `[]`, `[1]`, `[1, 3]`, `[2, 4]`
      (even-thirds rule); viewing never writes a file.
- [ ] Delimiter drag: real pointer drag of a handle snaps to a
      scene gap, commits exactly one PUT, balance and ruler labels
      recompute; dragging past a neighbour clamps (no empty act);
      `←`/`→` on a focused handle moves one scene and commits;
      handle stays 44px and stays under the cursor through pan/zoom.
- [ ] Selection: click selects (no editor opens); `Enter` and the
      panel button open the editor; Flip commits once and
      re-renders; note pill opens the panel editor and Save
      commits once; empty canvas click clears selection.
- [ ] Right panel: act balance matches hand-computed words/done
      for a fixture; Needs attention lists missing, then
      zero-word, then thinnest-act (only under the half rule), and
      clicking an entry selects and centres the scene.
- [ ] Cards show number, glyph status, excerpt, words, edited
      date in all four styles; missing scenes are dimmed and
      non-openable in all four styles.
- [ ] All four styles × light/dark (via the settings menu, not OS
      emulation) render the timeline distinctly per §5: Corkboard
      tints/pins/tilt, Editorial ruled/no-shadow/small-caps,
      Nocturne gradient/glow, Classic flat. No
      `prefers-color-scheme` remains in `web/style.css`; no
      hard-coded colours in the new timeline rules outside the
      Corkboard tint cycle.
- [ ] Existing behaviour preserved: pan/zoom clamps, item drag
      non-overlap, right-click add/remove, stale-mtime 409 notice
      with Reload, per-project reset (R-H15 green).
- [ ] `npm run check` green; browser pass against a temp fixture
      only (never the real vault).

## Out of scope

- C3: search, filter chips, zoom controls, minimap, Fit.
- C4 ghost slots and gap washes (unwritten is signalled by card
  pill + panel, not by slots).
- Adding or removing acts (handle count is fixed at seed in v2);
  naming acts; act colours.
- POV field or any scene-model change; status vocabulary changes.
- Card drag-to-reorder as a distinct gesture (item drag along the
  line already exists and re-derives acts).
- Keyboard navigation beyond handle arrows and `Enter`-to-open.

## Decisions (owner, 2026-12-20 — all resolved; build may proceed)

- **O1 — POV. RESOLVED: recommended.** The scene model has no POV field (only
  `characters`). Mockup cards show "POV Áine". Recommended: drop
  POV; cards show words + edited, panel shows characters.
  Alternative: show the first character as "POV" — rejected unless
  the owner confirms that is what the field means.
- **O2 — v1 migration. RESOLVED: recommended.** migrate v1 on read (thirds
  acts), first PUT writes v2. Alternative: refuse v1 like other
  versions (every existing timeline breaks until hand-edited).
- **O3 — Click behaviour. RESOLVED: recommended.** click selects, `Enter` /
  panel button opens the editor (replaces click-to-open from
  `GATE_timeline.md`). Alternative: keep click-to-open and use a
  modifier or long-press for selection.
- **O4 — Act count. RESOLVED: recommended.** seed 3 acts (even thirds);
  handle count fixed in v2, add/remove acts deferred. Alternative:
  seed with no dividers until the user creates one.
- **O5 — Thinnest-act rule. RESOLVED: recommended.** flag only when the
  thinnest act has less than half the thickest act's words.
  Alternative: always flag the thinnest act, or drop the rule.

## Constraints / design notes

- One commit per user action (existing invariant): one delimiter
  drag, one flip, one note save, one item drag → one PUT. The
  pending-seed guard (`timelineReady`) applies to acts commits too.
- Acts are derived from `x`-sorted scenes at render time; never
  stored per item. If two scene items share an `x` (possible only
  via a hand-edited file), order falls back to file order.
- The ruler is viewport-space and must be repositioned on every
  `applyTransform()` — forgetting this is the most likely visual
  bug; the gate's pan/zoom handle check exists for it.
- 44px targets and ≥14px text (ui-guidelines R2/R3); status is
  never colour-only (§2). Handles are the only new 44px target.
- Update `DISCOVERY_timeline.md` in the same change: v2 format,
  acts validation, migration, ruler coordinate model, and the
  click-select change.

## Notes / gotchas

- `sceneMeta` is built from `state.project.scenes` at mount time;
  after `timelineAddScene` the project refreshes, so the view must
  re-mount (existing `mountTimelineView` path) or rebuild the
  meta map — do not render cards from stale meta after an add.
- `renderCorkboard()`'s status mapping is local to that function;
  extracting it is tempting but out of scope — duplicate the three
  branches with cross-pointing comments, or extract only if the
  extraction is a pure function with no other caller changes.
- The timeline dark media query is the last block in
  `web/style.css` (line ~2199); deleting it is part of §5, not a
  separate cleanup.
