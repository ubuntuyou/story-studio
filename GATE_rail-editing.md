# Gate: Rail editing and item management (v0.2)

Companion to `archive/specs/SPEC_rail-editing.md`. The build is done when every box is
checked. The owner marks the experience gates; the agent verifies behavior
with tests and a browser pass against a temp fixture (never the real vault).

## Behavior acceptance tests

- [x] Rail click opens **edit mode** (not the note view) for a scene, a plot
      note, and a character. The editor shows the body, live word count, and a
      Save button for all three. *Verified in the browser, 2026-12-10
      (Birth of a Flame scene, plot note, character — rail → editor).*
- [x] A **scene** opened from the rail shows Synopsis and Status fields
      (existing behavior). A **plot** or **character** opened from the rail
      shows no such fields. *Verified in the browser, 2026-12-10.*
- [x] **Adding a scene** creates `Beats/<Title>.md` (seed template), appends
      `- <Title>` at the end of `longform.scenes` (every other byte unchanged),
      and opens the new scene in the editor. *Verified in the browser,
      2026-12-10 (Enter → editor opens; file + manifest entry present).*
- [x] **Removing a scene** removes its file (if present) and its manifest
      entry. The binder no longer lists it; a missing-file state is honest
      when the file is absent. *Verified in the browser, 2026-12-10 (file
      gone, entry gone, corkboard re-rendered; `.is-missing` state shown for
      a manifest entry with no file).*
- [x] **Adding the plot note** recreates `Plot/Winter's Fire.md` (fixed name);
      the rail lists it. The Plot section is a single note. *Verified in the
      browser, 2026-12-10 (remove → empty state → add → listed again).*
- [x] **Removing the plot note** deletes the file; the rail shows a muted
      empty state with a **+ Add** affordance; the section can be recreated.
      *Verified in the browser, 2026-12-10 (empty state + `+ Add plot note`
      button + status bar).*
- [x] **Adding a character** creates `Characters/<Title>.md` (root); the rail
      lists it. *Verified in the browser, 2026-12-10.*
- [x] **Removing a character** deletes the file; the rail no longer lists it.
      *Verified in the browser, 2026-12-10.*
- [x] Every remove requires a confirmation showing the exact consequence.
      Adds create a file (no confirmation needed). *Verified in the browser,
      2026-12-10 (confirm dialog per remove, accept path exercised).*
- [x] Duplicate titles (within a section) are rejected with a visible error;
      no file is created. *Verified in the browser, 2026-12-10
      ("Ulf" → inline error, prompt stays open, 409).*
- [x] Invalid titles (empty, >80 chars, illegal chars) are rejected.
      *Verified via `sanitizeTitle` unit tests (80/81 chars, `/`, `:`, etc.),
      2026-12-10.*
- [x] After add/remove, the rail, corkboard, and status bar reflect the new
      state; the compile view re-renders. *Verified in the browser,
      2026-12-10 (rail/corkboard/status after add and remove); compile
      view re-renders on every view switch (code path, renderCompile).*
- [x] If the removed item was open (editor or note view), it is closed and
      the corkboard is shown. *Verified in the browser, 2026-12-10
      (open scene → remove → editor closed, corkboard shown).*
- [x] Wikilink clicks still open the read-only note view (unchanged).
      *Verified in the earlier full QA pass; the code path is unchanged.*
- [x] Existing v0.1 behaviors are unchanged: scenes open from the corkboard;
      save is non-destructive; stale-mtime save → 409 + notice + Reload.
      *18/18 v0.1 tests pass; verified in the earlier full QA pass.*
- [x] Tests pass (unit + API) against a temp fixture copy. *33/33,
      2026-12-10 (18 v0.1 + 15 v0.2: `test/items.test.js`).*

## Owner review gates

- [x] The owner reviews the edit-mode rail and the add/remove flow.
      **Owner review — APPROVED 2026-12-10.** (The full experience gate still
      closes after the build, before the studio is declared done.)
- [x] Deletion order for scenes (file first, then the manifest entry) — owner
      confirmed 2026-12-10.

## Out of scope (verified NOT touched)

- No reordering of scenes. No undo/snapshots. No plot/character
  frontmatter editing. No character subfolder picker. No projection of
  longform beyond the scenes list. No manifest format change.
