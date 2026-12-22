# TICKET: Character continuity index — global "where does this character appear"

Status: **done** — built, verified, and owner-signed off 2026-12-18 (`archive/gates/GATE_continuity-index.md` all boxes checked). Continuity index renders in its own **right-panel tab** (Q1 record). No vault writes.

Scope: server (project model or new module) and frontend (characters section, right panel
or left/binder — location TBD). No new dependency.

## Context

The right panel already shows characters for the open scene ("Characters in scene").
Nothing shows, globally, where a character lives in the book — which is exactly the
question aspiring novels fail: "does Ulf appear in Act 3?"

## Expected behavior

- A global "Characters" index (inside the Characters tab): one row per character note — title, number of scenes
  listing them (`4 / 7 scenes`), and a chip list of scene titles. Clicking a chip opens that scene.
- Honest zeros: a character listed in 0 scenes is shown with `0 / N scenes` and a
  "Not listed in any scene" note — never silently hidden.
- The index updates on every project refresh (no client cache).

## Server contract (recommended, build-time)

- No change to the manifest or files. The index derives from the existing project model
  (`scenes[].characters[]` already carries resolved scene-entry names, and the manifest's
  character list provides the character notes).
- Option A (default): client derives the view from the existing `GET /api/project` — zero server changes beyond a test.
- Option B: new `GET /api/characters` returning the same index with a dedicated join — only if client-side derivation proves awkward in build.

## Out of scope

- Character profiles, age/background, appearance across scenes (beyond scene membership).
- "Missing character in scene where mentioned" inference — no text scanning; only explicit `characters:` frontmatter.

## Acceptance criteria (for the future session)

- [x] Characters tab renders the global index — each character with scenes-used count + clickable scene chips; characters-in-scene stays above it.
- [x] Zero-scene characters shown honestly (never dropped).
- [x] Index refreshes on `refreshProject()`.
- [x] Tests: unit (derived index logic — counts, zero scenes, missing scenes), browser pass on temp fixture.
- [x] No dependency added; no vault writes.

## Decisions record (owner, at sign-off)

- Q1 — **Render location** (amended 2026-12-18, owner): the right panel gains **two tabs** — "Metrics" (book-level metrics — book total + daily goal today; exact assignment per build) and "Characters" (characters-in-scene + the global continuity index). Both tabs render live, no client cache; any right-panel section moves into the correct tab.
  Book total pill stays in the topbar (unchanged). Q1a: precise Metrics-tab content ("like word count") is a build-time confirm.
- Q2 — **Option A vs B above**: derive client-side from `GET /api/project` (default) vs a dedicated route.
- Q3 — **Scene chips click behavior**: open the scene (default) vs "reveal in corkboard".

## Constraints

- Zero text scanning; only frontmatter `characters:` lists. A character whose backer appears in prose but not the frontmatter must read as "0 scenes" — documented in DISCOVERY notes.

## Notes / gotchas

- `charactersBlock` mode (`multi-line`) means a character list the app refuses to edit but still reads — index should still count those (honest read, no editing).
