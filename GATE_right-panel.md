# Gate: Right-hand panel + characters-in-scene

Companion to `archive/specs/SPEC_right-panel.md` (APPROVED 2026-12-13). The build is done
when every box is checked. The owner marks the experience gates; the agent
verifies behavior with tests and a browser pass against a temp fixture
(never the real vault).

Scope: panel shell (all four views) + characters-in-scene section (D1–D7,
O1a frontmatter `characters:` block list, read-only). D8 confirmed — no
studio edit affordance in v1; inline add/remove
is `TICKET-panel-characters.md` (later ticket).

## Behavior acceptance tests

Checked 2026-12-13 (agent); owner review signed off 2026-12-12 — see below.

- [x] The panel renders in all four views (corkboard, editor, note,
      compile) with an honest empty state when no scene is active.
      Verified: desktop screenshots (corkboard/editor/compile + editor
      with Portent active) and 700px mobile stack; compile view shows the
      empty state; corkboard with no active scene shows the empty state.
- [x] The active scene's `characters:` list renders as rows; click opens
      the read-only note view for that character (never the editor).
      Verified: clicked Áine and Ulf rows → read-only note views; editor
      never opened from a panel row.
- [x] A scene with no `characters:` (or an unreadable/missing list) shows
      "No characters recorded for this scene yet." — no invented list.
      Verified: Imbolc (no `characters:`) → honest empty state in editor
      and note views; Imbolc note view via wikilink shows the same.
- [x] Unresolvable names render with a "missing" marker; no silent drops.
      Verified: Portent lists Nobody → disabled row + red "missing" tag;
      nothing dropped from the panel.
- [x] Server scene model gains `characters: [{ path, title, missing? }]`,
      resolved by basename (case-insensitive, first match, Snapshots/ and
      hidden files skipped); absent/unknown field → `[]`.
      Verified: `parseCharactersList`/`resolveCharacterEntry` unit tests +
      buildProject integration test; Snapshots/ and hidden files excluded
      (buildProject's character walk — existing behavior).
- [x] Panel re-renders on `refreshProject`, view switch, and item open —
      never stale past the next render.
      Verified: transitions binder→editor→corkboard→note→compile all re-render
      the panel correctly (notePath gone stale by view-driven activeScene).
- [x] No vault writes; no editor changes; no new endpoints;
      `web/bundle.js` untouched (editor.js unchanged).
      Verified: diff shows no changes to web/editor.js, no new API routes,
      no writes in the build path; bundle.js gitignored and not rebuilt.
- [x] Unit tests (title parse, resolution, missing markers) + browser QA on
      a temp fixture (never the real vault).
      Verified: 116/116 tests pass (12 new right-panel tests); browser QA on
      /tmp fixture (port 50145) with 0 console errors; real vault untouched.

## Owner review gates

- [x] The owner reviews the panel shell and the characters-in-scene
      section. **Owner review — signed off 2026-12-12** (owner saw the
      characters in the panel and confirmed they know how to add them,
      via the frontmatter `characters:` block list + server restart).

## Out of scope (verified NOT touched)

- No studio edit affordance for `characters:` (inline add/remove is
  `TICKET-panel-characters.md`). No name-scan heuristic. No tag index/collection (its future
  home is this panel — `TICKET-tag-interaction.md`). No panel reordering.
