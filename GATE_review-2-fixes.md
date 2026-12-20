# Gate: Review 2 fixes (S1–S7)

Companion to `SPEC_review-2-fixes.md`. Source: the second 2026-12-20 repo
review. Two steps run in order. The agent verifies with `npm run check` and a
browser pass on a QA fixture (never the real vault). The owner signs off the
boxes marked **Owner**.

## Owner approval (before build)

- [x] **Owner** approves `SPEC_review-2-fixes.md` (2026-12-20).
- [x] **Owner** approves (2026-12-20, with the spec) the S4 behavior change: cross-host, cross-origin, and
      non-JSON write requests are refused.

## Step 1 — server (S2, S3, S4, S5)

### S2 — line endings kept on manifest edits (F2, F3)
- [ ] Unit: CRLF `createItem` changes only the list; all other bytes equal.
- [ ] Unit: CRLF `deleteItem` removes only the one list line.
- [ ] Unit: CRLF no-op `reorderScenes` returns `changed: false`; mtime unchanged.
- [ ] Unit: LF results are byte-identical to before.
- [ ] Fail proof `R-S2`: a scratch two-argument `joinNote` call fails `npm test` with `R-S2` in the title; reverted.

### S3 — scoped restore check (F5)
- [ ] Unit: per-scene restore of A succeeds after B leaves the manifest.
- [ ] Unit: whole-book restore of the same snapshot still returns `bad-payload`.
- [ ] Unit: an out-of-scope `../x.md` entry still refuses.
- [ ] Unit: a string `scenes` returns `bad-payload`.

### S4 — local-only request guard (F18, F6)
- [ ] Unit: `checkRequest` passes and fails each rule, as listed in the spec.
- [ ] API: foreign `Host` → 403; foreign `Origin` on PUT → 403.
- [ ] API: `text/plain` `POST /api/projects` → 415; no folder created.
- [ ] API: all existing api tests pass.
- [ ] Browser (QA server): UI loads, saves a scene, creates a project.
- [ ] Electron on a QA fixture: the app opens and saves.
- [ ] Fail proof `R-S4`: removing the `checkRequest` call fails `npm test` with `R-S4` in the title; reverted.

### S5 — no temp litter (F21, F10)
- [ ] Unit: a failing rename leaves no `.tmp-` file.
- [ ] Unit: two temp names for one target differ.

### Step 1 close-out
- [ ] `npm run check` passes with 0 failures.
- [ ] `ARCHITECTURE.md` notes the request guard, the line-ending rule, and the restore scope.
- [ ] `DISCOVERY_vault.md` notes the CRLF and temp-file gotchas.
- [ ] `CHANGELOG.md` `[Unreleased]` has Fixed and Security entries for S2–S5.
- [ ] `specialist-rag` domain re-indexed after the merge (if the domain exists).
- [ ] **Owner** approves the step 1 merge.

## Step 2 — client and shell (S1, S6, S7)

### S1 — honest save failure (F1)
- [ ] Browser: a save after an outside rename shows the error notice and "Save failed".
- [ ] Browser: after that failure, leaving the note still asks.
- [ ] Browser: a normal save still says "Saved — N words" and clears dirty.
- [ ] Browser: the `stale-mtime` path keeps its notice and Reload button.

### S6 — quit order (F7)
- [ ] Repro recorded (reproduced, or not reproduced and left unpatched).
- [ ] If fixed: Cmd+Q, Stay, Save succeeds.
- [ ] If fixed: Cmd+Q, Leave quits cleanly.

### S7 — serialized dictionary saves (F8)
- [ ] Repro recorded (reproduced, or not reproduced and left unpatched).
- [ ] If fixed: two overlapping adds both land in `Studio/dictionary.json` and the rail.
- [ ] If fixed: a project switch during a queued save writes nothing to the new project.

### Step 2 close-out
- [ ] `npm run check` passes with 0 failures.
- [ ] Browser snapshots and screenshots from QA are deleted.
- [ ] `ARCHITECTURE.md` notes the save-failure rule and the dictionary save chain.
- [ ] `CHANGELOG.md` `[Unreleased]` has Fixed entries for S1, S6, S7.
- [ ] `:4599` restarted with `node scripts/restart-server.js`.
- [ ] **Owner** approves the step 2 merge.

## Release

- [ ] **Owner** approves the release tag.
