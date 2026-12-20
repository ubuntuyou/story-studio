# Gate: Review fixes (V1–V10)

Companion to `SPEC_review-fixes.md`. Source: the 2026-12-20 repo review.
Three steps run in order. The agent verifies with `npm run check` and a browser
pass on a QA fixture (never the real vault). The owner signs off the boxes
marked **Owner**.

## Owner approval (before build)

- [x] **Owner** approves `SPEC_review-fixes.md` (2026-12-20).
- [x] **Owner** approves (2026-12-20) the V1 fixture approach: real file names and keys,
      filler bodies, no novel text.
- [x] **Owner** approves (2026-12-20) the V4 behavior change: a stale delete asks again
      and does not retry.

## Step 1 — gate and server (V1, V2)

### V1 — deterministic fixtures (F21, F13)
- [x] `test/helpers/fixture.js` exists and exports `makeProjectFixture`.
- [x] The six test files use the helper; `grep -rn "Obsidian\|My Vault" test/` is empty.
- [x] `HOME=/nonexistent npm test` passes.
- [x] `npm run check` passes with 0 failures.
- [x] Fail proof `R-V1`: a scratch test naming `My Vault` fails `npm test` with `R-V1` in the title; reverted.
- [x] CLAUDE.md caution about `status:` is updated.

### V2 — delete scoped to the manifest list (F1)
- [x] Unit: manifest delete returns `unknown-item`; manifest hash unchanged.
- [x] Unit: `sceneFolder: .` project refuses the manifest the same way.
- [x] Unit: `Beats/notlisted.md` and `Beats/sub/x.md` refused; both files still exist.
- [x] Unit: a listed scene still deletes (file first, then entry).
- [x] API: `DELETE /api/item` with the manifest path returns 400.

### Step 1 close-out
- [x] `ARCHITECTURE.md` notes the fixture helper and the delete scope rule.
- [x] `CHANGELOG.md` `[Unreleased]` has a Fixed entry for V1 and V2.
- [x] `DISCOVERY_vault.md` or `DISCOVERY_projects.md` notes the delete gotcha.
- [x] **Owner** approves the step 1 merge. Approved 2026-12-20.

## Step 2 — renderer (V3)

### V3 — single escape for wiki-link text (F22)
- [x] Unit: `[[Winter's Fire]]` contains `>Winter&#39;s Fire</a>` and no `&amp;#39;`.
- [x] Unit: `[[a<b]]` escapes once.
- [x] Browser: the note view shows `Winter's Fire` in a scene.

### Step 2 close-out
- [x] `CHANGELOG.md` `[Unreleased]` has a Fixed entry for V3.
- [x] **Owner** approves the step 2 merge. Approved 2026-12-20.

## Step 3 — client lifecycle (V4–V10)

### Repro record (before any step 3 fix)
- [x] V7 repro result recorded here: **reproduced** (delayed PUT /api/note; save A, navigate to B, type, release A's save → navigation to Portent showed no discard dialog: `dialogAfterRelease: 0`).
- [x] V8 repro result recorded here: **reproduced** (delayed first GET /api/timeline in A, switch to B via picker, release GET, open B timeline → B showed A's scenes and `A-ONLY-NOTE`: `bTimelineHasAOnlyNote: true`).
- [x] V9 repro result recorded here: editor count 0 after switch both before and after — `showView('projects')` destroys the editor first, masking the reset leak via the picker. `resetProjectState` is still made self-sufficient (destroy calls + `timelineMountId` bump) per the spec; the mountId bump is what closes the pending-GET leak seen in V8.
- [x] V10 repro result recorded here: **reproduced** (delayed first PUT /api/timeline; ArrowRight twice on second act handle → two PUTs, statuses `[200, 409]`, stale notice shown).
- [x] Each P finding that did not reproduce is marked "not reproduced, left unpatched". V9 did not reproduce; the owner accepted its patch on 2026-12-20, because the `timelineMountId` bump in V9 closes the V8 leak.

### V4 — stale delete asks again (F2)
- [x] Browser: touch the manifest, confirm the remove; the scene stays; the status asks to confirm again.
- [x] Browser: the second confirmation removes the scene.
- [x] Network: one DELETE per confirmation.

### V5 — synopsis and status are dirty-tracked (F3)
- [x] Browser: a synopsis edit plus navigation shows the discard prompt; Cancel keeps the edit.
- [x] Browser: the same for status.
- [x] Browser: after a save, navigation shows no prompt.

### V6 — theme boot order (F11)
- [x] Browser: dark OS plus stored `system` mode stays dark after boot.
- [x] Browser: light OS plus stored `system` mode stays light after boot.

### V7 — a stale save does not touch the next note (F5)
- [x] The repro (substitute test or delayed route) fails before the fix and passes after it.

### V8 — timeline GET cannot cross projects (F4)
- [x] The delayed-GET repro shows A's items in B before the fix and B's seed after it.
- [x] B's sidecar has no write until the user commits.

### V9 — reset destroys per-project UI (F27)
- [x] After a project switch, one `.cm-editor` node or none remains, and no timer from A fires.
- [x] `R-V2` passes.
- [x] Fail proof `R-V2`: remove `destroyTimelineInstance()` from `resetProjectState`; `npm test` fails naming `R-V2`; reverted.

### V10 — timeline commits are serialized (F10)
- [x] The delayed-PUT repro shows a 409 before the fix.
- [x] After the fix: two PUTs in order, both 200, the sidecar holds the final act position.

### Step 3 close-out
- [x] `npm run check` passes with 0 failures.
- [x] `ARCHITECTURE.md` notes the single reset path and the commit queue.
- [x] `CHANGELOG.md` `[Unreleased]` has a Fixed entry for V4–V10.
- [x] `DISCOVERY_timeline.md` notes the commit queue.
- [x] QA server stopped; snapshots and screenshots deleted.
- [x] :4599 restarted with `node scripts/restart-server.js`.
- [x] **Owner** approves the step 3 merge. Approved 2026-12-20.

## Release

- [x] **Owner** approves the release tag. Approved 2026-12-20 (v0.4.0).
