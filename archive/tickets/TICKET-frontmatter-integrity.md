# TICKET: Frontmatter integrity on scene save

Status: **done** — built, verified, merged to main as b5578c9 (2026-12-16); owner signed off 2026-12-18 (`GATE_frontmatter-integrity.md` all boxes checked).
Companion gate: `GATE_frontmatter-integrity.md`.
Source: repo review 2026-12-16 (`archive/reviews/review-2026-12-16.md`). Review finding numbers are
written `review F<n>` so they do not collide with the F1–F3 writer-gap codes.

Codes: this ticket and its two siblings (`TICKET-path-render-safety.md`,
`TICKET-editor-state.md`) share the letter **H** (hardening). H is unused by
earlier tickets and specs. This ticket owns H1–H5.

| Code | Review | Verdict | Finding |
|---|---|---|---|
| H1 | F1, F28 | C | A newline in synopsis or status is written raw into YAML and ends the frontmatter early. |
| H2 | F2 | C | Every scene save rewrites synopsis and status even when unchanged; quotes are dropped and backslashes grow on each save. |
| H3 | F29 (F2 part) | C | `editFrontmatter` joins with `\n` and turns CRLF frontmatter into LF. |
| H4 | F3 | C | A block or multi-line synopsis/status makes every save of that scene fail with 400; the prose is never written. |
| H5 | F35 | C (race needs a repro) | `readNote` reads the text, then stats the path; an external write between the two pairs old text with a new mtime. |

Scope: `server/vault.js` (`yamlScalar`, `parseFrontmatterScalars`,
`editFrontmatter`, `writeNote`, `readNote`), `web/app.js` (`doSave` payload,
synopsis/status inputs), `test/vault.test.js`, `test/api.test.js`.

## Context

The scene save path sends `synopsis` and `status` on every save
(`web/app.js:1351-1352`). The server rewrites those lines through
`editFrontmatter` (`server/vault.js:256-281`). The parser strips quotes but does
not unescape (`server/vault.js:238`). The writer escapes `\` and `"` but not
line breaks (`server/vault.js:244-249`), and it joins lines with `\n`.

## Problem

The project's first rule is "Surgical writes only … Never re-serialize
frontmatter. Keep unknown fields and their order byte-for-byte." Today a plain
save with no metadata change can alter bytes, and a typed newline can corrupt
the scene's frontmatter so Obsidian cannot read its properties.

## Expected behavior

- **H1** — The server refuses a synopsis or status that contains `\r` or `\n`
  (400, reason `invalid-value`, zero writes). The Synopsis field blocks Enter
  and flattens pasted line breaks to spaces before save. Status is an `<input>`
  and is covered by the server check.
- **H2** — A save writes a frontmatter key only when its value changed. The
  client sends `synopsis`/`status` only when the field differs from the value it
  loaded. The server also skips an edit whose new value equals the parsed
  current value. The parser unescapes `\"` and `\\` inside a double-quoted
  scalar, so the read value and the written value round-trip.
- **H3** — `editFrontmatter` keeps the frontmatter's dominant line ending
  (`dominantLineEnding`, already used by `editCharactersList`).
- **H4** — When synopsis/status is unchanged (H2), a block or multi-line value
  never reaches `editFrontmatter`, so the body saves. When the owner does edit
  such a field, the server refuses that field honestly (400, zero writes, the
  message names the field). The client shows the field read-only with a note
  "Multi-line value — edit in Obsidian" when the loaded value is a block.
- **H5** — `readNote` takes the text and the mtime from one file descriptor
  (`openSync`, `fstatSync`, read the same fd, `closeSync`). A rename-based
  external write then cannot pair new mtime with old text.

## Constraints

- Surgical writes: only the edited line changes. Unknown keys, order, quoting
  of untouched keys, and line endings stay byte-identical.
- `vault.js` remains the only module that touches note files.
- Tests run against temp copies under `/tmp` and clean up after themselves.
  Never author Winter's Fire prose in a test.
- H5 is a race. A deterministic repro is not possible in a unit test. The
  substitute is the fd-based read plus a test that `readNote` still returns
  the file's current mtime and text (see Acceptance).

## Non-goals

- Other review findings: F5–F7, F15–F25, F30, F33, F36–F38, F40–F63. The
  CRLF loss in manifest edits (review F18/F30) stays out.
- Editing block or multi-line values from the studio (H4 refuses honestly).
- Manifest edits (`createItem`, `deleteItem`, `reorderScenes`) still drop CRLF
  (review F18/F30). The byte-for-byte rule stays broken there until that
  finding is picked; this ticket restores it for note frontmatter only.
- Auto-save (owner-deferred).

## Mechanized rules

- **R-H2/H3 round-trip rule** (`test/vault.test.js`): a table of frontmatter
  fixtures (LF, CRLF, single-quoted, double-quoted with `\"` and `\\`, bare,
  block scalar, missing key). For each, `writeNote` with the body changed and
  synopsis/status equal to the parsed values must leave the frontmatter bytes
  identical. New fixtures are added to the table, never removed.
- **R-H1 newline rule** (`test/vault.test.js`): every scalar edit entry point
  (`editFrontmatter`, `writeNote`, `PUT /api/note`) refuses `\n`, `\r`, and
  `\r\n` in synopsis and status.
- Fail proof for each rule: reintroduce the old line (`lines.join('\n')`;
  drop the newline check) and confirm `npm test` fails naming the rule. Revert.
- H4 and H5 client/fd behavior: review only beyond the tests listed.

## Acceptance tests

1. H1: unit + API tests refuse newline values with zero bytes changed. Browser:
   Enter in Synopsis does not insert a line break; a pasted two-line synopsis
   saves as one line.
2. H2: R-H2/H3 table passes. A save of `synopsis: "He said \"no\""` five times
   leaves the line unchanged. `status: 'draft'` survives a body-only save.
3. H3: CRLF fixture with an edited synopsis keeps `\r\n` on every line.
4. H4: scene with `synopsis: |` block saves its body (200); an edit to that
   field returns 400 with zero writes; browser shows the read-only note.
5. H5: `readNote` uses one fd (code inspection); test confirms returned text
   and mtime match the file after an atomic rename write.
6. `npm run check` green; browser pass (light + dark) on a QA fixture.
