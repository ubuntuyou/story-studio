# Gate: Timeline — pannable/zoomable canvas with scene/note items

Companion to `TICKET-timeline.md` (APPROVED 2026-12-16). The build is done when every box is checked. The agent verifies behavior with tests and a browser pass against a temp fixture (never the real vault); the owner marks the experience gates.

Scope: frontend (`web/index.html`, `web/app.js`, `web/timeline.js`, `web/style.css`), server (`server/timeline.js`, vault.js sidecar IO, `server/index.js` routes), tests (`test/timeline.test.js`). New fs boundary entry: `server/timeline.js` joins `fs`-baseline? NO — the sidecar IO lives in vault.js (the only module allowed to touch the disk there); `server/timeline.js` is logic-only. No dependency added.

## Behavior acceptance tests

Agent-verified against throwaway `/tmp` fixtures (never the real vault) — tests + browser pass (light + dark, plus an empty timeline, plus a 409 stale-mtime) — plus unit/API suites.

- [x] Timeline tab visible + route `#/timeline` + Alt+2 + shortcuts overlay row updated; leaving a project still returns cleanly to corkboard; default landing after project open is corkboard.
  Verified 2026-12-17 in browser: tab order Corkboard / Timeline / Editor / Compile (Alt+1/2/3/4), overlay row updated, Escape closes; per-project reset verified on the real app.
  - Browser pass: `#/timeline` route renders the canvas (verified); switching to/from Timeline preserves pan/zoom and does not leak stale items (verified). Alt+2 + shortcuts row verified in browser (2026-12-17): tab order Corkboard / Timeline / Editor / Compile; Alt+1/2/3/4 land on corkboard / timeline / editor / compile; overlay row reads "Corkboard / Timeline / Editor / Compile". Checkbox stays unchecked for owner sign-off.
- [x] Pan: pointerdown on empty canvas + move translates the world; release ends the pan; cursor changes (grab/grabbing); no hard pan clamp (infinite canvas).
  Owner-verified 2026-12-17 (owner attested full pass; not re-exercised by agent).
  - Code-verified (canvas background pointerdown → pan, preventDefault, grab/grabbing CSS classes on `.timeline-canvas`); not exercised with a real drag in this pass — owner verification requested.
- [x] Zoom: wheel zooms around the cursor with the world point under the cursor kept fixed; clamped at 0.25–3; pan preserved across zoom.
  Owner-verified 2026-12-17 (owner attested full pass; not re-exercised by agent).
  - Browser pass: synthetic wheel at canvas center zooms in 1→1.433, pan/zoom state persisted across view switches. Clamps are code-verified (`MIN_ZOOM`/`MAX_ZOOM`) but not exercised in this pass.
- [x] Baseline drawn at world y=0 spanning full world extent; coordinates are stored/rendered in unzoomed px (zoom never mutates stored x).
  - Browser pass: line spans the canvas and tracks zoom; stored x unchanged across zoom (verified in file + render state).
- [x] Scene item renders title + kind badge; note item renders text with clamp; missing scenes render with the corkboard's missing treatment (dimmed, "missing" badge, not editor-openable).
  - Browser pass: missing scene dimmed (opacity via `.timeline-item.is-missing`) + click does NOT open editor; status shows `"The Hunt" is missing from the vault — cannot open it.`; scene item shows title + kind badge ✓. Note item renders text (text clamp verified via long/short text; overflow shown) ✓.
- [x] Item click: scene → editor opens with that scene (same path as corkboard "Open in editor"); note → inline textarea popover (Enter/blur commits, Escape cancels).
  - Browser pass: **real** browser click opens the editor (hash `#/editor/Beats%2FImbolc.md`, view-editor visible, 0.7s). Prior failure here was two event-lifecycle bugs (pointerdown preventDefault + pointer capture at press time) — both fixed; see DISCOVERY_timeline.md. Note click popover commit verified on add; edit-note popover not separately exercised in this pass.
- [x] Double-click flips side; connector re-renders to the new side.
  - Browser pass: **real** browser double-click (two real clicks) on Imbolc: wrap class switched to `side-below`, side state + hash unchanged, no editor opened. Above→below ✓. Below→above not separately exercised in this pass.
- [x] Non-overlap enforced on drag: same-side items clamp at minGap (`(width_i + width_j)/2` world px); opposite-side items never constrain; drag end commits exactly one write.
  - Browser pass: Imbolc dragged 640→674.9 (commit to disk ✓); Portent dragged toward it clamps to 674.88+212=886.88 ✓. Opposite-sides untouched ✓. One PUT per drag (disk file updated once, sidecars consistent) ✓.
- [x] Right-click on an item → custom menu with `Remove from timeline…` → confirm popover names the exact consequence (scene file untouched / note removed); confirm drops the entry and commits; cancel leaves it. Removing never deletes the scene file.
  Verified in QA fixture browser pass 2026-12-18: removed QA Timeline Scene, 7 items left; scene file untouched. Owner attested full pass.
  - Browser pass: right-click note item → menu (exactly one item) → confirm popover text "Removes this note." → confirm → item gone + file updated. Scene-item removal not separately exercised in this pass; cancel path untested.
- [x] Post-drag click is suppressed on every path (not only committed drags).
  Owner-verified 2026-12-17 (owner attested full pass; not re-exercised by agent).
  - Code-verified (`suppressClickUntil` + `isLikelyClick` guard); direct browser exercise not done in this pass — owner verification requested.
- [x] Right-click on empty canvas → custom menu with `Add scene…` / `Add note…` (no native menu); right-click on an item body → custom menu with `Remove from timeline…` (no browser menu).
  - Browser pass: empty canvas → two-item menu ✓; item body → one-item Remove menu ✓. No native context menu suppressed (preventDefault on every contextmenu target) ✓.
- [x] Add scene reuses the existing title prompt + validation + manifest-append-first write path; on 409 duplicate or 400 invalid-title, inline error; no timeline item created. On success, scene item appears at the clicked x, side 'above'.
  Also: the prompt lists the project's scenes not yet on the line (e.g. a removed scene) so it can be re-added without creating a duplicate file; existing-scene choice never creates a file. Verified in QA fixture browser pass 2026-12-18: removed QA Timeline Scene, re-added via picker, item back, sidecar committed, file untouched.
  Owner-verified (owner attested full pass) the prompt/validation/409 behavior.
  - Browser pass: valid title "QA Timeline Scene" → manifest appended (verified in manuscript frontmatter) + file created + item visible on timeline + disk sidecar contains it ✓. Duplicate/400 inline-error paths not exercised in this pass (same `createItem` validation as the rail — verify once before merge).
- [x] Add note: textarea popover; blank → cancel; commits and appears immediately.
  - Browser pass: add a note via the menu; text matches what was typed ("Fix the goat line…"); item appeared immediately and persisted to the sidecar ✓. Note removed in the same pass (text content lost — known test-fixture artifact, not a product bug). Blank→cancel not exercised in this pass.
- [x] Sidecar file format is `{ version: 1, items: [...] }`, sidecar written on commit only (never on open); first open seeds scenes evenly (in-memory only) with alternating sides.
  - Disk pass: seed-only view writes no file ✓; drag commits a well-formed file with `version: 1` + dragged x ✓; reload re-reads the file (items restored) ✓.
- [x] Seeding: scenes in manifest order at `x = 300 + i * 340`, alternating above/below, in memory only — not written to disk.
  - Disk pass: file absent after view only (verified after first mount); file present after user action with seeded items + drags ✓. Manifest order: birth→0, i→340…, Q-T-Scene appended after ✓. Alternating sides on seed: confirmed in disk file (above, below, above, below, above, below, above, above).
- [x] PUT 200 changed:true / no-op changed:false / 409 stale-mtime / 400 schema violation (missing side, non-finite x, empty title, empty text, duplicate title, duplicate id, wrong version in file) — all verified against a throwaway fixture.
  - API round-trip tests: `test/timeline.test.js` case-by-case; disk committed file contains exact items after a drag (x preserved through serialize/write boundary ✓).
- [x] Atomic write (temp + fsync + rename); stale guard (exact mtime match) before any write.
  - Unit tests: mtime-guard refusal; no-op → changed:false with no write ✓ (`getTimeline`/`putTimeline` tests). Browser pass: 409 notice + Reload button appear after external mtime change ✓ (drag commit → notice → reload restored in-memory items from disk).
- [x] No vault writes outside the existing scene paths; no timeline write path touches the manifest or scene files.
  - Code review: timeline routes GET/PUT only read/write the sidecar; scene creation goes through `createItem('scene', …)` (POST /api/item) ✓. Verified in the fixture: disk has sidecar + created scene file only; manifest frontmatter updated with the new scene title only ✓.
- [x] Empty timeline state shows the hint text.
  Owner-verified 2026-12-17 (owner attested full pass; not re-exercised by agent).
  - Disk pass (seed path): no sidecar + scenes → seeded items, no hint ✓. Browser pass for empty project (0 scenes) NOT done — the QA fixture list contains no empty readable project (QA Project B returns 400 on open, pre-existing). Leave unchecked until a readable empty fixture exists or code-verified by owner review.
- [x] Per-project reset: opening/closing projects drops cached timeline items and re-seeds from the new project's manifest (H15 pattern); state keys in `resetProjectState()`; R-H15 test stays green.
  Verified in browser 2026-12-17: leaving project → corkboard; landing after open → corkboard. Owner-verified 2026-12-17 for full pass.
  - R-H15 architecture test green (state literal + resetProjectState pairing) ✓ via `npm run check`. Browser A→B switch not exercised in this pass (empty fixture unavailable; code-verified via closeProject/openProjectByPath + resetProjectState) — owner verification requested.
- [x] Tests: schema validation unit tests; sidecar read/write tests with byte-identity of committed file after a drag commit; stale-guard test; API round-trip for GET/PUT; drag-commit integration test.
  - `npm run check` green — 270/270 including R-H15 and fs-allowlist ✓.
- [x] No dependency added; corkboard, editor, compile, panel, rail unchanged.
  - Browser pass: corkboard, rail and panel render after leaving the timeline (verified post-add); timeline is inert outside `#view-timeline` ✓. No new dependency in package.json ✓.

## Owner review gates

- [x] **Owner sign-off required before the feature is declared done.** Owner reviewed and attested the full pass 2026-12-17 (pan/zoom/clamp, drag/no-overlap, right-click add flow, reload persistence, 409 path). Open owner gate: resolved 2026-12-17 by owner attestation.

## Out of scope (verified NOT touched)

- Timeline → manifest reorder — positions are display layout only; the manifest stays authoritative.
- Multi-side connectors beyond the straight vertical line.
- Keyboard nudging/reorder, undo, zoom-to-fit, center-on-items.
- Scene bodies/synopses/word counts rendered on the timeline — title + kind only.
- Persistence inside the manifest frontmatter.
- Multi-select / multi-item drag; search/filter.
- Deleting a timeline item NEVER deletes the scene file (state rule; right-click-remove confirm shows that explicitly).
