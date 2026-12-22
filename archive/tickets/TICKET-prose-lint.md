# TICKET: Prose lint — local self-editing report for scenes

Status: **done** — built + verified 2026-12-18. Browser-verified on QA fixture; owner signed off 2026-12-18 (`GATE_prose-lint.md` all boxes checked). Companion gate: `GATE_prose-lint.md`
(created after owner approval). No build, no writes to any vault content.

Scope: server (`server/lint.js` new module + `server/index.js` route) and frontend
(new "Report" section — location TBD, interim: compile view). No new dependency.

## Context

Nothing today tells an aspiring author what their prose does to the reader.
The studio already reads every scene's body (excerpt + word count). This adds
an honest, local report — a numbers board, not a verdict.

## Expected behavior

- **Per scene**: sentence count, mean sentence length, overused words (top 15 by
  frequency, stopword-filtered, min length 4), adverb `-ly` hits, passive
  markers (`was/were/been` + past participle pattern — heuristic only),
  "really / very / just / even" hits.
- **Whole book**: same numbers summed / weighted across all scenes, including
  missing-scene honesty (missing scenes contribute 0 and are marked, never invented).
- Never renders zero silently; never claims a reading "score" or grade. Heuristic
  words and stopword list documented in the spec.

## Server contract (recommended, build-time)

- New `server/lint.js`: pure functions over scene bodies (`lintScene(body)`,
  `lintBook(scenes)`) — no fs access. Exported for unit tests.
- New route `GET /api/report` (project header `X-Project-Path`) →
  `{ ok, scenes: [{ title, words, sentences, meanSentenceLen, topWords, adverbs, passives, justWords }], book: {...} }`.
- Bodies are read fresh per request (no cache; the report may lag at most one edit).
- Strictly additive — no change to `GET /api/project` or compile.

## Out of scope

- Editor in-line squiggles or auto-fixes. A verdict/score, grammar checking, spelling.
  External AI review. Weighted per-paragraph analysis.

## Acceptance criteria (for the future session)

- [x] `GET /api/report` returns per-scene and whole-book stats; missing scenes marked honestly.
- [x] Heuristics documented in `DISCOVERY_lint.md` with the stopword list + patterns.
- [x] Report renders in the UI from a live API response (no client cache); zeros visible.
- [x] Tests: unit (sentence split, word counts, stopword filter, missing scene), API round-trip, browser pass on temp fixture.
- [x] No dependency added.

## Decisions record (owner, at sign-off)

- Q1 — **Where it renders**: compile view section (default) vs a separate topbar view vs a right-panel section.
- Q2 — **Which hits**: is passive-marker heuristic acceptable as-is, or do we drop it for adverbs only?
- Q3 — **Refresh**: fresh read per request (default) vs explicit "Refresh" button.

## Constraints

- No new dependency; no cloud; bodies are read at request time.
- Never modifies vault content. Reported numbers must never be dressed up as proofreading.

## Notes / gotchas

- Stopword list: standard literary stopwords (~60 words) — keep it in one place in `lint.js`, not scattered.
- Excerpt (not body) is NOT enough — stats need full bodies; budget for reading all scenes per request (small books; measure at build).
- The report must work with an empty project (`zero scenes` → zeros + honest empty state, never a fake number).
