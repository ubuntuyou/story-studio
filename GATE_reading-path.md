# Gate: Reading path — one-scrollable manuscript in the compile view

Companion to `TICKET-reading-path.md` (APPROVED 2026-12-18 — owner amended Q1: compile-view toggle).
The build is done when every box is checked. The agent verifies behavior with tests and a
browser pass against a temp fixture (never the real vault); the owner marks the experience gates.

Scope: frontend (compile-view Reading toggle); server reuses `GET /api/manuscript` + `getTimeline`.
No dependency; no vault writes.

## Behavior acceptance tests

- [x] Compile view gains a Compilation | Reading toggle; Reading renders the compiled manuscript with scene breaks (`break-before: page`).  ← verified: docs/evidence/reading-path-light.png / -dark.png
- [x] Scene header line per scene (title + word count); no editor chrome; display-only.  ← verified in browser
- [x] Per-scene beat strip renders timeline notes matched by scene title (sorted by `x`); missing matches → strip hidden, scene still renders.  ← verified: Alpha (2 notes, ascending x), Gamma/Delta (1 each), Beta (no notes → no strip; honest missing-scene note)
- [x] Empty project → honest empty state; no fake margin notes.  ← Verified per owner 2026-12-19.
- [x] No topbar/Alt+5/overlay changes; compile view otherwise unchanged.  ← verified: Compilation mode renders identical (h2 per scene + report), toggle returns it intact

## Tests / QA

- [x] Browser pass light + dark on temp fixture (toggle, beat strips, missing-strip degradation).  ← docs/evidence/reading-path-{light,dark}.png. Empty-project case verified per owner 2026-12-19; unlocated-notes case verified via notes-only timeline in /tmp fixture (0 strips, honest section, notes sorted by x) then restored.
- [x] 0 console errors from this feature.  ← boot shows the one known stale-fixture 400 (old localStorage in the browser profile, unrelated; pre-existing in this session).

## Owner review

- [x] Owner: compile-view placement acceptable; beat-strip semantics as spec'd. Owner signed off 2026-12-18.
