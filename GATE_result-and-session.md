# Gate: Result contract and editor session (M1–M3) + scan bugs

Companion to `SPEC_result-and-session.md`. Four steps run in order. The agent
verifies with `npm run check` and a browser pass on a QA fixture (never the
real vault). The owner signs off the boxes marked **Owner**.

## Owner approval (before build)

- [x] **Owner** approves `SPEC_result-and-session.md` (2026-12-20).
- [x] **Owner** approves (2026-12-20) the step-1 behavior changes: B1 (400), B2 (409), B6
      (500 `unreadable`, no absolute path), B4 (the other open item survives a remove).

## Every step

- [ ] `npm run check` passes with 0 failures.
- [ ] Unchanged tests pass with no expectation edit: `test/architecture.test.js`
      (R-V2, R-H15), `api`, `items`, `snapshots`, `snapshots-diff`, `reorder`,
      `word-target`, `daily-goal`, `timeline` (`git diff main -- test/<file>` shows no removed assertion).
- [ ] String-literal diff review: no user-visible text, status line, notice,
      confirm text, or HTTP status changes, except the step-1 B-fixes.

## Step 1 — scan bugs (`step/1-scan-bugs`)

- [x] Each regression test fails on `main` before its fix (record the red run). 5 red: A-B1, A-B2, A-B6 garbled, A-B6 EACCES, A-B3 error-only.
- [x] A-B1: restore with an escaping payload path answers 400 `bad-payload`; no scene file changes.
- [x] A-B2: snapshot create with a missing scene file answers 409 `missing-scenes`; no snapshot written.
- [x] A-B2 QA: the snapshot panel shows the server message.
- [x] A-B3: the four GET wrappers throw `Project folder does not exist.`.
- [x] A-B4 QA: delayed delete of A, open B, type; B stays open with its text; leave prompt fires; A is gone from the binder.
- [x] A-B6: EACCES answers 500 `unreadable` with no absolute path; garbled answers 500 `unreadable`; `../` answers 400 `bad-path`.
- [x] B7: `ARCHITECTURE.md` § Known boundaries no longer says "No undo/snapshots".
- [x] `CHANGELOG.md` `[Unreleased]` lists B1–B4, B6, B7 under Fixed.
- [ ] **Owner** reviews the step diff. Merged to `main`.

## Step 2 — M1 `server/reasons.js` (`step/2-reason-table`)

Orchestration
- [ ] Step commit holds `server/reasons.js` with signatures and `TODO` bodies; `npm run check` green.
- [ ] Wave dispatched with models: T2.1 sonnet, T2.2 haiku, T2.3 sonnet.
- [ ] "Owns" check: `git diff --stat` per task branch touches only its Owns list.
- [ ] Gate re-run after merge, no expectation edited. Task worktrees and branches removed.

Unit
- [ ] A-M1.1 409 reasons. - [ ] A-M1.2 400 reasons. - [ ] A-M1.3 `not-found` 404 and override 400.
- [ ] A-M1.4 unknown/undefined/empty to 500. - [ ] A-M1.5 table frozen.
- [ ] A-M1.6 every former chain route keeps its status and body (one case per route).

Ported cases
| Deleted test | New test |
|---|---|
| none (no test is deleted) | — |

Mutations (each must turn a named test red)
- [ ] Map `stale-mtime` to 400 — test: ______
- [ ] Drop the `not-found` override on `/api/scene-ensure` — test: ______
- [ ] Default unknown reasons to 400 — test: ______
- [ ] Send 200 for POST `/api/projects` success — test: ______

Structure
- [ ] `grep -n "result.reason ===" server/index.js` is empty.
- [ ] `server/reasons.js` imports nothing; `sendResult` is not exported.

Docs and close
- [ ] `ARCHITECTURE.md` § Server: `index.js` names M1. Living header on `server/reasons.js`.
- [ ] `CHANGELOG.md` `[Unreleased]` Changed entry. Reindex if a domain exists.
- [ ] **Owner** reviews the step diff. Merged to `main`.

## Step 3 — M2 `web/api.js` core (`step/3-api-core`)

Orchestration
- [ ] Step commit holds the private core signatures and the `WriteResult` shape; `npm run check` green.
- [ ] Wave dispatched with models: T3.1 sonnet, T3.2 sonnet, T3.3 sonnet.
- [ ] "Owns" check by `git diff --stat`. Gate re-run. Cleanup.

Unit
- [ ] A-M2.1 header. - [ ] A-M2.2 message precedence. - [ ] A-M2.3 non-JSON body.
- [ ] A-M2.4 `deleteItem` stale result. - [ ] A-M2.5 `reorderScenes` stale fallback text.
- [ ] A-M2.6 `saveNote` hybrid. - [ ] A-M2.7 `ensureSceneListed` never throws.
- [ ] A-M2.8 `createItem` success under `data`. - [ ] A-M2.9 body `ok:false` on 200.

Ported cases
| Deleted test | New test |
|---|---|
| none (no test is deleted) | — |

Mutations
- [ ] Read only `data.error` in `messageOf` — test: ______
- [ ] Drop the 409 to `stale-mtime` default — test: ______
- [ ] Send `X-Project-Path` on `/api/config` — test: ______
- [ ] Let `ensureSceneListed` rethrow — test: ______

Structure
- [ ] Every exported name and argument list in `web/api.js` is unchanged (diff of `export async function` lines is empty).
- [ ] `grep -n "result.data.reason\|await json(await fetch" web/app.js web/api.js` is empty.

Runtime QA (QA fixture)
- [ ] Add scene, add plot note, remove item, stale delete asks again.
- [ ] Add and remove a character on a scene; set word target and daily goal; reorder on the corkboard; timeline commit.
- [ ] Create, browse, diff, and restore a snapshot.

Docs and close
- [ ] `ARCHITECTURE.md` § Frontend describes the result shapes. Living header on `web/api.js`.
- [ ] `CHANGELOG.md`, reindex. **Owner** reviews the step diff. Merged to `main`.

## Step 4 — M3 `web/session.js` (`step/4-editor-session`)

Orchestration
- [ ] Step commit holds `web/session.js` with signatures and `TODO` bodies; `npm run check` green.
- [ ] Wave dispatched with models: T4.1 sonnet, T4.2 haiku, T4.3 opus.
- [ ] "Owns" check by `git diff --stat`. Gate re-run. Cleanup.

Unit
- [ ] A-M3.1 clean then dirty. - [ ] A-M3.2 `open` supersedes. - [ ] A-M3.3 clean leave no confirm.
- [ ] A-M3.4 dirty leave OK/cancel. - [ ] A-M3.5 settle equal. - [ ] A-M3.6 settle changed (3 cases).
- [ ] A-M3.7 stale ticket no effect. - [ ] A-M3.8 `close`. - [ ] A-M3.9 `markClean` stale/current.
- [ ] A-M3.10 `discardIf`. - [ ] A-M3.11 `sameFields` null rules.

Ported cases
| Deleted test | New test |
|---|---|
| none (no test is deleted) | — |

Mutations
- [ ] `settle` ignores status — test: ______
- [ ] `open` does not bump the generation — test: ______
- [ ] `requestLeave` clears dirty on cancel — test: ______
- [ ] `markClean` ignores currency — test: ______

Structure
- [ ] `grep -n "state.dirty\|editorRenderToken" web/app.js` is empty.
- [ ] `confirmDiscardIfDirty`, `openItem`, `openNote`, `destroyEditor`, `resetProjectState`, `confirmRemove` keep their names.
- [ ] R-V2 and R-H15 pass unchanged.

Runtime QA (QA fixture)
- [ ] Save shows `Saved — <n> words`.
- [ ] Edit then open another scene: confirm appears; cancel keeps edits; OK opens it.
- [ ] Synopsis-only edit then navigate: confirm appears.
- [ ] Type during a slow save: `Saved — newer edits are unsaved.`; guard still fires.
- [ ] Remove the open scene with edits: discard sentence; corkboard after.
- [ ] A-B4 repeated: still passes.
- [ ] Reload with edits: browser leave prompt.
- [ ] Snapshot restore with edits is refused with the current text.

Docs and close
- [ ] `ARCHITECTURE.md` § Frontend names M3; `CLAUDE.md` notes the session seam. Living header on `web/session.js`.
- [ ] `CHANGELOG.md`, reindex, `node scripts/restart-server.js`.
- [ ] **Owner** reviews the step diff. Merged to `main`.

## Close

- [ ] **Owner** final UX pass on the editor and remove flows.
