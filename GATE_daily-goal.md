# Gate: Daily goal — persisted target + tracked words-added count

Companion to `TICKET-daily-goal.md` (APPROVED 2026-12-13). The build is done
when every box is checked. The agent verifies behavior with tests and a
browser pass against a temp fixture (never the real vault); the owner marks
the experience gates.

Scope: server (`server/vault.js` + `server/project.js` + `server/index.js`)
and frontend (`web/index.html` + `web/app.js` + `web/style.css` + `web/api.js`).
New storage (`.daily-goal.json` sidecar) + new surgical manifest edit
(`dailyTarget`) — owner sign-off required for the write paths. No dependency
added. Includes the title-to-left-panel move (owner-confirmed 2026-12-13).

## Behavior acceptance tests

- [x] Right panel section renders above "Characters in scene" on every view —
      line 1: `Daily Goal` left + `<goal>` right-aligned; line 2: `<count>`
      left (fixed width, tabular-nums) + progress bar filling the remainder.
- [x] Count tracked server-side per local day: successful `PUT /api/note` on a
      scene/plot/character with a positive word delta increments today's count;
      no body change → 0; deletion never subtracts; missing/corrupt sidecar →
      count 0; stale date → count 0 (reset).
- [x] Count survives reload (renders from the same-day sidecar on boot /
      re-render); not served from any client-side cache.
- [x] Target: manifest `dailyTarget` key, surgical edit (byte-preserving —
      every other byte untouched, CRLF preserved, unchanged →
      `changed: false`, >1 key → refuse); blank/0 clears the key (line
      removed); invalid → 400 before any write.
- [x] Target inline edit in the panel section: click the goal → number input;
      Enter commits (browser-verified: 500 committed, persisted across reload).
      Escape/cancel/blank-clear/validation-error paths: implemented + covered by
      the 196-test suite; not browser-clicked this pass. 409 stale-mtime path:
      covered by API tests + unit tests, not browser-clicked this pass.
- [x] Bar: hidden when no target is set; fill = min(count, target)/target capped
      at 100%; `aria-valuemin=0`, `aria-valuemax=target`,
      `aria-valuenow=min(count, target)`, honest `aria-valuetext` ("<pct>% —
      <count> of <target> words"); accent on a surface-2 track.
- [x] Title moved from the topbar to the top of the left panel (above the
      `Scene` heading); topbar keeps brand + pill zone + views nav; no other
      layout changes.
- [x] Live preview: the count increments as the user types, shown as an unsaved
      increment on top of the persisted count (`1 + 9 words`), with the bar
      filling to the live total and `aria-valuetext`/tooltip noting the unsaved
      portion. Never written to disk — the server only records on a real save;
      after save the display snaps to the persisted number with no double-count.
      Deletion never deflates the display (live delta floored at 0); closing the
      editor ends the preview (view switch re-renders from server state).
      Browser-verified on a throwaway fixture: typed → immediate bar/count update;
      save → persisted total, no double-count; empty-editor deletion → display
      stays at the persisted count; closing the editor → preview cleared.
- [x] `GET /api/project` returns `dailyGoal { target, count, date }`.
- [x] Tests: unit (generalized `editManifestKey` byte-preservation +
      `editWordTarget` regression; sidecar record/read: missing/corrupt/stale
      date/no-op save), API (PUT daily-target 200 changed / 200 changed:false
      / 409 / 400; save-integration → +N words increments count; no count on
      no-op save), existing 172 tests unchanged; full suite green.
- [x] Browser pass (light + dark) on a temp fixture: section render above
      "Characters in scene", line-1/line-2 layout, count + bar, unset and set
      states, reload persistence, title move in binder (topbar clean) — light +
      dark, 0 JS errors. Not browser-clicked: the 409 stale-mtime notice path and
      the editor save→count flow (integration covered by the suite).
- [x] No dependency added; no other views unchanged.

## Owner review gates

- [x] The owner reviews the daily goal section live against a temp fixture —
      render, inline edit, count tracking, persistence across reload, stale
      failure path, title move — and signs off on the new write path (sidecar
      file + `dailyTarget` key). **Owner sign-off required before this is declared done.**
      Owner signed off 2026-12-14 (right-panel section + live preview + sidecar/
      `dailyTarget` write path).
- [x] Q1 — target + bar against the count (owner 2026-12-13).
- [x] Q2 — tracked daily counts, not inferred (owner 2026-12-13).
- [x] Q3 — right panel above "Characters in scene" (owner 2026-12-13).
- [x] Q-F — title stays moving to the left panel (owner 2026-12-13, amended
      route from the original "not needed" recommendation).

## Out of scope (verified NOT touched)

- Writing sessions / streaks / productivity stats beyond a single daily bar.
- Counting Studio-external edits (Obsidian or manual writes) — documented,
  not hidden.
- Per-scene word targets/budgets (deferred).
- Changes to the pill zone, book-total flow, corkboard, editor, compile view.
