# Gate: Book word total + persisted target

Companion to `TICKET-book-total.md` (APPROVED 2026-12-13). The build is done
when every box is checked. The agent verifies behavior with
tests and a browser pass against a temp fixture (never the real vault); the
owner marks the experience gates.

Scope: server (`server/project.js` + `server/index.js`) + frontend
(`web/index.html` + `web/app.js` + `web/api.js` + `web/style.css`). New write
path (manifest target edit) — owner sign-off required. No dependency added.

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
- [x] Browser pass (light + dark): pill render, edit flow, stale path; no
      changes to binder, corkboard, editor, panel geometry.
- [x] No dependency added.

## Owner review gates

- [ ] The owner reviews the pill + target flow live against a temp fixture —
      pill rendering, inline edit, persistence across reload, stale failure
      path — and signs off on the new manifest write path. **Owner sign-off
      required before this is declared done.**
- [x] Q1 — pill placement: **topbar** (owner 2026-12-13).
- [x] Q2 — storage: **manifest** `wordTarget` in `longform:` block (owner
      2026-12-13).
- [x] Q3 — no-target display: **option B** (owner 2026-12-13): total plus a
      small "Set target" affordance when no target is set.

## Out of scope (verified NOT touched)

- Daily/session word counts, session stats, progress chart.
- Per-scene targets.
- localStorage / separate storage — rejected and recorded.
- Editor, compile, panel, note, or corkboard changes beyond the header pill.
