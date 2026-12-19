# Gate: Character continuity index — global "where does this character appear"

Companion to `TICKET-character-continuity.md` (APPROVED 2026-12-18 — owner amended Q1: right panel, two tabs).
The build is done when every box is checked. The agent verifies behavior with tests and a
browser pass against a temp fixture (never the real vault); the owner marks the experience gates.

Scope: frontend (right-panel tab layout: Metrics | Characters — Characters tab hosts characters-in-scene + global index).
No dependency; no vault writes. Option A (client-derived from `GET /api/project`) unless build proves awkward.

## Behavior acceptance tests

- [x] Right panel gains **two tabs**: "Metrics" (book-level metrics — e.g. book total + daily goal; exact assignment per build) and "Characters" (characters-in-scene + global continuity index). Existing right-panel sections move into the correct tab; nothing dropped.
- [x] Characters tab renders the global index: one row per character, scenes-used count (`N / M scenes`), clickable scene chips (open the scene).
- [x] Zero-scene characters shown honestly with "Not listed in any scene"; nothing hidden.
- [x] Index refreshes on `refreshProject()`; no client cache.

## Tests / QA

- [x] Unit tests for the derived index (counts, zero scenes, missing scenes).
- [x] Browser pass light + dark on temp fixture (tab switch, chip open, refresh).

## Owner review

- [x] Owner: two-tab layout acceptable; metrics-tab content as built. Owner signed off 2026-12-18.
