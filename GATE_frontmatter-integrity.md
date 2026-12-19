# Gate: Frontmatter integrity on scene save

Companion to `TICKET-frontmatter-integrity.md` (approved 2026-12-16).
Step 1 of 3 in the review-hardening run (H1–H16). Steps run in order:
this gate, then `GATE_path-render-safety.md`, then `GATE_editor-state.md`.
Step 1 and step 3 both edit `doSave` in `web/app.js`, so they do not run in
parallel. The agent verifies with tests and a browser pass on a QA fixture
(never the real vault). The owner signs off the write-path change.

## Owner approval (before build)

- [x] The owner approves `TICKET-frontmatter-integrity.md` (2026-12-16).

## Behavior acceptance tests

### H1 — newline in synopsis/status
- [x] Unit + API: `\n`, `\r`, `\r\n` in synopsis or status → 400
      `invalid-value`, fixture bytes unchanged (hash before/after).
- [x] Browser: Enter in Synopsis inserts no line break; a pasted two-line
      synopsis saves as one line.
- [x] Fail proof: drop the server newline check; `npm test` fails naming
      R-H1; reverted.

### H2 — no re-serialize of unchanged fields
- [x] R-H2/H3 round-trip table passes (LF, CRLF, single-quoted,
      double-quoted with `\"` and `\\`, bare, block scalar, missing key).
- [x] Five body-only saves leave `synopsis: "He said \"no\""` byte-identical.
- [x] `status: 'draft'` survives a body-only save unchanged.
- [x] Client sends `synopsis`/`status` only when the field changed (network
      payload checked in the browser pass).
- [x] Fail proof: drop the equal-value skip; `npm test` fails naming R-H2;
      reverted.

### H3 — line endings kept
- [x] CRLF fixture with an edited synopsis keeps `\r\n` on every frontmatter
      line.
- [x] Fail proof: restore `lines.join('\n')`; `npm test` fails naming R-H3;
      reverted.

### H4 — block value does not block the body save
- [x] Scene with `synopsis: |` block: body-only save returns 200 and writes
      the body; frontmatter bytes unchanged.
- [x] Editing that field returns 400 naming the field, zero writes.
- [x] Browser: the field shows read-only with "Multi-line value — edit in
      Obsidian".

### H5 — consistent read
- [x] Code inspection: `readNote` takes text and mtime from one fd.
- [x] Test: after an atomic rename write, `readNote` returns the new text and
      the new mtime together.

## Close-out

- [x] `npm run check` green; browser pass light + dark on a QA fixture;
      QA server stopped; temp snapshots/screenshots deleted.
- [x] `ARCHITECTURE.md` known-boundaries text matches (multi-line refusal,
      changed-fields-only save).
- [x] `DISCOVERY_vault.md` gains the quote/escape round-trip gotcha.
- [x] `CHANGELOG.md` `[Unreleased]` entry.
- [x] Default :4599 restarted via `node scripts/restart-server.js`.

## Owner review gates

- [x] The owner reviews a scene save live on a fixture (synopsis with quotes,
      CRLF scene, block synopsis) and approves the changed save path. Owner signed off 2026-12-18.
- [x] Merge of step 1. Work landed on main as b5578c9 (2026-12-16); owner sign-off 2026-12-18.
