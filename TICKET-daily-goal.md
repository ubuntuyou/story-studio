# TICKET: Daily goal — persisted target + tracked words-added count

Status: **approved 2026-12-13; built 2026-12-14** — spec signed off by the
owner (layout + Q-A..Q-E confirmed as written; Q-F confirmed as: still move
the title). Companion gate: `GATE_daily-goal.md`. Built + QA'd 2026-12-14
(196/196 tests; browser QA on throwaway fixture, light + dark); **owner
review pending** — the owner box in the gate file must be checked by the
owner before the feature is declared done.

Scope: server (`server/vault.js` + `server/project.js` + `server/index.js`)
and frontend (`web/index.html` + `web/app.js` + `web/style.css` + `web/api.js`).
New storage (daily-count sidecar file) + new surgical manifest edit — both
need owner sign-off. No new dependency.

## Context

Book total (v0.9) shows the whole-book number + target in the topbar. The
owner asked for a **daily** goal: a persisted target with a bar against
today's count, shown in the **right panel above "Characters in scene"**.
The app has no time concept today — this is the first feature that needs one.

## Layout (owner-specified, 2026-12-13)

Right panel, new section above `Characters in scene`:

- Line 1 — `Daily Goal` left-aligned, `<goal>` right-aligned (e.g. `500 words`).
- Line 2 — `<count>` left-aligned, fixed width; progress bar fills the rest
  of the line (same `.progress` / `.progress-fill` pattern as the topbar
  pill's bar: accent fill on a surface-2 track).

Clicking the line-1 goal opens an inline number input (Enter commits, Escape
cancels, blank/0 clears, draft kept on validation errors, same pattern as
the book-total pill). Bar hidden when no target is set (nothing to measure
against). Honest aria: `role="progressbar"`, `aria-valuemin=0`,
`aria-valuemax=target`, `aria-valuenow=min(count, target)`,
`aria-valuetext="<pct>% — <count> of <target> words"`.

## Behavior spec

- **Count** — words added to any note through a successful Studio save, for
  the local day. On each `PUT /api/note` success the server computes
  `delta = countWords(newBody) − countWords(originalBody)` and adds it
  (**positive deltas only — never subtract**) to today's tally. Characters
  block edits and status/synopsis-only saves contribute 0 (no word change).
- **Daily boundary** — the local date (YYYY-MM-DD). A sidecar with a stale
  date reads as count 0 (fresh day). No daily rollover job; the date check
  is read-time only.
- **Tracking limitation (documented, not hidden)** — writes made in Obsidian
  or by hand do not count. The studio has no file watcher and does not poll;
  the count reflects Studio saves only.
- **Honesty** — count and bar must never hide a zero/empty state: no target →
  no bar (line 2 shows the count with the bar hidden); zero writes today →
  `0`. The bar fill is capped at 100%; an over-target day reads honestly
  via the pill's numbers + `aria-valuetext`.
- **Stale mtime** — target write 409s exactly like the book target (inline
  notice + "Reload from disk" in the panel section, no silent overwrite).
- **No client-side cache** — the section renders from the refreshed project
  model on every `refreshProject()`.

## Server contract (recommended, build-time)

- `server/project.js`:
  - new surgical helper (same guarantee class as `editWordTarget` — replace
    in place or insert before block end, byte-preserving for every other
    byte, unchanged → `changed: false`): `editManifestKey(frontmatterText,
    key, value)` — generalized to serve both `wordTarget` and `dailyTarget`
    (one edit for two keys; no second near-duplicate surgical writer).
    `editWordTarget` is re-based onto it (byte-for-byte compatible).
  - `dailyTarget(vaultPath)` read — number | null, parsed from the manifest
    like `wordTarget` (first match; absent/invalid → null).
  - new `recordDailyGoalWrite(projectDir, wordsAdded)` — updates the sidecar
    file on successful save: date-keyed, atomic temp+fsync+rename, **no-op
    (no write, no mtime bump) when wordsAdded is 0**. `.daily-goal.json` in
    the project dir (hidden dotfile; Obsidian does not index dotfiles),
    shape `{ "date": "YYYY-MM-DD", "wordsAdded": N }`.
  - new `readDailyGoal(projectDir)` — reads the sidecar; missing/corrupt/
    stale-date → `{ count: 0, date: <today> | null }` honestly (no throw).
- `server/vault.js`: `writeNote` returns `wordsAdded` (positive delta, or 0
  when the body did not change) alongside `wordCount`.
- `server/index.js`:
  - `GET /api/project` gains `dailyGoal: { target: number | null, count: number, date: 'YYYY-MM-DD' | null }`.
  - New `PUT /api/project/daily-target` — body `{ target: number | null,
    expectedMtimeMs: number }`: same validation (positive int ≤ 1,000,000 or
    null to clear), same guards (400 bad-target / expected-mtime-required /
    bad-request / 409 stale-mtime), 200 `{ ok, changed, dailyTarget }`.
  - On successful `PUT /api/note` (and only then): call
    `recordDailyGoalWrite(projectDir, result.wordsAdded)`. Reuse the
    mtime/atomic guarantee class; failure to record must not fail the save.
- Frontend: `web/api.js` gains `setDailyTarget(target, expectedMtimeMs)`.
  Right panel gains an optional `#panel-daily-goal` section (markup in
  `web/index.html` above the characters section, rendered by `renderPanel()`).

## Layout change (same session, owner-approved 2026-12-13)

- `.project-title` moves from the topbar to the top of the left panel
  (`.binder`, above the `Scene` heading) — the owner confirmed the move
  despite the daily goal landing in the right panel. No other layout
  changes; `.brand` stays in the topbar.
- The topbar pill zone stays where it is (topbar is no longer the goal
  display, but nothing about the pill moves).

## Out of scope

- Writing sessions / streaks / productivity stats beyond a single daily bar.
- Counting words added outside Studio (e.g. Obsidian writes) — not possible
  without a watcher; documented, not hidden.
- Per-scene word targets/budgets (deferred).
- Changes to the topbar, title, pill, corkboard, editor, compile view, or
  the book-total flow (the daily goal is additive and isolated to the right
  panel).

## Acceptance criteria (for the future session)

- [ ] Right panel section renders above "Characters in scene" on every view
      from the project model — line 1: `Daily Goal` + goal; line 2: count
      (fixed width) + bar filling the remainder.
- [ ] Count tracked server-side per local day; survives reload; resets to 0
      on date change; missing/corrupt sidecar → 0; no-op saves contribute 0.
- [ ] Target surgical edit (byte-preserving; same guarantees as `wordTarget`),
      persists across reload; unchanged → `changed: false`, 200; blank/0
      clears the target; invalid → 400 before any write; 409 stale-mtime →
      inline panel notice + Reload from disk.
- [ ] `GET /api/project` returns `dailyGoal { target, count, date }`.
- [ ] Tests: unit (generalized `editManifestKey` incl. byte-preservation,
      unchanged → changed:false; record/read sidecar: missing/corrupt/stale
      date, no-op save), API (target PUT round-trip 200/400/409/changed:false;
      save-integration: +N words → today's count increments; no count without a
      body change), full suite green.
- [ ] Browser QA light + dark on a temp fixture (never the real vault).
- [ ] No new dependency; other views unchanged.

## Decisions record (for the owner, at sign-off)

- **Q1 — Q3 already answered (2026-12-13)**: target+count; tracked daily
  counts; right panel above Characters in scene. Layout owner-specified
  (above).
- **Q-A** — count sidecar: `.daily-goal.json` in the project dir (recommended;
  not the manifest, not localStorage).
- **Q-B** — target storage: manifest `dailyTarget` key in `longform:` block
  (recommended, consistent with `wordTarget`) vs `localStorage`.
- **Q-C** — count semantics: positive deltas only; deletions never subtract;
  Studio-save attribution only (recommended).
- **Q-D** — count scope: any saved note (scenes, plot, characters — recommended)
  vs scenes only.
- **Q-E** — goal display format: line 1 right `500 words`; line 2 left `142`
  (fixed width, tabular-nums) + aria-valuetext carrying the full honest string
  — proposed, adjust at sign-off.
- **Q-F** — the topbar title move: **confirmed 2026-12-13 — move it anyway**
  (owner's call). `.project-title` leaves the topbar and moves to the top of
  the left panel (binder), above the `Scene` heading. The topbar keeps the
  brand + pill zone + views nav; the left panel becomes the project header.
  This is an additive change to the same session as the daily goal — not a
  separate ticket.

## Constraints / design notes for the future session

- Surgical writes only — same byte-preservation / mtime-guard / atomic
  temp+fsync+rename guarantees as `editWordTarget`; no new writer, no
  full-file serialization. The generalized helper must keep `editWordTarget`'s
  current behavior byte-for-byte (existing tests unchanged).
- No file watcher for Studio-external edits; document the honest limitation.
- The count update is fire-and-forget after a successful save — a recording
  failure must not fail the save or lose the client's 200 response.
- Browser QA against a temp fixture (never the real vault).

## Notes / gotchas

- The mtime preflight for the target write uses `manifestMtimeMs` exactly
  like the book-total write (the client sends it back).
- The sidecar is an internal artifact, not user content — never surface it to
  the reader as anything other than the count in the panel.
- Missing scenes do not affect `dailyGoal`; they only contribute 0 to the
  book-level total.
