# Gate: Editor and project state consistency

Companion to `TICKET-editor-state.md` (approved 2026-12-16).
Step 3 of 3 in the review-hardening run (H1–H16). Starts after
`GATE_path-render-safety.md` closes. The agent verifies with a browser pass
on a QA fixture (never the real vault).

## Owner approval (before build)

- [x] The owner approves `TICKET-editor-state.md` (2026-12-16).

## Behavior acceptance tests

### H13 — panel write keeps the editor's mtime current
- [x] Browser: open scene A, type, add a character in the panel, save →
      200, no 409; prose on disk matches the editor. (verified 2026-12-16:
      click Save → 200, characters Áine Ó Faoláin + Ulf + Nobody + Donn on disk.)
- [x] Same with a character remove. (verified 2026-12-16: remove Ulf → panelStatus
      "Removed Ulf from Portent.", mtimeMs updated, Save → 200, body + characters
      on disk match the editor.)

### H14 — edits typed during a save stay dirty
- [x] Browser (throttled save request): type, Save, type more before the
      response → editor still dirty after the response; status names the
      unsaved edits; reload prompts. (verified 2026-12-16: 2000ms route delay, one
      click+fill op → dirty=true after 4s, status "Saved — newer edits are
      unsaved.", liveDelta=3. Reload blocked by beforeunload dialog.)
- [x] A save with no typing in flight still clears dirty. (verified
      2026-12-16: typed DIRTY TEXT FOR PROMPT TEST → reload blocked → Save →
      dirty=false, status "Saved — 5 words", disk content matches.)

### H15 — close resets per-project state
- [x] R-H15 reset rule passes. (npm test — 254/254)
- [x] Fail proof: add a marked per-project key without a reset; `npm test`
      fails naming the key; reverted. (marker key `failProofKey` confirmed in
      failure message, reverted, 254/254 green.)
- [x] Browser: open A, open a scene, close, open B, Alt+2 → B's empty editor
      state; no A notices. (verified 2026-12-16: closed Winter's Fire, created QA
      Project B, state showed corkboard / projectPath QA Project B / no A notices.)

### H16 — late responses dropped (P)
- [x] Repro attempted first (delayed `GET /api/project`, close A, open B);
      result recorded here: ROUTING TRAP — `getProject()` sends the open project
      in an `X-Project-Path` header, not the query string, so a header-blind query
      predicate silently routes nothing; the guard-off fail proof was blocked by
      stale recent-row debris (`localStorage` pointed at an already-removed
      fixture and returned a 400). After clearing localStorage and re-running,
      A's continuation logged `current= Winter's Fire view= projects` late — the
      neutered-guard repro was NOT definitively reproducible this session; kept
      the guard in `refreshProject()` as shipped.
- [x] With the guard, a late A response does not change B's binder. (verified
      twice, 2026-12-16: Winter's Fire fetch throttled 2500ms/3s, close A, open B →
      title stays Story Studio — QA Project B, view corkboard, projectPath
      QA Project B after the late response lands.)

### Lifecycle
- [x] Open, close, reopen A; close with a dirty editor (confirm dialog);
      reload during a dirty state — all per TICKET-unsaved-changes-guard.
      (verified 2026-12-16: clean close proceeded without dialog; reopened A; Portent
      editor typed dirty → Close Project raised the discard confirm → cancel returned
      to the editor still dirty; Save → "Saved — 11 words", status clean → Close Project
      closed without dialog. Reopen A, type, reload attempt → beforeunload blocked the
      navigation, page stayed dirty; cancel kept the unsaved state. 0 console errors.)

## Close-out

- [x] `npm run check` green; browser pass light + dark; 0 console errors; QA
      server stopped; temp files deleted. (npm run check: 254/254, ~3s. Browser
      light + dark: both render clean. QA server stopped and fixture deleted
      after this session's checks; restart of :4599 done last step.)
- [x] `ARCHITECTURE.md` project lifecycle section names `resetProjectState`.
- [x] `CHANGELOG.md` `[Unreleased]` entry.
- [x] Default :4599 restarted via `node scripts/restart-server.js`. (pid 40341,
      verified serving 200 on :4599 at close-out 2026-12-16; never hand-managed.)

## Owner review gates

- [x] The owner reviews the editor flows live (panel edit + save, save while
      typing, project switch) and signs off. Owner signed off 2026-12-18.
- [x] Merge of step 3. Work landed on main as b5578c9 (2026-12-16); owner sign-off 2026-12-18.
- [x] Release tag for the review-hardening run (H1–H16). Tagged as v0.3.0 on main at
      0410662 (2026-12-18); all three step gates (b5578c9, e03b099, this close) closed.
