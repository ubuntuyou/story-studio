# TICKET: Book word total + persisted target

Status: **done** — built, verified, and owner-signed off 2026-12-13 (`GATE_book-total.md` all boxes checked).
Companion gate: `GATE_book-total.md` (live owner review of the built flow is a gate box here).

Scope: server (`server/project.js` for the model + a new surgical manifest
edit, `server/index.js` for one route) and frontend (`web/index.html` topbar,
`web/app.js`, `web/style.css`, `web/api.js`). New write path (manifest edit) —
owner sign-off required before the feature is done. No new dependency.

## Context

The corkboard shows per-scene word counts; there is no book-level number and
no target. Every writing-specific reference platform surfaces both (The
Novelist: "set a word target for the whole book"; Novilot: daily word goal;
Folio, kindling: similar). This is F3 from the writer-facing gaps analysis
(2026-12-13).

## Problem

An aspiring writer needs to see the whole-book number and have a persistent
target — "how far am I from 50,000 words?" is the exact question the studio
cannot answer today.

## Expected behavior

- **Header pill** — a word-count pill in the topbar (between
  `.project-title` and the views nav) showing the total across all scenes:
  `2,431 words`. Missing scenes count 0, per the existing scene model.
- **Target** — idempotently stored as a `wordTarget` key in the manifest's
  `longform:` block. When set, the pill shows `2,431 / 50,000 words`. The pill
  itself or its adjacent affordance opens an inline number input; Enter
  commits (surgical write), Escape cancels. Blank/0 clears the target. One
  affordance only: the pill — clickable in both states, dashed border while
  unset, no separate "Set target" button (owner-amended Q3, 2026-12-13).
  When a target is set, a slim progress bar renders under the pill (fill =
  min(total, target)/target capped at 100%; honest numbers in
  `aria-valuetext` and the pill; hidden when the target is cleared).
- **Never renders zero silently** — if a scene is missing its file, the pill
  still shows the honest partial total; the missing state is already visible
  in the corkboard (the pill must not hide it).

## Server contract (recommended, build-time)

- `server/project.js`: `buildProject` (and `buildProjectWithBodies`) gains
  `totalWords` (sum of `scenes[].wordCount`) and `wordTarget` (number |
  null, read from the manifest). Manifest reading is unchanged — the target
  is parsed by the same frontmatter parser the scenes list uses.
- New surgical helper next to `editScenesListAppend`/`editScenesListRemove`/
  `editScenesListOrder` in `server/project.js`:
  `editWordTarget(frontmatterText, target)` — `target` is a positive integer
  or `null`. If a `wordTarget` key exists in the `longform:` block, replace
  its value in place (same indentation, same other bytes); otherwise insert
  the key into the block before its end. Returns `{ text, changed }`.
  Validation: positive integer ≤ 1,000,000, or null to clear — else throw
  (400 at the route). Unchanged → `changed: false`.
- New route: `PUT /api/project/word-target` with body
  `{ target: number | null, expectedMtimeMs: number }` — validates (400 on
  bad target), mtime-guarded (409 `stale-mtime`), returns
  `{ ok, changed, wordTarget }`. Manifest write is the same atomic guarantee
  class as every other manifest edit (surgical region edit, temp+fsync+rename,
  exact-match mtime guard).
- Frontend: `web/api.js` gains `setWordTarget(target, expectedMtimeMs)`.
  Header pill renders from the refreshed project model on every
  `refreshProject()`; inline input commits via the same guarded write path
  (409 → status-bar notice + "Reload from disk" affordance, the same pattern
  as the panel add/remove and reorder writes).

## Out of scope

- Daily/session word counts, time tracking, or writing-session stats — not
  part of this gate.
- A progress bar/chart — out of scope; the pill carries the number only.
- Setting a per-scene target — explicitly deferred.
- Storage in `localStorage` or a separate file — rejected; the manifest is the
  single source of truth (owner may override at review, Q2).
- Editor, compile, panel, or notebook changes beyond the header pill.

## Acceptance criteria (for the future session)

- [x] Header pill renders total word count on every view, refreshed from the
      project model (no client-side cache).
- [x] Target set/cleared via inline input; surgical manifest edit
      (byte-preserving); persists across reload; no other manifest bytes
      change (fixture byte-diff verified).
- [x] Invalid targets rejected (400) before any write; unchanged target →
      `changed: false` with no write.
- [x] 409 stale-mtime → status-bar notice + "Reload from disk" affordance; pill
      keeps the pre-write total and target.
- [x] Tests: unit for `editWordTarget` (replace in place, insert missing key,
      unchanged → changed:false, invalid → throw, byte-preservation), API
      round-trip (200 changed / 200 changed:false / 409 / 400), browser pass
      (pill render, edit flow, stale path, light + dark).
- [x] No dependency added; other views unchanged.

## Decisions (owner, 2026-12-13 — live review still pending)

- Q1 — **topbar**; pill between `.project-title` and the views nav (default).
- Q2 — **manifest**: `wordTarget` key in the manifest's `longform:` block
  (default, confirmed).
- Q3 — **option B** (owner 2026-12-13): when no target is set, the pill shows
  the total plus a small "Set target" affordance next to it (not blank).
  **Amended 2026-12-13 (same session, owner re-deciding):** single affordance —
  the pill only, clickable in both states (no separate "Set target" button);
  dashed border while unset. Same change adds a slim progress bar under the
  pill when a target is set (fill capped at 100%, honest numbers in
  `aria-valuetext`; hidden when no target is set).

## Constraints / design notes for the future session

- Manifest writes stay surgical and mtime-guarded — reuse the same primitives
  as `editScenesListOrder`; no new writer, no full-file serialization.
- The pill renders from the project model on every `refreshProject()`; no
  separate cache. Do not add a second manifest reader.
- Browser QA against a temp fixture (never the real vault).

## Notes / gotchas

- The manifest block's exact shape is verified at build time against the
  fixture (`scripts/fixtures/*.json` pattern); never against the real vault.
- Missing scenes (file deleted) count 0 in the total — that is honest and
  matches the existing per-scene model; the pill must not hide the missing
  state (the corkboard already shows it).
- The pill renders in the DOM before the project loads? Degrade gracefully:
  "…" or hidden until the first `GET /api/project` resolves, never a fake
  number.
