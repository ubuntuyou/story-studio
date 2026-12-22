# SPEC: Review fixes (2026-12-20 repo review)

Status: **done** — `GATE_review-fixes.md` all boxes checked. Approved by the owner 2026-12-20. Implementation: Muse. Companion gate: `GATE_review-fixes.md`.
Source: `/tmp/review-story-studio-2026-12-20.md` (Part A of `/repo-review`, at `c9fca73`).

## Part 1 — General

### Scope

This spec fixes the high and medium findings from the 2026-12-20 review that
have verdict C (confirmed) or P (plausible). The codes in this spec use the
letter **V** ("verified review fix"): `V1`…`V10`. Mechanical rules use
`R-V<n>`, after the `R-H<n>` rules from the earlier hardening run. The work
makes the gate green again, closes one data-loss path on the server, fixes
one rendering defect, and closes six editor and timeline lifecycle defects.

| Code | F-code | Verdict | Finding |
|------|--------|---------|---------|
| V1 | F21, F13 | C | Six test files copy the live vault and hard-code its content. The gate is red (349/351). |
| V2 | F1 | C | `deleteItem` checks only the folder. It deletes the manifest or an unlisted file. |
| V3 | F22 | C | Wiki-link text is escaped twice. `[[Winter's Fire]]` shows `Winter&#39;s Fire`. |
| V4 | F2 | C | The client refetches and retries a scene delete, so the stale-mtime guard never refuses. |
| V5 | F3 | C | Synopsis and status edits never set `state.dirty`. Navigation drops them with no prompt. |
| V6 | F11 | C | Boot applies the theme before `themeMediaQuery` exists. `system` mode on a dark OS paints light. |
| V7 | F5 | P | A save that resolves after navigation clears `state.dirty` for the next note. |
| V8 | F4 | P | A timeline GET from project A resolves after a switch and writes A's items into B's state. |
| V9 | F27 | P | `resetProjectState` drops the editor reference without a destroy. The editor, its timers, the timeline instance, and the popovers survive a project switch. |
| V10 | F10 | P | Two overlapping timeline commits send one mtime. The second one gets 409 and rolls back. |

### Constraints

- Surgical writes only. A save edits only the target region and keeps unknown
  frontmatter fields and their order byte-for-byte (CLAUDE.md § Ground rules).
- Only `server/vault.js` and `server/projects.js` import `fs`. The
  `test/architecture.test.js` allowlist enforces it.
- Scene remove order stays file first, then manifest entry (owner-confirmed).
  Scene removal stays mtime-guarded and refuses before any deletion.
- Every removal keeps its exact-consequence confirmation.
- Tests never touch the real vault. Winter's Fire prose never enters git.
  V1 fixtures use real file names and frontmatter keys only. Bodies are
  neutral filler words that the agent writes (for example `word word word`).
  Novel text is never copied.
- `scripts/qa-server.js` keeps copying the vault into `/tmp`. That is the
  sanctioned QA path and is out of V1.
- Every P finding (V7–V10) is reproduced before it is fixed. A P finding that
  does not reproduce is recorded in the gate file and left unpatched. A race
  that a browser cannot time names a substitute test (a stubbed `api.js`
  promise that the test resolves by hand).
- Browser QA runs only against `node scripts/qa-server.js` fixtures, never the
  real vault. Restart :4599 only with `node scripts/restart-server.js`.
- Never regenerate a baseline to make a build pass.

### Non-goals

- Every finding the owner did not pick: F6–F9, F12, F14–F20 (Spec axis);
  F23–F26, F28–F47 (Standards axis); all project-doc findings.
- V1 does not add a formatter, a linter, or a pre-commit hook (F30).
- V2 does not change character or plot-note removal.
- V4 does not change the server guard. Only the client stops retrying silently.
- V8 and V9 do not change the timeline sidecar format or any server route.
- V9 does not extract the popovers into a shared module (F38) or split
  `web/app.js` (F29).

## Part 2 — Product

### What to build

**V1 — deterministic test fixtures.**
- Add `test/helpers/fixture.js`. It exports
  `makeProjectFixture({ prefix }) → { root, project, cleanup }`.
- The helper writes a synthetic project into `fs.mkdtempSync(os.tmpdir())`:
  - `Winter's Fire Manuscript.md` in Longform 2.1 form (`longform:` block,
    `format: scenes`, `sceneFolder: Beats`, an indented `scenes:` list).
  - The scene, plot, and character files that the six test files name, with
    the frontmatter keys that the tests read. Only Birth of a Flame has a
    `synopsis:`. No scene has `status:`.
  - Bodies with `cssclasses: [indent]` and the `[[Winter's Fire]]` day marker,
    as in the vault, and filler words.
- `test/api.test.js`, `items.test.js`, `reorder.test.js`, `snapshots.test.js`,
  `vault.test.js`, and `word-target.test.js` use the helper. None of them reads
  `~/Obsidian`.
- Rule `R-V1` in `test/architecture.test.js`: no `test/**/*.js` file contains
  `Obsidian` or `My Vault`. The baseline is empty.
- Update the CLAUDE.md caution "No scene has `status:` yet". It describes the
  vault, not the tests, and the vault now has one.

**V2 — scene delete is scoped to the manifest list.**
- In `deleteItem` (`server/project.js`), the scene branch requires that `norm`
  equals `sceneRelPath(manifest, t)` for some `t` in `manifest.scenes`. Check
  this before the mtime guard and before any `removeFile`.
- A path that fails returns `{ ok:false, reason:'unknown-item' }` (HTTP 400,
  the current mapping).
- The manifest path is always refused, in every `sceneFolder` layout.

**V3 — single escape for wiki-link text.**
- In `web/markdown.js`, the wiki-link replacement emits `text` as is, because
  `out` is already escaped. `data-link` stays as it is.
- `[[Winter's Fire]]` renders `Winter&#39;s Fire` in the HTML source, so the
  page shows `Winter's Fire`. `[[a<b]]` stays escaped once.

**V4 — stale delete asks again.**
- `confirmRemove` (`web/app.js`) sends the `manifestMtimeMs` that the binder
  was rendered from. It does not refetch the project before the delete.
- On `stale-mtime`, the client does not retry. It refetches the project,
  re-renders the binder, and shows the status "The manifest changed. Confirm
  the removal again." The scene stays in place.
- If the scene is still listed, the inline remove confirmation opens again for
  the same scene, with the exact-consequence text.

**V5 — synopsis and status are dirty-tracked.**
- `input` listeners on the synopsis and status fields set `state.dirty = true`.
- After a save, `state.dirty` clears only when the editor body, the synopsis,
  and the status all equal the values that were sent.
- `confirmDiscardIfDirty` and `beforeunload` then guard these fields with no
  other change.

**V6 — theme boot order.**
- Assign `themeMediaQuery` before `loadTheme()` in the boot block.
- A stored `{ mode: 'system' }` on a dark OS keeps the dark scheme that the
  pre-paint bootstrap applied.

**V7 — a stale save does not touch the next note.**
- `doSave` captures `editorRenderToken` (and the note path) when it starts.
- After each `await`, if the token changed, it writes no `state.dirty`,
  `state.liveBaseline`, `state.liveDelta`, or editor-bound UI. It may still set
  a status line naming the saved note.

**V8 and V9 — one reset path for per-project UI.**
- `resetProjectState` calls `destroyEditor()`, `destroyTimelineInstance()`,
  `closeMenu()`, and `closeItemMenu()`, and increments `timelineMountId`.
  It also sets `timelineReady = null`.
- Each of those calls is safe when there is nothing to destroy.
- `timelineCommit` captures `state.projectPath` before its `await`. It returns
  `{ ok:false, reason:'project-changed' }` with no PUT if the path changed.
- Rule `R-V2` in `test/architecture.test.js`: the body of `resetProjectState`
  contains `destroyEditor()`, `destroyTimelineInstance()`, and
  `timelineMountId +=` (or `++`).

**V10 — timeline commits are serialized.**
- In `web/timeline.js`, `commit()` chains onto one in-flight promise. Each
  commit starts after the previous one settles, so it reads the mtime that the
  previous commit stored.
- A commit that is queued while another runs sends the newest `items` and
  `acts` when it starts. Two quick arrow presses make two PUTs in order, and
  both succeed.

### Where it lives

| Code | Files |
|------|-------|
| V1 | `test/helpers/fixture.js` (new), the six test files named above, `test/architecture.test.js`, `CLAUDE.md` |
| V2 | `server/project.js` (`deleteItem`), `test/items.test.js` |
| V3 | `web/markdown.js`, `test/markdown.test.js` |
| V4 | `web/app.js` (`confirmRemove`) |
| V5 | `web/app.js` (note editor render, `doSave`) |
| V6 | `web/app.js` (boot block near line 4261) |
| V7 | `web/app.js` (`doSave`) |
| V8, V9 | `web/app.js` (`resetProjectState`, `timelineCommit`), `test/architecture.test.js` |
| V10 | `web/timeline.js` (`commit`) |

### Interfaces

- `makeProjectFixture({ prefix: string }) → { root: string, project: string, cleanup(): void }`.
  `root` is the temp vault folder. `project` is `<root>/Winter's Fire`.
- `deleteItem` result reasons stay the same set. V2 reuses `unknown-item`.
- `timelineCommit` adds the result reason `project-changed`.
- Rule names: `R-V1` (no live-vault reads in tests), `R-V2` (reset destroys
  per-project UI). Each rule's test title starts with its name.

### Patterns to follow

- Architecture rules: the `R-H15` test in `test/architecture.test.js`.
- Render-token checks: the existing `editorRenderToken` checks in `web/app.js`.
- Stale-mount checks: `timelineMountId` in `mountTimeline` (`web/app.js:1609`).
- Fixture copies in `/tmp`: the current `mkdtempSync` setup in `test/items.test.js:26`.

## Part 3 — Execution

### Build order

There are three steps, in order. Each step runs as one task in its own
worktree from the step commit. Steps 2 and 3 do not share files, but step 3 is
the largest and touches `test/architecture.test.js` after step 1, so the steps
run in order.

1. **Step 1 — gate and server (V1, V2).** V1 goes first, because every later
   gate needs a green suite. Then V2.
2. **Step 2 — renderer (V3).**
3. **Step 3 — client lifecycle (V4–V10).** One task, because V4–V9 all edit
   `web/app.js`. Order: reproduce V7, V8, V9, and V10 and record the result in
   the gate. Then V9/V8, V7, V5, V4, V6, V10.

### Acceptance tests

Commands: `npm run check` for unit and rule tests. Browser checks use
`node scripts/qa-server.js start` and the `browser-qa` skill.

- **V1**
  - `npm run check` passes with 0 failures.
  - `grep -rn "Obsidian\|My Vault" test/` returns nothing.
  - A test run with `HOME=/nonexistent npm test` passes, so no test reads the
    vault.
  - Fail proof `R-V1`: a scratch test file that names `My Vault` fails
    `npm test` with `R-V1` in the title. Revert it.
- **V2**
  - Unit: delete of `Winter's Fire Manuscript.md` with the current mtime returns
    `unknown-item`, and the manifest hash is unchanged.
  - Unit: a project with `sceneFolder: .` gives the same refusal for the manifest.
  - Unit: delete of `Beats/notlisted.md` and `Beats/sub/x.md` returns
    `unknown-item`, and both files still exist.
  - Unit: delete of a listed scene still succeeds (file first, then entry).
  - API: `DELETE /api/item` with the manifest path returns 400.
- **V3**
  - Unit: `renderMarkdown("[[Winter's Fire]]")` contains `>Winter&#39;s Fire</a>`
    and does not contain `&amp;#39;`.
  - Unit: `[[a<b]]` contains `a&lt;b` once and no `&amp;lt;`.
  - Browser: the note view shows `Winter's Fire` in a scene.
- **V4**
  - Browser: open the remove confirmation for a scene. Touch the fixture
    manifest (change its mtime). Confirm. The scene still exists. The status
    reads "The manifest changed. Confirm the removal again." A second
    confirmation removes it.
  - Network check: one DELETE per confirmation, never two.
- **V5**
  - Browser: edit the synopsis and click another rail item. The discard prompt
    appears. Cancel keeps the edit. The same for status.
  - Browser: save, then navigate. No prompt appears.
- **V6**
  - Browser: `browser_emulate_media` with dark color scheme, stored mode
    `system`. Reload. `document.documentElement` keeps the dark scheme
    attribute after boot.
  - Browser: the same check with light keeps the light scheme.
- **V7**
  - Repro first: a substitute test stubs `saveNote` with a promise the test
    resolves by hand. Navigate to note B and type, then resolve A's save.
    Before the fix, `state.dirty` is false. After the fix, it is true.
  - If no harness can run `web/app.js`, use a browser repro with a delayed
    route (`browser_run_code_unsafe` with `page.route` delay on `PUT /api/note`).
- **V8**
  - Repro first: delay `GET /api/timeline` for project A, close A, open B
    (no sidecar), and open the timeline. Before the fix, B shows A's items.
  - After the fix, B shows B's seed, and the fixture shows no write to B's
    sidecar until the user commits.
- **V9**
  - Repro first: open a scene in project A, open project B through the picker,
    and count `.cm-editor` nodes and pending timers. Record the result.
  - `R-V2` passes. Fail proof: remove `destroyTimelineInstance()` from
    `resetProjectState`; `npm test` fails naming `R-V2`. Revert it.
- **V10**
  - Repro first: delay `PUT /api/timeline` and press ArrowRight twice on a
    focused act handle. Before the fix, the second PUT gets 409 and the
    stale notice shows.
  - After the fix, two PUTs run in order, both return 200, and the sidecar
    holds the final act position.

### Gates

- Each step closes when its boxes in `GATE_review-fixes.md` are checked and
  `npm run check` is green.
- Owner-review gates: approval of this spec; the V1 fixture approach (filler
  bodies with real file names); the V4 behavior change (stale delete asks
  again instead of retrying); each step merge; the release tag.

### Consistency

- V1 replaces fixtures that copy the vault. That obeys "Tests never touch the
  real vault" more strictly than before. It keeps "Never author test prose
  into the repo", because the bodies are filler, not novel text. The owner
  confirms this reading at the V1 owner gate.
- V4 keeps the server guard and the exact-consequence confirmation. It changes
  only the client retry. The code comment that says the retry is deliberate is
  removed in the same change.
- V9 adds destroy calls to `resetProjectState`. `closeProject` already calls
  `destroyEditor()` first. The second call must be a no-op.
- No non-goal breaks a cited constraint.
