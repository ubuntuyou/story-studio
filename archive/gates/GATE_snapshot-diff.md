# Gate: Snapshot diff — what changed since the last checkpoint

Companion to `TICKET-snapshot-diff.md` (APPROVED 2026-12-18 — owner confirmed all defaults).
The build is done when every behavior/QA box is verified; owner marks the experience gates.

Scope: server (`server/snapshots.js` compare + route) and frontend (modal + snapshot-list affordances).
No dependency; no vault writes.

## Behavior acceptance tests

- [x] `GET /api/snapshots/diff?rel=<rel>&vs=current|previous` returns per-scene deltas (snapshot vs current/previous) + whole-book total; delta column first.
- [x] Both affordances: "Compare" on every row; "vs prev" on the latest snapshot row.
- [x] `missing` scenes shown honestly with delta vs snapshot words, note "missing"; `unchanged` rows included.
- [x] Unknown/bad rel (both modes) and missing header → honest 400, no vault access beyond reading.
- [x] Diff renders in a modal over the list from a live API response (Team-verified light + dark on a temp fixture).

## Tests / QA

- [x] Unit tests for compare logic (incl. missing scene, unchanged, added scenes, vs-previous mode).
- [x] API round-trip (200/400) incl. File Change + honest missing row.
- [x] Browser pass light + dark on temp fixture (row → modal → result render); light + dark screenshots in docs/evidence/ (diff-light.png, diff-dark*.png).

## Owner review

- [x] Owner: modal location + column order acceptable; restore path unchanged (regression green). Owner signed off 2026-12-18.
