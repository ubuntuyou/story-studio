# Gate: Timeline v2 — C5 combined layout, draggable act delimiters, four theme styles

Companion to `TICKET-timeline-v2.md` (APPROVED 2026-12-20; decisions
O1–O5 all resolved as recommended: drop POV, migrate v1 on read,
click selects / Enter opens, seed 3 acts with fixed handle count,
thinnest-act flagged only under the half rule). The build is done when
every box is checked. The agent verifies behaviour with tests and a
browser pass against a temp fixture (never the real vault); the owner
marks the experience gates.

Scope: `web/timeline.js`, `web/app.js`, `web/api.js`, `web/style.css`,
`server/timeline.js`, `test/timeline.test.js`, `DISCOVERY_timeline.md`.
Sidecar format v1 → v2 (§1 of the ticket). No `web/editor.js`,
`web/bundle.js`, `web/theme.js`, `web/index.html`, manifest, or
dependency change. `npm run check` must stay green.

## Data model (v2)

- [x] Sidecar v2 round-trip: PUT with `acts` writes
      `{ version: 2, items, acts }`; GET returns them; acts-only
      change writes (changed: true); identical re-PUT is a no-op.
- [x] Acts validation: non-integer, duplicate, `0`, `>= sceneCount`,
      non-array, and acts-with-1-scene all refuse with 400 and write
      nothing; boundary values `[1]` for 2 scenes and `[]` for 0/1
      scenes accept.
- [x] v1 migration: a v1 fixture file loads with derived thirds
      acts; the next commit writes v2; version 3 (or other) still
      refuses `version-unsupported`.
- [x] Seeding: `seedTimeline` returns `{ items, acts }`; acts for
      0/1/2/5/6 scenes are `[]`, `[]`, `[1]`, `[1, 3]`, `[2, 4]`
      (even-thirds rule); viewing never writes a file.
- [x] Clamping on load: stored `acts` out of range for the current
      scene set is clamped in memory and persisted only on the next
      commit.

## Interaction

- [x] Delimiter drag (real pointer events): handle snaps to a scene
      gap, commits exactly one PUT, ruler labels and act balance
      recompute; dragging past a neighbour clamps (no empty act);
      `←`/`→` on a focused handle moves one scene and commits;
      handle stays 44px and stays under the cursor through pan/zoom.
- [x] Selection: click selects (no editor opens); `Enter` and the
      panel button open the editor; Flip commits once and
      re-renders; note pill opens the panel editor and Save commits
      once; empty canvas click clears selection.
- [x] Cards show number, glyph status, excerpt, words, edited date
      in all four styles; missing scenes are dimmed and
      non-openable in all four styles.
- [x] Right panel: act balance matches hand-computed words/done
      for a fixture; Needs attention lists missing, then zero-word,
      then thinnest-act (only under the half rule), capped at 6;
      clicking an entry selects and centres the scene.
- [x] Existing behaviour preserved: pan/zoom clamps, item drag
      non-overlap, right-click add/remove, stale-mtime 409 notice
      with Reload, per-project reset (R-H15 green).

## Theme styles

- [x] All four styles × light/dark (via the settings menu, not OS
      emulation) render the timeline distinctly per ticket §5:
      Corkboard tints/pins/tilt, Editorial ruled/no-shadow/small-caps,
      Nocturne gradient/glow, Classic flat.
- [x] No `prefers-color-scheme` remains in `web/style.css`; no
      hard-coded colours in the new timeline rules outside the
      Corkboard tint cycle; no new tokens added.
- [x] 44px handle target; readable text ≥14px (12px uppercase kind
      label exception); status never colour-only.

## Documentation

- [x] `DISCOVERY_timeline.md` updated in the same change: v2 format,
      acts validation, migration, ruler coordinate model,
      click-select change.
- [x] `npm run check` green; browser pass against a temp fixture
      only (never the real vault).

## Owner review

- [x] Owner signs off the C5 look in all four styles (light + dark) — signed off by the owner 2026-12-20.
      against a fixture project, including dragging a delimiter and
      selecting a card/note in each.
      (Agent note: the inspector now replaces the existing right panel
      instead of a 340px in-stage column, per owner direction 2026-12-20.)
