# Discovery — vault.js

Living notes on the gotchas and invariants of the deep module that owns the
filesystem. Update when a gotcha appears.

## Filesystem invariants

- **Never re-serialize frontmatter.** Parse and join bytes, edit lines in
  place. A round-trip must be byte-identical outside the edited region
  (archive/gates/GATE_story-studio.md A5–A7).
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
markers (`[[<Title>]]`) and heading lines. These are NOT prose.
`stripToText` and `stripLeadingTitleLines` drop them. Mid-sentence wiki
links keep their text; `[[target|alias]]` projects the alias.

## Link resolution

Basename index, lowercased, sans `.md`, first match wins, ambiguous names
are flagged. Hidden directories and `Snapshots/` are excluded. A root-level
`STUDIO_DIR` (`Studio/`) is excluded too; a nested `Studio/` is indexed.

## Studio folder

`STUDIO_DIR` (`'Studio'`) names the visible folder inside a project that
holds studio-owned data: `timeline.json`, `daily-goal.json`, and
`snapshots/`. Visible so vault sync carries it. `migrateStudioData(dir)`
moves old-layout files (`.story-studio/`, `.daily-goal.json`, `.snapshots/`)
into it with `renameSync` only — never overwrites, never deletes a file;
conflicts and errors are reported, empty old folders are removed with
`rmdirSync`. `server/index.js` calls it once per project folder per process.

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
- **Plot note is fixed-name** (`Plot/<Title>.md`), single note, no picker,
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

Tests build synthetic projects with `test/helpers/fixture.js`
(`makeProjectFixture`) under `mkdtempSync(os.tmpdir())` — invented names,
real frontmatter keys, filler bodies. No test reads the live
vault (rule `R-V1`); `scripts/qa-server.js` uses the same synthetic
project and copies a real one only when `--source` names its parent folder. The API tests spawn the server
against a fixture on a random free port.

## Traversal and sceneFolder: / gotchas (2026-12-18)

- **All item paths pass `deleteItem` through one contract**: absolute paths and any
  raw `..` segment are refused outright (`bad-path`); only then is `path.posix.
  normalize` applied, and the single normalized path is classified once. A path that
  escapes and re-enters the project is never a legitimate item.
- **Plot**: exactly `Plot/<Title>.md` (the manifest's own plot note). Nothing else
  under `Plot/` is deletable.
- **Characters**: exactly two segments ending in `.md` under `Characters/`. A
  nested path (`Characters/Sub/x.md`) is refused.
- **Scenes**: a scene delete is scoped to the manifest list — `norm` must
equal `sceneRelPath(manifest, t)` for a listed `t`, checked before the mtime
guard. The manifest itself, unlisted scene-folder files, and nested paths
refuse as `unknown-item`; a folder-only check previously let an unlisted
file through to deletion (review V2).
- **Scenes**: sceneFolder `'.'` (a manifest with `sceneFolder: /`) means scenes
  live beside the manifest — exactly one segment, never a path. Any other folder
  must match the normalized `sceneFolder` exactly. `normalizeSceneFolder` collapses
  surrounding slashes and turns the empty string (`/`) into `.`.
- **Snapshot restore**: every payload path is resolved inside the project AND must
  be a current manifest scene (H8). Any other path refuses the whole restore.
- **Windows `fsync`**: Windows refuses `fsync` on a handle opened with `'r'`
  (`EPERM`). `writeTextAtomic` writes and syncs through one `'w'` handle.
- **Path separators**: a project-relative path always uses `/`. Build it with
  `relPath(dir, abs)` or `path.posix.join`. `path.relative` and `path.join`
  return `\` on Windows, and such a path never matches a manifest entry.
- **Windows: two writes in one clock tick share an mtime.** A file written
  twice within the same tick keeps the same `mtimeMs`, so an mtime guard
  sees no change. A test that needs a stale mtime must set a later mtime
  with `fs.utimesSync`; a bare second write fails at random on Windows.
- **CRLF manifests**: splitting frontmatter on `'\n'` leaves `\r` on each line,
  and a two-argument `joinNote` writes `\n` delimiters. Both rewrite bytes
  outside the edit. Split on `/\r?\n/` and pass `dominantLineEnding(text)`
  (enforced by `R-S2`). A no-op edit must compare equal to the original.
- **Temp files**: `writeTextAtomic` names its temp file
  `.tmp-<base>.<pid>.<hex>` and unlinks it on any failure, so a failed write
  or rename never leaves litter for Remotely Save to sync.
