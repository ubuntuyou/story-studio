# TICKET: Studio folder — move studio data to a visible `Studio/` folder

Status: **done** — built and owner-signed off 2026-12-20 (`GATE_studio-folder.md` all boxes checked). Originally ready to build (owner direction 2026-12-20: "move it to a visible folder").
Companion gate: `GATE_studio-folder.md`. Builder: Muse (pi). Branch: `ticket/studio-folder`.
Build this ticket before `TICKET-obsidian-wording.md`.

## Part 1 — General

### Scope

The studio keeps three kinds of its own data in hidden paths inside the project folder.
The sync tool (Remotely Save, in Obsidian) skips hidden paths, so this data does not reach
the remote. This ticket moves the data to one visible folder, `Studio/`, and migrates
existing projects without data loss.

| Data | Old path (in the project folder) | New path |
|---|---|---|
| Timeline | `.story-studio/timeline.json` | `Studio/timeline.json` |
| Daily goal | `.daily-goal.json` | `Studio/daily-goal.json` |
| Snapshots | `.snapshots/<name>.md` | `Studio/snapshots/<name>.md` |

### Constraints

- Only `server/vault.js` and `server/projects.js` import `fs`. All other modules call their exports.
- The migration never overwrites and never deletes a file. It moves with `fs.renameSync` only.
- Tests never touch the real vault. Tests use a temp directory under `/tmp/`.
- File formats do not change. Only the paths change.
- Do not add a dependency.
- Do not rebuild `web/bundle.js`. This ticket does not change `web/editor.js`.
- Do not start, stop, or restart the `:4599` server.
- Commits use Conventional Commits. Do not add a co-author trailer.
- Write comments and docs in short, active, present-tense sentences.

### Non-goals

- The manifest stays where it is. The `longform:` block in the root `.md` file does not move.
- No change to the snapshot file format or the `.md` extension.
- No UI for migration results. The server log is enough.
- No guard for a user folder that is already named `Studio`. See Notes.
- No change to the message texts that name Obsidian. That is `TICKET-obsidian-wording.md`.

## Part 2 — Product

### What to build

1. One constant for the folder name. Every studio data path derives from it.
2. A migration function that moves old-layout files to the new layout.
3. One call site that runs the migration once per project folder per server process.
4. An exclusion so that the project scans do not treat `Studio/` content as notes.

### Where it lives

- `server/vault.js`
  - Add `export const STUDIO_DIR = 'Studio';`
  - Add `export function migrateStudioData(dir)`. See Interfaces.
  - `buildLinkIndex` (near line 451): skip the directory `STUDIO_DIR` at the project root.
  - Update the timeline comment (near line 576). The file now lives in `Studio/`.
- `server/timeline.js`: `TIMELINE_DIR` takes its value from `STUDIO_DIR`.
- `server/project.js`
  - `DAILY_GOAL_FILE` (near line 382) becomes the path `Studio/daily-goal.json`, built from
    `STUDIO_DIR`. The write path must create `Studio/` when it is missing. `writeTextAtomic`
    does not create parent folders. Add a small `vault.js` export that does the `mkdirSync`
    and then calls `writeTextAtomic`, the same way `writeTimelineFile` does.
  - `markdownBasenames` (near line 513): skip the directory `STUDIO_DIR` at the project root.
- `server/snapshots.js`
  - `SNAPSHOTS_DIR` becomes `path.join(STUDIO_DIR, 'snapshots')`.
  - `resolveSnapshotRel` (near line 170): accept exactly `Studio/snapshots/<name>.md`
    (three path parts). Reject everything else. Update the error text to name the new folder.
  - Update the layout comment in the file header.
- `server/index.js`: in `projectDirFromRequest`, call `migrateStudioData(dir)` the first time
  the process sees each `dir`. Keep a module-level `Set` of seen folders.
- Tests: new `test/studio-folder.test.js`. Update the path literals in
  `test/snapshots.test.js`, `test/snapshots-diff.test.js`, `test/api-client.test.js`,
  `test/daily-goal.test.js`, and `test/timeline.test.js`.
- QA fixtures: run `grep -rn "\.snapshots\|\.story-studio\|\.daily-goal" scripts/` and update
  every match.

### Interfaces

```js
// server/vault.js
export const STUDIO_DIR = 'Studio';

/**
 * Move old-layout studio data into STUDIO_DIR. Safe to call many times.
 * Returns { moved: string[], conflicts: string[], errors: string[] }.
 * Each entry is a project-relative OLD path. Never throws.
 */
export function migrateStudioData(dir)
```

Rules for `migrateStudioData`, per item (the timeline file, the daily goal file, and each
`.md` file in `.snapshots/`):

- The old path is missing: do nothing.
- The new path exists: do not move. Add the old path to `conflicts`. Both files stay.
- Otherwise: create the parent folder, then `fs.renameSync(old, new)`. Add the old path to `moved`.
- A rename fails: add the old path to `errors`. Continue with the next item.

After the items, remove `.story-studio/` and `.snapshots/` with `fs.rmdirSync` only when
they are empty. A non-empty folder stays. The call site in `server/index.js` writes one
`console.warn` line when `conflicts` or `errors` is not empty, and one `console.log` line
when `moved` is not empty.

The API shape does not change. The snapshot `rel` values that the API returns and accepts
change from `.snapshots/<name>.md` to `Studio/snapshots/<name>.md`. The frontend passes
`rel` through unchanged, so `web/` needs no edit. Confirm this with
`grep -n "snapshots/" web/app.js web/api.js`.

### Patterns to follow

- Timeline file IO in `server/vault.js` (`statTimelineMtime`, `readTimelineRaw`,
  `writeTimelineFile`): small `fs` wrappers that treat a missing file as a normal case.
- The scans already skip a folder named `Snapshots` with `if (entry.name === 'Snapshots') continue;`.
  Add the `STUDIO_DIR` skip next to it. Apply the new skip only when `cur === dir`.

## Part 3 — Execution

### Build order

1. Add `STUDIO_DIR` and repoint the three paths. Update the path literals in the existing
   tests. Run `npm run check`. It must be green before step 2.
2. Add `migrateStudioData` and `test/studio-folder.test.js`.
3. Add the call site in `server/index.js` and the two scan exclusions.
4. Update the docs: `ARCHITECTURE.md`, `DISCOVERY_snapshots.md`, `DISCOVERY_timeline.md`,
   `DISCOVERY_vault.md`, `CLAUDE.md` (any old path), and `CHANGELOG.md` under `[Unreleased]`.

### Acceptance tests

Command: `npm run check`. All tests are in `test/studio-folder.test.js` unless stated.

- A-SF.1 A new timeline save writes `Studio/timeline.json`. No `.story-studio/` folder appears.
- A-SF.2 A daily goal record writes `Studio/daily-goal.json` in a project with no `Studio/` folder.
- A-SF.3 A new snapshot has a `rel` that matches `^Studio/snapshots/.+\.md$`.
- A-SF.4 `getSnapshot` rejects `.snapshots/x.md`, `Studio/x.md`, and `Studio/snapshots/../x.md`.
- A-SF.5 Migration moves all three kinds. The bytes of each moved file equal the old bytes.
- A-SF.6 Migration removes the empty old folders. A non-empty old folder stays.
- A-SF.7 Conflict: old and new timeline files both exist. Both keep their bytes. `conflicts` names the old path.
- A-SF.8 A second call returns empty `moved`, `conflicts`, and `errors`.
- A-SF.9 A project with no studio data: the call creates no `Studio/` folder.
- A-SF.10 `buildLinkIndex` does not index a `.md` file in `Studio/snapshots/`. It does index
  a `.md` file in a nested `Beats/Studio/` folder.
- A-SF.11 API: start the server on a temp project that has old-layout files. `GET /api/snapshots`
  and `GET /api/timeline` return the old data, and the files are at the new paths.

Rules for the tests:

- Assert the setup first. Before the action, assert that the old files exist and the new files
  do not. A failed setup assertion means the test setup is wrong, not the code.
- Change an existing expectation only when it is a path literal from the table in Scope.
  Change nothing else. If another test turns red, leave it red and report it.

### Gates

See `GATE_studio-folder.md`. The builder does not check the Review or Owner boxes.

### Consistency

- "Never delete a file" and "remove the old folders": `rmdirSync` removes only empty folders,
  so no file is deleted.
- "Surgical writes only" (project rule): the migration renames whole studio-owned files. It
  does not edit a note or the manifest.

## Notes

- The real project folder has all three old items today: `.daily-goal.json`, `.snapshots/`
  (1 file), and `.story-studio/timeline.json`.
- Obsidian now lists `Studio/` and indexes the snapshot `.md` files. The owner accepts this:
  the studio is the only editor.
- A project whose manifest uses `Studio` as the scene folder would collide. No known project
  does. The scaffold in `server/projects.js` creates only `Characters/` and `Beats/`.
