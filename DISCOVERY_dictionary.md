# Discovery — dictionary.js

Living notes on the gotchas and invariants of the pure autocorrect engine.
Update when a gotcha appears.

## Invariants

- **Pure module.** No DOM, no `fs`, no network, no imports beyond stdlib
  (none currently). The editor calls it; `web/app.js` owns persistence via
  the per-project `Studio/dictionary.json` sidecar (`server/dictionary.js`
  owns the format; the read path repairs, the write path refuses).
- **A folded trigger is an exact suffix match** of the folded line-so-far.
  Nothing is ever derived at read time — the only entries that correct are
  those the studio wrote (T1: `createDictionary`).
- **Ambiguous folded triggers are never silently corrected.** Two entries
  folding to the same trigger are both skipped and reported in `skipped`
  (`createDictionary`). This is the one case where the module does NOTHING
  to the text — do not "pick the first one".
- **Canonical spelling always** (D5/D8). The raw matched text equal to the
  entry's `spelling` is a no-op (`matchAt` returns `null`). The matcher
  never case-preserves — "AINE" still inserts "Áine".
- **The match is anchored at the caret**, so the "line" is always
  `lineText.slice(0, caret)`. `matchAt` maps folded positions back to raw
  coordinates via a position-tracked fold — do not hand-roll a second
  (non-tracking) fold path for matching.

## Gotchas

- **Paste is a separate path from typing.** `correctPastedText` evaluates the
  pasted fragment standalone via `matchAt` plus a right-boundary check — the
  document before the caret is never consulted. Multi-line pastes return
  unchanged so the editor falls through to default insertion. The editor's
  paste handler dispatches once (one undo step) and only when the correction
  differs; an identical result means no dispatch at all.
- **Position mapping.** `fold()` is lossy (case, diacritics, whitespace
  collapse) — never use it to compute a raw edit range. Only the
  internal `foldWithFrom` tracks positions, and only its first and last
  `from` entries are load-bearing (`start`/`end`). Strip combining marks
  means a raw char may produce zero folded chars.
- **Two-word titles are persons**, not places. "Clan Mathúna" splits at the
  single space. Place titles must be multi-word AND not mac/Ó titles to
  get a full-title entry.
- **Ó-family split keeps the Ó.** "Áine Ó Faoláin" → "Áine" | "Ó Faoláin"
  (spelling keeps the prefix); mac titles consume the separator →
  "Muirgheal" | "Seáin". Two different rules, by design (worked example in the
  archived spec; the decision is recorded in `ARCHITECTURE.md` § Product decisions).
- **`seedEntries` is a pure function of titles.** It never reads the vault
  and never writes localStorage — T3 wires its output. Its `skipped` count
  means "input titles that contributed no new entry" (no diacritics, or
  all parts already present/deduped).
