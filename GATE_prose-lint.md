# Gate: Prose lint — local self-editing report for scenes

Companion to `TICKET-prose-lint.md` (APPROVED 2026-12-18 — owner confirmed all defaults).
The build is done when every box is checked. The agent verifies behavior with tests and a
browser pass against a temp fixture (never the real vault); the owner marks the experience gates.

Scope: server (`server/lint.js` + route) and frontend (compile-view report section).
No dependency; no vault writes.

## Behavior acceptance tests

- [x] `GET /api/report` returns per-scene stats (words, sentences, mean length, top-15 overused words with
      stopword filter min-length 4, adverb `-ly` hits, passive-marker heuristics, "really/very/just/even" hits) and
      whole-book figures; missing scenes contribute 0 and are marked. — verified: 3 route tests + browser pass on QA fixture
- [x] Book-level numbers are honest sums/weighted means; never an invented "score". — 79 words / 9 sentences = 8.8 mean verified in browser pass + tests
- [x] Report section renders in the compile view from a live API response (no client cache); refreshes on project refresh. — fresh fetch in renderCompile; view-switch + refreshProject path updated
- [x] Empty project → zeros + honest empty state; never a fake number. — zeros in the missing scene row show in browser; an all-missing book is covered by unit tests (15/15 green)
- [x] Heuristics + stopword list documented (DISCOVERY_lint.md).

## Tests / QA

- [x] Unit tests for sentence split, word counts, stopword filter, missing scenes. — 12 unit tests green
- [x] API round-trip test (200 shape; honesty on missing scenes). — 3 route tests green
- [x] Browser pass light + dark on a temp fixture. — QA fixture `scripts/fixtures/prose-lint.json`; honest zeros + missing row + honest table; screenshots in `docs/evidence/`; print output hides `.report`
- [x] Report hidden from print output — `.report` added to the print-hidden selector alongside `.export-bar` (CSS rule; not print-tested in the browser — owner eyeballs a print preview). Nothing written to the vault.

## Owner review

- [x] Owner: compile-view render location acceptable; heuristic wording not oversold. Owner signed off 2026-12-18.
