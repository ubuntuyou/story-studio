# Discovery — lint.js (prose report heuristics)

Living notes on the prose-lint heuristics: `server/lint.js` (pure functions, no fs, no imports
from project.js — safe for unit tests and for the `architecture.test.js` fs-import rule).

The numbers are honest counts, not a verdict. Every one of these is a heuristic; see the failure
modes below before reading them as “writing feedback”.

## Boundary

- Pure functions: `lintScene(body)` and `lintBook(scenes)`. Bodies arrive de-frontmattered
  (they come from `readNote(...).body`) with code fences already visible to the regexes — the
  fence stripping happens inside lint.js, so the stats see no code. Do NOT pass raw frontmatter
  through.
- Nothing is cached. The route reads all bodies fresh per request (`buildProjectWithBodies`);
  the report can lag at most one edit behind the open editor.
- Missing scenes contribute zeros and are marked `missing: true` — never invented. Book-level
  numbers are honest sums / `words / sentences` weighted mean. No “score”, no grade.

## Heuristics

- **Sentences**: split on `. ! ?` (keeping the punctuation), then drop fragments with no letter
  or digit — headings, separators and stray marks are not sentences. Code fences are stripped
  first. Known misses: sentence-final punctuation inside dialogue tags (`"No!" She said.` splits
  extra), abbreviation periods (`e.g.` splits twice). Overcounts slightly; documented, accepted.
- **Words**: any token holding a letter or digit (apostrophes/hyphens inside tokens kept). Same
  rule as `web/app.js`'s `countWords` but over the prose region, not the whole file.
- **Mean sentence length**: `words / sentences`, rounded to 1 decimal, never invented (0 when
  0 sentences).
- **Top words**: frequency per body, filtered to stopword-free, ≥4 chars, ties broken
  alphabetically; book-level sums present scenes' counts (missing scenes contribute 0); limit 15.
  Stopword list lives in `STOPWORDS` (~60 literary words) — keep it in ONE place
  (`server/lint.js`), never scattered.
- **Adverbs**: tokens ending `ly`, length ≥ 4, EXCLUDING the really/very/just/even set (so the
  two categories never double-count). `really`/`very` etc. are counted honestly by the
  filler category.
- **Just words**: tokens in `JUST_WORDS` (`really`, `very`, `just`, `even`). Case- and
  punctuation-insensitive.
- **Passive markers**: regex `was|were|been` + any following word, then kept only when the
  follow-word ends in `ed|en|wn|nd|nt|ne|pt|lt` or is in a small `IRREGULAR_PARTICIPLES` list
  (made, born, felt, known, gone, seen, paid, left). Known behavior:
  - Overcounts nothing the auxiliary can't anchor, but counts participial adjectives
    (“was painted” ✓ correct; “was closed” counts — the `ed` ending is ambiguous).
  - Undercounts: “was never sent” (a word between the auxiliary and the participle misses the
    pattern), unlisted irregulars, and adverb-separated cases in general. Heuristic only.

## Contract

`GET /api/report` → `{ ok: true, scenes: [{ title, path, missing, words, sentences, meanSentenceLen, topWords, adverbs, passives, justWords }], book: { scenes, present, missing, words, sentences, meanSentenceLen, topWords, adverbs, passives, justWords } }`. Missing scene files are listed with zeros and `missing: true`.
