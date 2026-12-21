# Gate: Review 2 fixes (S1–S7)

Companion to `SPEC_review-2-fixes.md`. Source: the second 2026-12-20 repo
review. Two steps run in order. The agent verifies with `npm run check` and a
browser pass on a QA fixture (never the real vault). The owner signs off the
boxes marked **Owner**.

Correction (2026-12-20, during S1): the review overstated F1. `saveNote`
(`web/api.js:81–85`) throws on every non-409 failure, and that `catch` already
kept dirty. Only a non-stale 409 reached "Saved". S1 closes that path; it is a
defensive fix, not a live data-loss fix.

## Owner approval (before build)

- [x] **Owner** approves `SPEC_review-2-fixes.md` (2026-12-20).
- [x] **Owner** approves (2026-12-20, with the spec) the S4 behavior change: cross-host, cross-origin, and
      non-JSON write requests are refused.

## Step 1 — server (S2, S3, S4, S5)

### S2 — line endings kept on manifest edits (F2, F3)
- [x] Unit: CRLF `createItem` changes only the list; all other bytes equal.
- [x] Unit: CRLF `deleteItem` removes only the one list line.
- [x] Unit: CRLF no-op `reorderScenes` returns `changed: false`; mtime unchanged.
- [x] Unit: LF results are byte-identical to before.
- [x] Fail proof `R-S2`: a scratch two-argument `joinNote` call fails `npm test` with `R-S2` in the title; reverted.

### S3 — scoped restore check (F5)
- [x] Unit: per-scene restore of A succeeds after B leaves the manifest.
- [x] Unit: whole-book restore of the same snapshot still returns `bad-payload`.
- [x] Unit: an out-of-scope `../x.md` entry still refuses.
- [x] Unit: a string `scenes` returns `bad-payload`.

### S4 — local-only request guard (F18, F6)
- [x] Unit: `checkRequest` passes and fails each rule, as listed in the spec.
- [x] API: foreign `Host` → 403; foreign `Origin` on PUT → 403.
- [x] API: `text/plain` `POST /api/projects` → 415; no folder created.
- [x] API: all existing api tests pass.
- [x] Browser (QA server): UI loads, saves a scene, creates a project.
- [x] Electron on a QA fixture: the app opens and saves. (2026-12-20 computer-use run on `3904a8d`: opened the fixture project, saved Portent, status "Saved — 26 words", file on disk changed.)
- [x] Fail proof `R-S4`: removing the `checkRequest` call fails `npm test` with `R-S4` in the title; reverted.

### S5 — no temp litter (F21, F10)
- [x] Unit: a failing rename leaves no `.tmp-` file.
- [x] Unit: two temp names for one target differ.

### Step 1 close-out
- [x] `npm run check` passes with 0 failures.
- [x] `ARCHITECTURE.md` notes the request guard, the line-ending rule, and the restore scope.
- [x] `DISCOVERY_vault.md` notes the CRLF and temp-file gotchas.
- [x] `CHANGELOG.md` `[Unreleased]` has Fixed and Security entries for S2–S5.
- [x] `specialist-rag` re-index: not applicable (no story-studio domain exists).
- [x] **Owner** approves the step 1 merge (2026-12-20).

## Step 2 — client and shell (S1, S6, S7)

### S1 — honest save failure (F1)
- [x] Browser: a save after an outside rename shows the error notice and "Save failed".
- [x] Browser: after that failure, leaving the note still asks.
- [x] Browser: a normal save still says "Saved — N words" and clears dirty.
- [x] Browser: the `stale-mtime` path keeps its notice and Reload button.

### S6 — quit order (F7)
- [x] Repro recorded: reproduced in an Electron harness (stubbed dialog returns Stay; server refused after Stay).
- [x] If fixed: Cmd+Q, Stay, Save succeeds.
- [x] If fixed: Cmd+Q, Leave quits cleanly.
- [x] Real dialog click-through (owner delegated to the agent, 2026-12-20, computer use): dirty editor, Quit, Stay; server still 200; Save wrote the file. Dirty again, Quit, Leave; the app exited and nothing was saved.

### S7 — serialized dictionary saves (F8)
- [x] Repro recorded: reproduced (double rail add lost the second entry).
- [x] If fixed: two overlapping adds both land in `Studio/dictionary.json` and the rail.
- [x] If fixed: a project switch during a queued save writes nothing to the new project. (Two-project QA: switch with no await and switch ~3 ms later; B gained no `dictionary.json` both times.)

### Step 2 close-out
- [x] `npm run check` passes with 0 failures.
- [x] Browser snapshots and screenshots from QA are deleted.
- [x] `ARCHITECTURE.md` notes the save-failure rule and the dictionary save chain.
- [x] `CHANGELOG.md` `[Unreleased]` has Fixed entries for S1, S6, S7.
- [x] `:4599` restarted with `node scripts/restart-server.js` (2026-12-20, /api/config 200).
- [x] **Owner** approves the step 2 merge (2026-12-20).

## Release

- [x] **Owner** approves the release tag (2026-12-20, v0.5.0).
