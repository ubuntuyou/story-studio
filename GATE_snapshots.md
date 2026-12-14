# Gate: Snapshots (create, list, browse, restore)

Companion to `TICKET-snapshots.md` (APPROVED 2026-12-13). The build is done
when every box is checked. The agent verifies behavior
with tests and a browser pass against a temp fixture (never the real vault);
the owner marks the experience gates and **signs off on restore** as a new
write path.

Scope: server (`server/snapshots.js` + `server/index.js` routes), frontend
(`web/api.js` + `web/app.js` + `web/index.html` + `web/style.css`), vault
storage inside the project dir. No new dependency.

## Behavior acceptance tests

- [ ] Create: one snapshot file per action; exclusive creation (never an
      overwrite); honest failure on collision or write failure; header is
      human-readable and the payload decodes byte-exactly. (Unit + API
      round-trip against a temp fixture.)
- [ ] List: returns metadata only (timestamp, words, scenes, optional note),
      sorted by creation time; no payload bytes cross the list route.
- [ ] Browse: the selected snapshot renders the manuscript read-only using the
      same renderer as the compile view; no editor or buttons.
- [ ] Restore — per-scene: confirmed flow; that scene's mtime preflight against
      the client-sent mtime; 409 with zero writes when stale; restored body
      byte-identical to the payload (verified by diff); reload after restore
      shows the restored scene.
- [ ] Restore — whole-book: same guarantees across every scene in the snapshot.
- [ ] Every route guarded by the existing resolveSafePath boundary; restore
      and browse never touch a path outside `.snapshots/` (unit test + browser
      pass).
- [ ] Snapshots never appear in binder, corkboard, panel, link index, or
      markdown Basenames resolution (they are read inside the project dir only
      via the snapshot routes).
- [ ] Tests: create/list/browse/restore unit tests + API round-trip; full
      suite green; browser pass (light + dark) of the Snapshots section
      (create, list, browse, restore happy path, stale-mtime path).
- [ ] No dependency added; editor/binder/corkboard/panel geometry unchanged;
      the right panel gets one new section.

## Owner review gates

- [ ] The owner reviews the snapshot flow live — create, list, browse, and
      restore against a temp fixture, including the stale-mtime refusal —
      **and explicitly approves the restore write path** (atomic per-file
      writes, mtime preflight before any write, all-or-nothing). Anything
      short of that approval leaves restore out of scope for this gate.
- [x] Q1 — restore scope: **per-scene restore** (owner 2026-12-13); whole-book
      restore also supported.
- [x] Q2 — storage location: **in-vault `.snapshots/` dotfolder** (owner
      2026-12-13).
- [ ] Q3 — restore UX shape — owner unresolved 2026-12-13; default recorded
      (confirm dialog + scene list); owner will tweak after the build. Gate
      records the tweak.
- [x] Q4 — snapshots capture the last saved manuscript (not in-flight editor
      buffer edits) — **yes** (owner 2026-12-13). **Auto-save deferred by the
      owner 2026-12-13** — explicit save stands; documents are not auto-saved
      in this gate. If it is ever revisited, it needs its own TICKET/GATE.

## Out of scope (verified NOT touched)

- Delete / rename / edit / duplicate snapshots.
- Auto-snapshot on writes, schedule, or editor close — never from renders,
  auto-saves, or timers.
- Snapshots of auxiliary notes (characters, plot, dictionary) — manuscript
  scenes only.
- Changes to the unsaved-changes guard, editor, compile, or note views.
