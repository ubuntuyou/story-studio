# Gate: Studio folder — studio data in a visible `Studio/` folder

Companion to `TICKET-studio-folder.md`. Branch: `ticket/studio-folder`.
The build is done when every Behavior and Tests box is verified. The builder does not
check the Review or Owner boxes.

## Behavior acceptance tests

- [x] A-SF.1 Timeline saves write `Studio/timeline.json`; no `.story-studio/` appears.
- [x] A-SF.2 Daily goal writes `Studio/daily-goal.json`, and creates `Studio/` when missing.
- [x] A-SF.3 New snapshot `rel` matches `^Studio/snapshots/.+\.md$`.
- [x] A-SF.4 `getSnapshot` rejects `.snapshots/x.md`, `Studio/x.md`, `Studio/snapshots/../x.md`.
- [x] A-SF.5 Migration moves timeline, daily goal, and snapshots; bytes are equal.
- [x] A-SF.6 Empty old folders are removed; a non-empty old folder stays.
- [x] A-SF.7 Conflict keeps both files unchanged and reports the old path.
- [x] A-SF.8 A second migration call is a no-op.
- [x] A-SF.9 A project with no studio data gets no `Studio/` folder from the migration.
- [x] A-SF.10 `buildLinkIndex` and `markdownBasenames` skip root `Studio/` only.
- [x] A-SF.11 API on an old-layout temp project returns the old snapshots and timeline.

## Tests / structure

- [x] `npm run check` is green. No expectation changed except the path literals in the ticket's table.
- [x] `grep -rn "'\.snapshots'\|'\.story-studio'\|'\.daily-goal" server/` matches only inside `migrateStudioData`.
- [x] `grep -n "import fs\|from 'node:fs'" server/*.js` matches only `vault.js` and `projects.js`.
- [x] Docs updated: `ARCHITECTURE.md`, `DISCOVERY_snapshots.md`, `DISCOVERY_timeline.md`, `DISCOVERY_vault.md`, `CLAUDE.md`, `CHANGELOG.md`.

## Review (rsh, before merge)

- [x] `npm run check` re-run on the branch by the reviewer.
- [x] QA server pass (`node scripts/qa-server.js start`, a `/tmp` copy with the old layout):
      the timeline view, the snapshot list, a snapshot compare, a snapshot restore, and the
      daily goal all show the pre-migration data. The files are at the new paths.
      (Restore of the pre-migration “Baseline” snapshot is refused by the H8
      whole-payload manifest guard — it names “New Test Scene”, no longer a
      manifest scene. Pre-existing on `main`; accepted 2026-12-20. Restore
      through `Studio/snapshots/` verified with a fresh snapshot.)
- [x] The QA copy holds no file under `.snapshots/` or `.story-studio/` after the pass.

## Owner review

- [x] Owner: after merge and `node scripts/restart-server.js`, the real project shows its
      timeline, its snapshot, and its daily goal. (Confirmed by owner 2026-12-20.)
- [x] Owner: after a Remotely Save sync, `Winter's Fire/Studio/` exists on the remote. (Confirmed by owner 2026-12-20.)
