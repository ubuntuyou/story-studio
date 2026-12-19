# TICKET: Snapshot diff — "what changed since the last checkpoint"

Status: **done** — built, verified, and owner-signed off 2026-12-18 (`GATE_snapshot-diff.md` all boxes checked). Originally approved 2026-12-18 — owner confirmed all defaults as written (modal render, delta first, both compare affordances). Companion gate: `GATE_snapshot-diff.md`
(created after owner approval). Snapshots are immutable; nothing here writes a vault file.

Scope: server (`server/snapshots.js` + route) and frontend (snapshot list gains "Compare").
No new dependency.

## Context

Snapshots exist (capture / list / restore) but read as an archive of states, not a
timeline of change. Aspiring authors need to see what a session of writing actually
bought or changed: which scenes grew, which shrank, by how much.

## Expected behavior

- On the snapshot list, each row gains a "Compare with current" affordance and the
  latest snapshot also gains "Diff against previous".
- Result view: per scene — title, words in the snapshot vs words now (delta), and a
  one-line note (`+137 words`, `unchanged`, `missing`). Whole-book total line included.
- `missing` scenes: file deleted since the snapshot — the snapshot had content; say so honestly.
- No paragraph-level diffing (a word-count delta + changed/unchanged status is enough for v1).

## Server contract (recommended, build-time)

- `server/snapshots.js`: new `compareSnapshot(dir, rel, { currentCounts })` — parses the
  payload (existing `getSnapshot`), compares body word counts to the current project model.
  No fs beyond reading; snapshot restore path unchanged.
- New route `GET /api/snapshots/diff?rel=<rel>` → `{ ok, snapshot: {...}, scenes: [...], total: {...} }`.
  `rel` is validated through the existing snapshot-path guard (400 on unknown / bad path).
- Frontend: `web/api.js` gains `diffSnapshot(rel)`; list rows gain the affordance; result renders
  in a panel section or modal (location TBD, Q1 below).

## Out of scope

- Paragraph/line-level diff. HTML diff view. Any vault writes.

## Acceptance criteria (for the future session)

- [x] Diff route returns per-scene deltas vs current state; honest `missing` and `unchanged` handling.
- [x] UI renders the diff from the API; no client-side cached fallback.
- [x] Tests: unit (compare logic incl. missing scene), API round-trip (200/400), browser pass on temp fixture (row compare → result panel).
- [x] Snapshots remain immutable; restore path unchanged (regression test stays green).

## Decisions record (owner, at sign-off)

- Q1 — **Render location**: modal over the snapshot list (default) vs a panel section.
- Q2 — **Default column order**: delta first (default) vs alphabetical by title.
- Q3 — **"Compare with current" vs "diff against previous"**: do we ship both or only one per row?

## Constraints

- No vault writes — read-only over `.snapshots/` and the working tree.

## Notes / gotchas

- Snapshot payloads may predate the local-time vs UTC display ambiguity — compare word counts only, not timestamps.
- Keep the compare function pure (pass `currentCounts` in) so unit tests don't need the disk.
