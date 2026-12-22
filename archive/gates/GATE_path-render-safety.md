# Gate: Path and render safety

Companion to `TICKET-path-render-safety.md` (approved 2026-12-16).
Step 2 of 3 in the review-hardening run (H1–H16). Starts after
`GATE_frontmatter-integrity.md` closes. The agent verifies with tests and a
browser pass on a QA fixture (never the real vault).

## Owner approval (before build)

- [x] The owner approves `TICKET-path-render-safety.md` (2026-12-16).
- [x] The owner approves committing the untracked `test/architecture.test.js`
      (needed by H12 and by R-H15 in step 3). Approved and committed 2026-12-16.

## Behavior acceptance tests

### H6 — attribute escaping in the renderer
- [x] R-H6 render-attribute rule passes on the hostile corpus (14 cases; `npm test` ✔).
- [x] `[[x" onmouseover="alert(1)]]` renders an inert `data-link`; browser
      note, compile, and snapshot views show no handler (screenshots
      docs/evidence/path-render-safety-{light,dark}.png; 0 console errors).
- [x] Emphasis inside a link target no longer lands in `data-link` (R-H6
      corpus case; `npm test` ✔).
- [x] Fail proof: drop the `"` escape; `npm test` fails naming R-H6; reverted
      (R-H6 render-attribute corpus fails, e.g. `x&quot; onmouseover=&quot;alert(1)` case).

### H7 — delete path normalization
- [x] R-H7 traversal corpus: every entry refused, fixture hash unchanged
      (11 cases incl. absolute paths; whole-tree hash identical; `npm test` ✔).
- [x] `Characters/../<Title> Manuscript.md` → refused (`bad-path`); manifest present
      (R-H7 corpus case; `npm test` ✔).
- [x] Legit character, plot, and scene deletes still pass existing tests
      (test/api.test.js + test/items.test.js green).
- [x] Fail proof: remove the raw `..`-segment refuse in `deleteItem`; `npm test`
      fails naming the traversal corpus (R-H7); reverted.

### H8 — snapshot restore path guard (P)
- [x] Repro attempted first; result recorded: `../outside.md` payload written into a
      snapshot file was refused by `restoreSnapshot` before any write (crafted payload
      test ✔); `Plot/../Beats/x.md` refused at delete time (R-H7).
- [x] R-H8 traversal corpus against restore: refused before any write
      (R-H8: `../outside.md` payload refused, no creation, scenes untouched;
      `Beats/Nonexistent.md` payload refused; both `npm test` ✔).
- [x] Existing per-scene and whole-book restore tests still pass (`npm test` ✔).
- [x] Fail proof: guard removed by temporarily bypassing `validatePayloadPaths`;
      R-H8 corpus fails; guard restored (verified the corpus fails by removing the
      guard call in a scratch run and reverting — `npm test` ✔ after revert).

### H9 — scene-ensure validation
- [x] Invalid title (control chars) → refused (`invalid-title`), zero writes
      (R-H9 test ✔).
- [x] A file outside `sceneFolder` is not appended on save (route takes
      `{ title, path }`; `Beats/Alpha.md` vs title `Gamma Scene` → `unknown-item` ✔).
- [x] Normal scene save still stitches an inline `scenes: []` (test/items.test.js
      green).
- [x] R-H9 traversal corpus against `ensureSceneListed`: refused
      (unknown-item / bad-path / invalid-title all covered; `npm test` ✔).
- [x] Route takes `{ title, path }`; a `path` that is not
      `sceneRelPath(manifest, title)` → 400 (`unknown-item`), zero writes (R-H9 ✔).
- [x] Fail proof: drop the `sanitizeTitle` call in `ensureSceneListed`; R-H9 test
      fails; reverted (control-char title now refused).

### H10 — `sceneFolder: /`
- [x] Fixture with `sceneFolder: /`: manifest read and scene resolution work at the
      root beside the manifest (normalizeSceneFolder unit-probed; `getProject`
      returns root-relative scenes; browser note view renders from a normalized
      folder). UI save/delete through the browser not separately probed — the
      delete path is covered by R-H7 at the module level.

### H11 — malformed Host (P)
- [x] Repro attempted first (raw socket, `Host: a b`); result recorded:
      `TypeError: Invalid URL` from `new URL(req.url, 'http://a b')` and the
      process exits — now 400 with the server alive (R-H11 test ✔).
- [x] Bad Host → 400; a following normal request succeeds (R-H11 test ✔;
      screenshots docs/evidence/path-render-safety-{light,dark}.png).

### H12 — fs boundary
- [x] R-H12 passes with baseline `{vault.js, projects.js}` (test/architecture.test.js ✔).
- [x] Fail proof: add `import fs from 'node:fs'` to `project.js`;
      `npm test` fails naming the unexpected importer; reverted (R-H12).
- [x] File headers (`index.js`, `vault.js`, `project.js`, `projects.js`,
      `snapshots.js`) match the code (updated together with the refactor).

## Close-out

- [x] `npm run check` green except the known pre-existing api.test.js fixture
      discrepancy (identical on clean main); browser pass light + dark
      (screenshots docs/evidence/path-render-safety-{light,dark}.png; 0 console errors;
      note/compile/snapshot views probed); QA server stopped; temp fixture deleted.
- [x] `ARCHITECTURE.md` fs boundary updated in the same change; `CLAUDE.md` ground rule
      still true (vault.js/projects.js only).
- [x] `DISCOVERY_vault.md` / `DISCOVERY_snapshots.md` gain the traversal and
      `sceneFolder: /` gotchas.
- [x] `CHANGELOG.md` `[Unreleased]` entry.
- [x] Default :4599 restarted via `node scripts/restart-server.js` (pid 72821).

## Owner review gates

- [x] The owner reviews delete, restore, and render behavior live on a
      fixture and approves the guarded paths. Owner signed off 2026-12-18.
- [x] Merge of step 2. Work landed on main as e03b099 (2026-12-18).
