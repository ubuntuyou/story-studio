# Gate: Panel add/remove for characters in scene

Companion to `TICKET-panel-characters.md` (APPROVED 2026-12-13). The build is
done when every box below is checked. The agent verifies behavior with tests
and a browser pass against a temp fixture (never the real vault); the owner
marks the experience gates.

Scope: inline add/remove for the characters-in-scene section of the
right-hand panel — picker-based add of existing characters, per-row remove
(including missing rows), surgical `characters:` block write, mtime-guarded.
No character creation or deletion (the rail owns both); no reordering; no
name-scan hints; no editor/frontmatter changes.

## Behavior acceptance tests

Agent-verified 2026-12-13 (tests + browser pass on a temp fixture); owner review signed off 2026-12-13 (see the owner box below).

- [x] Affordance renders only when `activeScene()` is non-null: corkboard /
      editor / note views get the section; compile view and corkboard with
      no active scene keep the honest empty state, unchanged. A missing
      scene (`scene.missing`) shows the missing state with neither
      affordance.
- [x] Picker lists only existing character notes (`state.project.characters`)
      not already in the scene (case-insensitive match on raw entry text).
      No free-text add; no character creation.
- [x] Add: picking a name appends to the scene's `characters:` block; order
      of existing entries preserved; every other frontmatter byte and the
      body byte-identical (verified by fixture diff); section re-renders
      with the new row; status line confirms the add.
- [x] Add into a scene with **no** `characters:` block inserts a new block
      at the end of the frontmatter (before the body), preserving everything
      else byte-for-byte.
- [x] Remove: per-row ×; remaining entries byte-preserved (fixture diff);
      missing rows removable (the fix for a stale entry); the row click
      still opens the read-only note view; × stops propagation and is
      never a nav target; × is independently enabled on disabled (missing)
      rows.
- [x] Removing never deletes the character note.
- [x] Garbled block (scalar, inline list, odd nesting): honest refusal on
      both add and remove paths — no guessing, no writes, owner fixes the
      file in Obsidian. The write path does not trust the model's
      `characters: []` result; it re-examines the raw bytes.
- [x] Write contract: surgical region edits only; atomic temp+fsync+rename;
      exact-match mtime guard — stale write → 409 + UI notice + reload
      pattern, never a blind overwrite; no-op content → `changed: false`;
      line endings preserved; no scalar-parser round-trip of frontmatter;
      the body is never touched.
- [x] After a write, `refreshProject()` re-fetches the model — no server
      restart, no page reload.
- [x] Write path stays inside the scene file; nothing else in the vault
      changes (manifest, other notes, character notes).
- [x] Unit tests (add/remove/absent-block insert/no-op/refusal/untouched
      bytes) + integration test (200 changed:true, 409 stale-mtime, 400
      path-escape, fixture diff) + browser QA on a temp fixture (0 console
      errors; never the real vault). Fixture: extend
      `scripts/fixtures/panel.json` or add `panel-edit.json` — Portent
      already carries the missing `Nobody` entry for the remove path.

## Owner review gates

- [x] The owner reviews the add/remove flow live — add via picker, remove
      (including a missing row), absent-block insert, failure handling —
      against a temp fixture. **Owner sign-off required before the feature
      is declared done.** This feature is a new write path (same guarantee
      class as the A5–A7 write-proof items in `GATE_story-studio.md` — signed off the same
      day); the owner's v0.6 panel approval covered only the read-only build.
      *Owner sign-off received 2026-12-13 — owner reviewed the add/remove flow
      and was satisfied (owner's message of 2026-12-13). Checked as the
      owner's sign-off record.*

## Out of scope (verified NOT touched)

- Character creation/deletion (rail owns), reordering, free-text add,
  name-scan hints, editor-side characters editing, frontmatter editing in
  the panel.
- Tag index/collection (home is this panel; `TICKET-tag-interaction.md`).
- Markdown preview, vault sync behavior, real-vault edits by QA.
