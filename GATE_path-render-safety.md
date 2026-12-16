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
- [ ] R-H6 render-attribute rule passes on the hostile corpus.
- [ ] `[[x" onmouseover="alert(1)]]` renders an inert `data-link`; browser
      note, compile, and snapshot views show no handler.
- [ ] Emphasis inside a link target no longer lands in `data-link`.
- [ ] Fail proof: drop the `"` escape; `npm test` fails naming R-H6; reverted.

### H7 — delete path normalization
- [ ] R-H7 traversal corpus: every entry refused, fixture hash unchanged.
- [ ] `Characters/../<Title> Manuscript.md` → 400; manifest present.
- [ ] Legit character, plot, and scene deletes still pass existing tests.
- [ ] Fail proof: skip normalization; `npm test` fails naming R-H7; reverted.

### H8 — snapshot restore path guard (P)
- [ ] Repro attempted first; result recorded here: ______
- [ ] R-H8 traversal corpus against restore: refused before any write.
- [ ] Existing per-scene and whole-book restore tests still pass.
- [ ] Fail proof: remove the restore path guard; `npm test` fails naming
      R-H8; reverted.

### H9 — scene-ensure validation
- [ ] Invalid title → 400, zero writes.
- [ ] A file outside `sceneFolder` is not appended on save.
- [ ] Normal scene save still stitches an inline `scenes: []`.
- [ ] R-H9 traversal corpus against `ensureSceneListed`: refused.
- [ ] Route takes `{ title, path }`; a `path` that is not
      `sceneRelPath(manifest, title)` → 400, zero writes.
- [ ] Fail proof: drop the `sanitizeTitle` call; `npm test` fails naming
      R-H9; reverted.

### H10 — `sceneFolder: /`
- [ ] Fixture with `sceneFolder: /`: open, save, delete a scene succeed;
      no absolute path reaches the client.

### H11 — malformed Host (P)
- [ ] Repro attempted first (raw socket, `Host: a b`); result recorded: ______
- [ ] Bad Host → 400; a following normal request succeeds.

### H12 — fs boundary
- [ ] R-H12 passes with baseline `{vault.js, projects.js}`.
- [ ] Fail proof: add `import fs from 'node:fs'` to `project.js`;
      `npm test` fails naming R-H12; reverted.
- [ ] File headers (`index.js`, `vault.js`, `project.js`, `projects.js`,
      `snapshots.js`) match the code.

## Close-out

- [ ] `npm run check` green; browser pass light + dark; QA server stopped;
      temp files deleted.
- [ ] `ARCHITECTURE.md` fs boundary and module sections updated in the same
      change; `CLAUDE.md` ground rule still true.
- [ ] `DISCOVERY_vault.md` / `DISCOVERY_snapshots.md` gain the traversal and
      `sceneFolder: /` gotchas.
- [ ] `CHANGELOG.md` `[Unreleased]` entry.
- [ ] Default :4599 restarted via `node scripts/restart-server.js`.

## Owner review gates

- [ ] The owner reviews delete, restore, and render behavior live on a
      fixture and approves the guarded paths.
- [ ] Merge of step 2.
