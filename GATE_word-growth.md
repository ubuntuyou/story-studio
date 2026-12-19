# Gate: Word-growth visual — total vs target over snapshots

Companion to `TICKET-word-growth.md` (APPROVED 2026-12-18 — owner confirmed all defaults).
The build is done when every box is checked. The agent verifies behavior with tests and a
browser pass against a temp fixture (never the real vault); the owner marks the experience gates.

Scope: frontend (topbar pill-zone popover; client-derived from `GET /api/project` + `GET /api/snapshots`).
No dependency; no vault writes.

## Behavior acceptance tests

- [x] Popover renders current total + target fill + line/strip chart across snapshots (createdAt, left→right), current point highlighted. *Verified in the browser on the word-growth fixture (light + dark) — docs/evidence/word-growth-{light,dark}.png.*
- [x] Target unset → no fill line, no fake numbers; no snapshots → honest "No snapshot yet" state. *Verified: deleted the fixture's `.snapshots`, reloaded, opened the popover — "No snapshot yet" with no chart.*
- [x] Chart refreshes on project/snapshot refresh; nothing cached client-side. *Verified: created a snapshot through the panel UI, clicked the pill — chart updated (1 snapshot) without reload.*
- [x] Studio-external writes documented as invisible. *Footnote in every popover open.*

## Tests / QA

- [x] Unit tests for the client chart-data derivation. *test/growth.test.js — 7/7 green.*
- [x] Browser pass with 2+ snapshots + target set on temp fixture (light + dark). *docs/evidence/word-growth-light.png / -dark.png.*

## Owner review

- [x] Owner: topbar-popover placement acceptable; no timeline motion outside snapshots claimed. Owner signed off 2026-12-18.
