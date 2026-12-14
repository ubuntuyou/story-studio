# Gate: Book word total + persisted target

Companion to `TICKET-book-total.md` (APPROVED 2026-12-13). The build is done
when every box is checked. The agent verifies behavior with
tests and a browser pass against a temp fixture (never the real vault); the
owner marks the experience gates.

Scope: server (`server/project.js` + `server/index.js`) + frontend
(`web/index.html` + `web/app.js` + `web/api.js` + `web/style.css`). New write
path (manifest target edit) — owner sign-off **received 2026-12-13**. No
dependency added.

## Behavior acceptance tests

- [x] Header pill renders the total word count from the project model on every
      view, refreshed on every `refreshProject()` — no client-side cache;
      missing scenes count 0 (honest) and the missing state remains visible in
      the corkboard.
- [x] Target set/cleared via inline input: Enter commits, Escape cancels,
      blank/0 clears. Pill updates live; target persists across reload.
- [x] Surgical manifest edit: `wordTarget` key inserted or replaced in place;
      every other byte (other keys, the scenes list, body) byte-identical
      (fixture byte-diff verified); unchanged target → `changed: false`, no
      write.
- [x] Invalid targets rejected with 400 before any write; unchanged → 200
      `changed: false`; stale mtime → 409 `stale-mtime`.
- [x] 409 stale-mtime → status-bar notice + "Reload from disk" affordance;
      pill keeps the pre-write total and target; no partial update.
- [x] Tests: unit for `editWordTarget` (replace in place, insert missing key,
      unchanged, invalid, byte-preservation), API round-trip (200 changed / 200
      changed:false / 409 / 400), full suite green.
- [x] Browser pass (light + dark): pill render, edit flow, stale path,
      progress bar (67% fill; capped at 100% over target; hidden when unset);
      no changes to binder, corkboard, editor, panel geometry.
- [x] Single affordance: the pill only — click opens the inline input (no
      separate "Set target" button); dashed border + honest title
      ("Set…" / "Edit…") when no target is set.
- [x] Progress bar: thin track under the pill, only rendered when a target is
      set; fill = min(total, target)/target capped at 100%; honest numbers in
      `aria-valuetext` and the pill (never hides a partial total).
- [x] No dependency added.

## Owner review gates

- [x] The owner reviews the pill + target flow live against a temp fixture —
      pill rendering, inline edit, progress bar, persistence across reload,
      stale failure path — and signs off on the new manifest write path.
      Owner signed off 2026-12-13 (owner reviewed the flow and approved,
      covering the single-affordance pill + progress bar).
- [x] Q1 — pill placement: **topbar** (owner 2026-12-13).
- [x] Q2 — storage: **manifest** `wordTarget` in `longform:` block (owner
      2026-12-13).
- [x] Q3 — no-target display: **single affordance = the pill** (owner
      2026-12-13, amended from option B): the pill is clickable in both states
      with no separate "Set target" button (dashed border while unset).
- [x] Progress bar: thin track under the pill, only when a target is set
      (owner 2026-12-13, added same session as the single-affordance change).

## Amendments

- 2026-12-14 — pill moved from the topbar into the right panel, above the daily
  goal (presentation only; the API, persistence and structure are untouched).
  The book section now renders through the same shared `renderGoalSection()` as
  the daily goal (line 1 label + target or inline input; line 2 count + bar);
  topbar keeps brand + views nav. Browser QA on a throwaway fixture: set target,
  Escape cancel (pill keeps committed value), live preview unaffected on the
  daily goal through the shared renderer. **Owner review signed off 2026-12-14** —
  owner confirmed the moved right-panel placement along with the daily-goal gate.

## Out of scope (verified NOT touched)

- Daily/session word counts, session stats, or any progress chart beyond the
  single in-pill progress bar.
- Per-scene targets.
- localStorage / separate storage — rejected and recorded.
- Editor, compile, panel, note, or corkboard changes beyond the header pill.
