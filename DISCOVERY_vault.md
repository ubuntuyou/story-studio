# Discovery — vault.js

Living notes on the gotchas and invariants of the deep module that owns the
filesystem. Update when a gotcha appears.

## Filesystem invariants

- **Never re-serialize frontmatter.** Parse and join bytes, edit lines in
  place. A round-trip must be byte-identical outside the edited region
  (GATE.md A5–A7).
- **Never touch the file on a no-op save.** Identical content returns
  `{ ok: true, changed: false }` and the file is not written.
- **Atomic writes.** Temp file in the same directory, fsync, rename, original
  filename. The tmp file starts with `.tmp-` and never leaves the directory.
- **Mtime optimistic lock.** `writeNote` (and `writeTextAtomic`) requires the
  client's numeric mtime and refuses on mismatch. No time-based grace window —
  Obsidian can rewrite a file between read and save.
- **Exclusive new files.** `writeNewFile` uses `wx` — the file is created
  only if absent; a pre-existing file (even one empty) is a hard refusal
  (`file-create-failed`), never an overwrite.

## Frontmatter is single-line scalars only

`editFrontmatter` edits `synopsis:` and `status:` as single-line scalars. It
refuses block scalars (`|`, `>`) or multi-line values, and refuses any value
containing `\r` or `\n` (`invalid-value`, zero writes). Empty-string values
round-trip as `null` — do not confuse "absent" with "empty".

**Changed-fields-only save (H2).** `writeNote` parses the current scalar
values and skips any edit whose value equals what is on disk — an unchanged
field is never re-serialized, and its bytes stay identical. The client
additionally sends only fields that differ from the loaded value.

**Quote round-trip.** `parseFrontmatterScalars` unescapes `\"` and `\\`
inside double-quoted scalars and `''` inside single-quoted ones (the exact
pair `yamlScalar` writes/reads). Double-quoted values that contain characters
the `safe` regex forbids are written back double-quoted, so a written value
round-trips; single-quoted values are not re-written when unchanged, so no
re-quote happens. A written single-quoted value is safe only if it round-trips
through this same parser — it does not round-trip through yamlScalar's bare
form, so never send single-quoted values in an edit expecting identity.

**Read-and-mtime consistency (H5).** `readNote` takes text and mtime from one
fd (`openSync`/`fstatSync`/read/`closeSync`), so an atomic rename write between
the two cannot pair old text with a new mtime.

**Null-valued absent keys are skipped** in `writeNote`: a client sending
`status: null` for a note that has no `status:` key leaves it unset rather
than adding an empty key.

## Structural lines vs prose

Scene bodies carry a leading block of structural lines — pure wiki-link
markers (`[[Winter's Fire]]`) and heading lines. These are NOT prose.
`stripToText` and `stripLeadingTitleLines` drop them. Mid-sentence wiki
links keep their text; `[[target|alias]]` projects the alias.

## Link resolution

Basename index, lowercased, sans `.md`, first match wins, ambiguous names
are flagged. Hidden directories and `Snapshots/` are excluded.

## Manifest order is authoritative

`project.js` takes `longform.scenes` from the manifest, not filenames and not
the plot note's `related:` list. If the manifest changes shape, `readManifest`
throws rather than guessing. An empty scenes list is tolerated.

## Windows line endings

`splitFrontmatter` tolerates `\r\n`. `joinNote` writes the delimiter ending
the caller chose, and `writeNote` passes `dominantLineEnding(original)`.
`editFrontmatter` re-joins with the fmText's own dominant ending, so CRLF
notes keep CRLF on any change — both the edited line and every line around it.

## Item management (v0.2)

- **Scene add order: manifest first, then file.** If the file can't be
  created, the manifest keeps the entry — the binder shows a "missing file"
  state instead of an orphaned file. The honest failure mode is "manifest
  says the scene exists, file is absent", never "file exists, manifest
  doesn't list it".
- **Scene remove order: file first, then manifest entry.** Every scene
  delete is mtime-guarded; the stale-mtime preflight refusal happens BEFORE
  any deletion (no other state is touched). If the manifest-entry removal
  then fails, the result is a partial success with an honest warning, not a
  rollback — the file is gone and the manifest still lists it; the user is
  told exactly that.
- **Plot note is fixed-name** (`Plot/Winter's Fire.md`), single note, no picker,
  no array. Add recreates the note (refuse if present); remove deletes the
  file only (no manifest involvement).
- **Characters live at the project root** (`Characters/<Title>.md`). No
  subfolder picker, no nested placement.
- **Duplicate titles are rejected per section** (case-insensitive): a scene
  whose title matches any manifest entry, a character whose title matches
  any existing character, a plot note that already exists. The check runs
  BEFORE any file is touched.
- **Titles are sanitized**: whitespace collapsed, 1–80 chars, no
  `/\:*?"<>|` or control characters, no trailing dot. The same sanitizer gates
  scene, character, and plot creation.
- **Stale manifest mtime on DELETE**: the client sends `manifestMtimeMs` from
  `GET /api/project`. The server refuses with 409 BEFORE deleting anything.
  A scene delete without a numeric `expectedMtimeMs` is refused outright
  (400) — there is no safe path without the guard.
- **`editScenesListAppend`/`Remove`** operate on frontmatter text only; they
  throw (never guess) when the scenes block is absent or the entry is
  missing. Removal is case-insensitive.

## Test fixture

The vault tests build a temp copy of Winter's Fire under `/tmp/` and must
never reference the real project folder. The API tests spawn the server
against a temp copy on a random free port.
