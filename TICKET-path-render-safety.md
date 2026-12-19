# TICKET: Path and render safety

Status: **done** — built, verified, merged to main as e03b099 (2026-12-18); owner signed off 2026-12-18 (`GATE_path-render-safety.md` all boxes checked).
Companion gate: `GATE_path-render-safety.md`.
Source: repo review 2026-12-16 (`archive/reviews/review-2026-12-16.md`). Codes use the letter **H** shared with
`TICKET-frontmatter-integrity.md` (defines H) and `TICKET-editor-state.md`.
This ticket owns H6–H12.

| Code | Review | Verdict | Finding |
|---|---|---|---|
| H6 | F9, F26 | C | `escapeHtml` does not escape `"`; a wiki-link target injects HTML attributes (script on hover) in note, compile, and snapshot views. |
| H7 | F14, F27 | C | `deleteItem` branches on the first raw path segment; `Characters/../<Title> Manuscript.md` deletes the manifest; `Characters/../Beats/x.md` deletes a scene with no mtime guard. |
| H8 | F10, F32 | P | Snapshot restore joins `scene.path` from the snapshot payload without `resolveSafePath`. |
| H9 | F11 | C | `ensureSceneListed` does not sanitize the title; any non-plot, non-character file opened in the editor is appended to the scenes list on save. |
| H10 | F8 | C | `sceneFolder: /` (scenes beside the manifest) yields absolute scene paths (`/X.md`) that `resolveSafePath` rejects; open, save, and delete fail. |
| H11 | F39 | P | `new URL(req.url, host)` runs outside the `try` in `server/index.js:408`; a malformed Host may crash the server. |
| H12 | F31 | C | `index.js`, `project.js`, `snapshots.js` import `fs`, against the CLAUDE.md ground rule. |

Scope: `web/markdown.js`, `server/project.js`, `server/snapshots.js`,
`server/index.js`, `server/vault.js`, `server/projects.js`, `web/app.js`
(`kindFromPath` caller of scene-ensure only), tests.

## Problem

CLAUDE.md: "Never write outside" the project; "Scene deletion is
mtime-guarded"; "Nothing outside `vault.js` and `projects.js` imports `fs`."
TICKET-snapshots: "Every route guarded by the existing resolveSafePath
boundary." The renderer comment says "the renderer never renders untrusted
HTML." Each row above breaks one of these.

## Expected behavior

- **H6** — `escapeHtml` escapes `&`, `<`, `>`, `"`, `'`. Wiki-link targets are
  escaped for attribute context. Bold/italic passes are masked out of
  `data-link` the same way strikethrough is (review F43 is the same mask; it is
  in scope only as far as the mask covers it).
- **H7** — `deleteItem` normalizes the path (`path.posix.normalize`), refuses
  any `..` segment, then branches. Plot: exactly the manifest's plot note.
  Character: a direct `.md` child of `Characters/`. Everything else follows
  the scene path with its manifest and mtime guard.
- **H8** — Reproduce first: a crafted snapshot file in a temp fixture with a
  payload path of `../outside.md`, sent through `POST` restore with a matching
  mtime. Then: restore runs `resolveSafePath` on every payload path and
  accepts only paths that are scenes in the current manifest. Others are
  refused before any write. If the repro fails, record it in the gate and
  still add the guard (the ticket's own TICKET-snapshots clause requires it).
- **H9** — `POST /api/scene-ensure` takes `{ title, path }` (today it takes
  `{ title }` only; the client call is `web/app.js:1380`). The server runs
  `sanitizeTitle` on the title and refuses an invalid one (400). It appends
  only when `path` equals `sceneRelPath(manifest, title)` (a direct child of
  `sceneFolder`) and that file exists. Otherwise it returns 400 with zero
  writes. The client sends `note.path` with the title.
- **H10** — `readManifest` normalizes `sceneFolder`: strip leading/trailing
  `/`; empty means the project root (`.`). `sceneRelPath` never returns an
  absolute path.
- **H11** — Reproduce first: a raw socket request with `Host: a b`. Then move
  the URL parse inside the `try`; a bad Host gets 400 and the server keeps
  serving.
- **Build order inside this step:** H6, H10, H7, H8, H9, H11, then H12 last.
  H12 moves code that H7–H10 edit, so it runs after them on a green suite.
- **H12** — Precondition: `test/architecture.test.js` exists only as an
  untracked owner file, though `ARCHITECTURE.md` § Seams cites it. The owner
  approves committing it (gate box) before H12 starts. Then move the `fs`
  work out of `index.js`, `project.js`, and `snapshots.js` behind `vault.js`
  (note, manifest, snapshot file operations and the static asset read) and
  `projects.js` (project lifecycle). This reaches the end state that
  `ARCHITECTURE.md` § Seams already names ("Ideally only `vault.js` and
  `projects.js` import `fs`") and matches the `CLAUDE.md` ground rule, so no
  document conflict remains. Fix the
  stale file headers (`index.js:4`, `vault.js:2`, `project.js:6`,
  `projects.js:8-9`, `snapshots.js:4`). Update ARCHITECTURE.md's fs boundary
  section in the same change.

## Constraints

- Scene add/remove order and the stale-mtime refusal stay as documented.
- `ensureSceneListed` stays a stitch; do not widen it into a root fix.
- A P finding (H8, H11) is reproduced before it is fixed. A repro that fails is
  recorded in the gate; H8 is still guarded per TICKET-snapshots.
- H12 moves code; it does not change behavior. The full suite stays green
  before and after each move.

## Non-goals

- Other review findings: F5–F7, F15–F25, F30, F33, F36–F38, F40–F63,
  except the part of F43 that the H6 link mask covers.
- The part of review F11 where the stitch re-adds a scene the owner removed
  in Longform. The server cannot tell that removal from a Longform
  re-serialize. The permanent fix is the owner's Longform setting. Origin/Host CSRF checks (F15/F33) and body size limits (F40) stay out.
- A Content-Security-Policy header (possible follow-up).

## Mechanized rules

- **R-H6 render-attribute rule** (`test/markdown.test.js`): a hostile corpus
  (quotes, `'`, `<`, `on*=` in link targets, aliases, tags, emphasis inside
  links). Every attribute in the output must be in the allowlist
  `{href, class, data-link, data-tag}`, and no attribute value may contain an
  unescaped `"`. New renderer constructs extend the corpus.
- **R-H7/H8/H9 traversal rule** (`test/items.test.js`, `test/snapshots.test.js`):
  one shared traversal corpus (`../x.md`, `Characters/../<manifest>`,
  `Plot/../Beats/x.md`, absolute paths, `\` separators, `%2e%2e`) run against
  `deleteItem`, restore, and `ensureSceneListed`. Each must refuse with zero
  bytes changed (checked by hashing the fixture before and after).
- **R-H12 fs-boundary rule** (`test/architecture.test.js`): only `vault.js`
  and `projects.js` in `server/` import `node:fs` (any import or `require`
  form). The baseline only shrinks; its end state for this ticket is those two
  files. The untracked `test/architecture.test.js` predates this ticket;
  extend it rather than replace it.
- Fail proof for each rule: add a scratch violation (drop the `"` escape; skip
  normalization; add `import fs from 'node:fs'` to `project.js`), confirm
  `npm test` fails naming the rule, revert.
- H10, H11: plain regression tests; no class rule.

## Acceptance tests

1. H6: R-H6 passes; probe `[[x" onmouseover="alert(1)]]` renders an inert
   `data-link` value; browser note view shows the literal text, no handler.
2. H7: R-H7 passes; a legit character and plot delete still work; manifest
   survives `Characters/../<manifest>` (API returns 400).
3. H8: repro recorded (result in gate); R-H8 passes; legit per-scene and
   whole-book restore still pass existing tests.
4. H9: invalid title → 400 zero writes; file outside `sceneFolder` is not
   appended; normal scene save still stitches an inline `scenes: []`.
5. H10: fixture with `sceneFolder: /` opens, saves, and deletes a scene.
6. H11: repro recorded; raw request with a bad Host gets 400; a following
   normal request succeeds.
7. H12: R-H12 passes with baseline `{vault.js, projects.js}`; headers and
   ARCHITECTURE.md match the code.
8. `npm run check` green; browser pass (light + dark) on a QA fixture.
