# Gate: Editor and project state consistency

Companion to `TICKET-editor-state.md` (approved 2026-12-16).
Step 3 of 3 in the review-hardening run (H1–H16). Starts after
`GATE_path-render-safety.md` closes. The agent verifies with a browser pass
on a QA fixture (never the real vault).

## Owner approval (before build)

- [x] The owner approves `TICKET-editor-state.md` (2026-12-16).

## Behavior acceptance tests

### H13 — panel write keeps the editor's mtime current
- [ ] Browser: open scene A, type, add a character in the panel, save →
      200, no 409; prose on disk matches the editor.
- [ ] Same with a character remove.

### H14 — edits typed during a save stay dirty
- [ ] Browser (throttled save request): type, Save, type more before the
      response → editor still dirty after the response; status names the
      unsaved edits; reload prompts.
- [ ] A save with no typing in flight still clears dirty.

### H15 — close resets per-project state
- [ ] R-H15 reset rule passes.
- [ ] Fail proof: add a marked per-project key without a reset; `npm test`
      fails naming the key; reverted.
- [ ] Browser: open A, open a scene, close, open B, Alt+2 → B's empty editor
      state; no A notices.

### H16 — late responses dropped (P)
- [ ] Repro attempted first (delayed `GET /api/project`, close A, open B);
      result recorded here: ______
- [ ] With the guard, a late A response does not change B's binder.

### Lifecycle
- [ ] Open, close, reopen A; close with a dirty editor (confirm dialog);
      reload during a dirty state — all per TICKET-unsaved-changes-guard.

## Close-out

- [ ] `npm run check` green; browser pass light + dark; 0 console errors; QA
      server stopped; temp files deleted.
- [ ] `ARCHITECTURE.md` project lifecycle section names `resetProjectState`.
- [ ] `CHANGELOG.md` `[Unreleased]` entry.
- [ ] Default :4599 restarted via `node scripts/restart-server.js`.

## Owner review gates

- [ ] The owner reviews the editor flows live (panel edit + save, save while
      typing, project switch) and signs off.
- [ ] Merge of step 3.
- [ ] Release tag for the review-hardening run (H1–H16), after all three
      gates close.
