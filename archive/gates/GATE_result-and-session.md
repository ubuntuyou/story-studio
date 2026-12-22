# Gate: Result contract and editor session (M1–M3) + scan bugs

Companion to `SPEC_result-and-session.md`. Four steps run in order. The agent
verifies with `npm run check` and a browser pass on a QA fixture (never the
real vault). The owner signs off the boxes marked **Owner**.

## Owner approval (before build)

- [x] **Owner** approves `SPEC_result-and-session.md` (2026-12-20).
- [x] **Owner** approves (2026-12-20) the step-1 behavior changes: B1 (400), B2 (409), B6
      (500 `unreadable`, no absolute path), B4 (the other open item survives a remove).

## Every step

- [x] `npm run check` passes with 0 failures.
- [x] Unchanged tests pass with no expectation edit: `test/architecture.test.js`
      (R-V2, R-H15), `api`, `items`, `snapshots`, `snapshots-diff`, `reorder`,
      `word-target`, `daily-goal`, `timeline` (`git diff main -- test/<file>` shows no removed assertion).
- [x] String-literal diff review: no user-visible text, status line, notice,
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
- [x] **Owner** reviews the step diff. Merged to `main`. (Signed off by the owner 2026-12-21.)

## Step 2 — M1 `server/reasons.js` (`step/2-reason-table`)

Orchestration
> **Not verifiable (2026-12-21).** Git holds one finished commit for this step (`089eb61`): no stub commit, no
> task branches, and no record of the models. **Owner waived the open boxes in this block 2026-12-21.**
> `[~]` marks a waived box: not verified, not met by evidence.

- [~] Step commit holds `server/reasons.js` with signatures and `TODO` bodies; `npm run check` green.
- [~] Wave dispatched with models: T2.1 sonnet, T2.2 haiku, T2.3 sonnet.
- [~] "Owns" check: `git diff --stat` per task branch touches only its Owns list.
- [x] Gate re-run after merge, no expectation edited. Task worktrees and branches removed. (Checked 2026-12-21:
      475/475 on `main`; the listed tests have an empty diff from `3ef5264` to `db347a3`; no task branch or worktree exists.)

Unit
- [x] A-M1.1 409 reasons. - [x] A-M1.2 400 reasons. - [x] A-M1.3 `not-found` 404 and override 400.
- [x] A-M1.4 unknown/undefined/empty to 500. - [x] A-M1.5 table frozen.
- [x] A-M1.6 every former chain route keeps its status and body (one case per route).

Ported cases
| Deleted test | New test |
|---|---|
| none (no test is deleted) | — |

Mutations (each must turn a named test red)
- [x] Map `stale-mtime` to 400 — test: A-M1.1 (409 pin)
- [x] Drop the `not-found` override on `/api/scene-ensure` — test: A-M1.3
- [x] Default unknown reasons to 400 — test: A-M1.4 (500 pin)
- [x] Send 200 for POST `/api/projects` success — test: A-M1.6 (201 pin)

Structure
- [x] `grep -n "result.reason ===" server/index.js` is empty.
- [x] `server/reasons.js` imports nothing; `sendResult` is not exported.

Docs and close
- [x] `ARCHITECTURE.md` § Server: `index.js` names M1. Living header on `server/reasons.js`.
- [x] `CHANGELOG.md` `[Unreleased]` Changed entry. Reindex if a domain exists.
- [x] **Owner** reviews the step diff. Merged to `main`. (Signed off by the owner 2026-12-21.)

## Step 3 — M2 `web/api.js` core (`step/3-api-core`)

Orchestration
> **Not verifiable (2026-12-21).** Git holds one finished commit for this step (`5ecee56`): no stub commit, no
> task branches, and no record of the models. **Owner waived the open boxes in this block 2026-12-21.**
> `[~]` marks a waived box: not verified, not met by evidence.

- [~] Step commit holds the private core signatures and the `WriteResult` shape; `npm run check` green.
- [~] Wave dispatched with models: T3.1 sonnet, T3.2 sonnet, T3.3 sonnet.
- [~] "Owns" check by `git diff --stat`. Gate re-run. Cleanup.

Unit
- [x] A-M2.1 header. - [x] A-M2.2 message precedence. - [x] A-M2.3 non-JSON body.
- [x] A-M2.4 `deleteItem` stale result. - [x] A-M2.5 `reorderScenes` stale fallback text.
- [x] A-M2.6 `saveNote` hybrid. - [x] A-M2.7 `ensureSceneListed` never throws.
- [x] A-M2.8 `createItem` success under `data`. - [x] A-M2.9 body `ok:false` on 200.

Ported cases
| Deleted test | New test |
|---|---|
| none (no test is deleted) | — |

Mutations
- [x] Read only `data.error` in `messageOf` — test: A-M2.2 (message precedence)
- [x] Drop the 409 to `stale-mtime` default — test: A-M2.4
- [x] Send `X-Project-Path` on `/api/config` — test: A-M2.1 (header scoping)
- [x] Let `ensureSceneListed` rethrow — test: A-M2.7

Structure
- [x] Every exported name and argument list in `web/api.js` is unchanged (diff of `export async function` lines is empty).
- [x] `grep -n "result.data.reason\|await json(await fetch" web/app.js web/api.js` is empty.

Runtime QA (QA fixture)
- [x] Add scene, add plot note, remove item, stale delete asks again.
- [x] Add and remove a character on a scene; set word target and daily goal; reorder on the corkboard; timeline commit.
- [x] Create, browse, diff, and restore a snapshot.

Docs and close
- [x] `ARCHITECTURE.md` § Frontend describes the result shapes. Living header on `web/api.js`.
- [x] `CHANGELOG.md`, reindex. **Owner** reviews the step diff. Merged to `main`.

## Step 4 — M3 `web/session.js` (`step/4-editor-session`)

Orchestration
> **Not verifiable (2026-12-21).** Git holds one finished commit for this step (`db347a3`): no stub commit, no
> task branches, and no record of the models. **Owner waived the open boxes in this block 2026-12-21.**
> `[~]` marks a waived box: not verified, not met by evidence.

- [~] Step commit holds `web/session.js` with signatures and `TODO` bodies; `npm run check` green.
- [~] Wave dispatched with models: T4.1 sonnet, T4.2 haiku, T4.3 opus.
- [~] "Owns" check by `git diff --stat`. Gate re-run. Cleanup.

Unit
- [x] A-M3.1 clean then dirty. - [x] A-M3.2 `open` supersedes. - [x] A-M3.3 clean leave no confirm.
- [x] A-M3.4 dirty leave OK/cancel. - [x] A-M3.5 settle equal. - [x] A-M3.6 settle changed (3 cases).
- [x] A-M3.7 stale ticket no effect. - [x] A-M3.8 `close`. - [x] A-M3.9 `markClean` stale/current.
- [x] A-M3.10 `discardIf`. - [x] A-M3.11 `sameFields` null rules.

Ported cases
| Deleted test | New test |
|---|---|
| none (no test is deleted) | — |

Mutations
- [x] `settle` ignores status — test: A-M3.6
- [x] `open` does not bump the generation — test: A-M3.2, A-M3.7, A-M3.9, A-M3.10
- [x] `requestLeave` clears dirty on cancel — test: A-M3.4
- [x] `markClean` ignores currency — test: A-M3.9

Structure
- [x] `grep -n "state.dirty\|editorRenderToken" web/app.js` is empty.
- [x] `confirmDiscardIfDirty`, `openItem`, `openNote`, `destroyEditor`, `resetProjectState`, `confirmRemove` keep their names.
- [x] R-V2 and R-H15 pass unchanged.

Runtime QA (QA fixture)
- [x] Save shows `Saved — <n> words`.
- [x] Edit then open another scene: confirm appears; cancel keeps edits; OK opens it.
- [x] Synopsis-only edit then navigate: confirm appears.
- [x] Type during a slow save: `Saved — newer edits are unsaved.`; guard still fires.
- [x] Remove the open scene with edits: discard sentence; corkboard after.
- [x] A-B4 repeated: still passes.
- [x] Reload with edits: browser leave prompt. (Verified 2026-12-21, Playwright on a QA fixture: "stay" keeps the text
      and the dirty flag; "leave" reloads the saved text; a reload with no edits shows no prompt.)
- [x] Snapshot restore with edits is refused with the current text. (Verified 2026-12-21. The UI cannot reach this
      state, because opening a snapshot asks first and then destroys the editor. The dirty flag was therefore set by
      an injected test hook. "Restore this scene" and "Restore all" were both refused and sent no request; with the flag
      clear, the restore succeeded. No unit test covers this guard; an earlier note here said that one did.)

Docs and close
- [x] `ARCHITECTURE.md` § Frontend names M3; `CLAUDE.md` notes the session seam. Living header on `web/session.js`.
- [x] `CHANGELOG.md`, reindex, `node scripts/restart-server.js`. (Reindex: not applicable, no `story-studio` domain. Restart:
      done 2026-12-20 after this merge, see `archive/gates/GATE_review-2-fixes.md`. `:4599` is retired since 2026-12-21.)
- [x] **Owner** reviews the step diff. Merged to `main`. (Signed off by the owner 2026-12-21.)

## Close

- [x] **Owner** final UX pass on the editor and remove flows. (Signed off by the owner 2026-12-21.)
