# TICKET: Editor and project state consistency

Status: **done** — built, verified, merged to main as b5578c9 (2026-12-16); owner signed off 2026-12-18 (`GATE_editor-state.md` all boxes checked).
Companion gate: `GATE_editor-state.md`.
Source: repo review 2026-12-16 (`archive/reviews/review-2026-12-16.md`). Codes use the letter **H** shared with
`TICKET-frontmatter-integrity.md` (defines H) and `TICKET-path-render-safety.md`.
This ticket owns H13–H16.

| Code | Review | Verdict | Finding |
|---|---|---|---|
| H13 | F4 | C | A panel character add/remove on the open scene changes its mtime; the editor keeps the old `note.mtimeMs`, so the next save gets 409 and the only offer is "Reload from disk". |
| H14 | F34 | C | `doSave` sets `state.dirty = false` after `await saveNote`; text typed while the save is in flight is marked clean and `beforeunload` does not warn. |
| H15 | F12 | C | `closeProject` does not reset per-project state (`scenePath`, `notePath`, `snapshotPath`, notices, target/daily editing). Project B then opens A's paths and shows A's notices. |
| H16 | F13 | P | A `getProject()` response that lands after Close → open B sets `state.project` to A's model while requests carry B's header. |

Scope: `web/app.js` only (plus `web/api.js` if H16 needs the project path on
the response). No server change.

## Problem

ARCHITECTURE.md: "A dirty editor confirms before any in-app leave" and the
`beforeunload` guard (TICKET-unsaved-changes-guard). TICKET-projects:
"Close — drops the current project." H13 and H14 can lose unsaved prose. H15
and H16 let one project's state act on another project.

## Expected behavior

- **H13** — After a panel write to the scene that is open in the editor, the
  editor's `note.mtimeMs` takes the mtime returned by the write. A following
  editor save succeeds. Other open-scene state stays unchanged.
- **H14** — `doSave` captures the body it sends. After the save it clears
  `dirty` and sets `liveBaseline` only when `getValue()` still equals the sent
  body. Otherwise `dirty` stays true and the status says the newer edits are
  unsaved.
- **H15** — One function `resetProjectState()` resets every per-project key in
  `state`. `closeProject` and project open both call it. The function lists
  the keys in one place so a new per-project key has one home.
- **H16** — Reproduce first (browser, QA fixture, a delayed
  `GET /api/project` via a test-only server delay or a devtools throttle):
  close project A and open B before the response lands. Then: every
  `getProject()` call captures `state.projectPath` and drops a response whose
  path no longer matches. If the repro fails, record it in the gate and still
  add the guard only if the code path is reachable by inspection.

## Constraints

- No auto-save (owner-deferred). Explicit save and the unsaved-changes guard
  stand.
- `web/bundle.js` is rebuilt only if `web/editor.js` changes; this ticket does
  not plan to change it.
- QA runs on `scripts/qa-server.js` fixtures only. Never the real vault.

## Non-goals

- Other review findings: F5–F7, F15–F25, F30, F33, F36–F38, F40–F63. The
  stale panel after save (F5) and the synopsis dirty flag (F6) stay out.
- Splitting `web/app.js` (review F49).

## Mechanized rules

- `web/app.js` has no unit harness (DOM shell). H13, H14, H16: review only;
  verified in a browser pass.
- H15 is partly mechanizable: **R-H15 reset rule** — a test in
  `test/architecture.test.js` reads `web/app.js`, finds the `state` keys marked
  per-project (a `// per-project` comment block at the state declaration), and
  checks that `resetProjectState` assigns each of them. Fail proof: add a
  marked key without a reset, confirm `npm test` fails naming the key, revert.

## Acceptance tests

1. H13: browser — open scene A, type, add a character in the panel, save:
   saved (200), no 409, prose on disk matches the editor.
2. H14: browser — type, press Save, type more before the response (throttled
   request): after the response, the editor is still dirty; reload prompts.
3. H15: R-H15 passes; browser — open A, open a scene, close, open B, Alt+2:
   B's editor empty state (no A path), no A notices.
4. H16: repro result recorded; browser — with the guard, a late A response
   does not change B's binder.
5. Lifecycle: open/close/reopen A, save mid-close (confirm dialog), reload
   during dirty state — all behave per TICKET-unsaved-changes-guard.
6. `npm run check` green; browser pass (light + dark); 0 console errors.
