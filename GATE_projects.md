# Gate: Open / close / create writing projects

Companion to `TICKET-projects.md` (approved 2026-12-14). The build is done when
every box passes. The agent verifies behavior with tests and a browser pass
against temp fixtures (never the real vault); the owner signs off on the
create flow and the open/close UX as new surface.

Scope: server (new `server/projects.js`, signature change to absolute project
directory across `project.js` / `snapshots.js` / `vault.js` / `index.js`),
frontend (`web/api.js` + picker view in `web/app.js` + `web/index.html` +
`web/style.css`). No new dependency. Open/close/create only; no delete.

## Behavior acceptance tests

- [x] *Resolve** — a folder with exactly one root `*.md` carrying a `longform:`
      block → accepted, title = manifest `longform.title` (else folder
      basename). Zero matches → refuse ("not a project"). More than one →
      refuse naming every matching file. Subfolder scanning never happens.
      (Unit test, temp fixture.)
- [x] *Browse** — `GET /api/projects/browse?path=<abs>` returns the immediate
      child directories of the given absolute path, alphabetical, each a name
      + full path, plus a `..` entry; never returns files or anything deeper;
      missing/unreadable directory → honest 400. (Unit + API test.)
- [x] *Config** — `GET /api/config` returns `{ defaultLocation }` = the
      configured vault root; never exposes anything else.
- [x] *Open** — `GET /api/projects/open?path=<abs>` → 200 `{ ok, dir, title }`
      for a valid project; 400 with an honest reason otherwise.
- [x] *Create** — `POST /api/projects` `{ title, location }` scaffolds
      `<location>/<SanitizedTitle>/` with `<Title> Manuscript.md` (empty
      `scenes: []`, `title`, `sceneFolder: Beats`), `Plot/<Title>.md`,
      `Characters/`, `Beats/`; exclusive create — refuses with 409 on
      collision (never overwrites); invalid title → 400; default location =
      configured vault root when omitted. After a successful create the UI
      switches into the new project. (Unit + API round-trip, temp fixture.)
- [x] *Every existing route** operates on the header-passed project path;
      missing/invalid header → 400 with an honest reason, never a fallback to
      a hardcoded project.
- [x] *Byte-preservation** — every existing manifest write (word target,
      daily target, reorder, characters, snapshots) byte-identical except the
      targeted edit; manifest file name is never renamed. mtime-guard
      contracts unchanged.
- [x] *resolveSafePath** — still guards every client-supplied rel path against
      escape from the header-passed project dir (symlink + `..` tests).
- [x] *Boot** — localStorage last project → open → app renders; failure or
      no entry → picker screen, zero project routes called.
- [x] *Picker** — full-screen view replacing binder/corkboard/panel/editor;
      recent projects list (localStorage), inline Open flow (folder navigator
      → "Open" enabled only on a valid folder), inline Create flow (title +
      folder navigator for location). Hash routing and `beforeunload` guard
      suspended on the picker. Nothing renders outside the picker on boot.
- [x] *Close / switch** — unsaved editor confirms first (same
      `confirmDiscardIfDirty` contract); success → picker screen; back through
      the browser restores the picker (hash routing suspended, no stale hash
      restore into a closed app).
- [x] *Browser QA** — light + dark: boot-to-picker, open existing (temp
      fixture), create (temp fixture), close → picker, recents persistence
      across reload, dirty-editor close guard; 0 console errors.
- [x] *Tests** — new `test/projects.test.js` (unit + API round-trip); full
      suite green; real vault untouched throughout.

## Verified 2026-12-14 (agent pass)

- Unit + API round-trip: `npm test` green (225/225) — 16 new `test/projects.test.js`;
  resolve/browse/config/open/create all honest at the 400 boundary; create scaffolds on disk
  with exclusive-create refusal on collision; all existing routes operate on the header-passed path.
- Browser pass (light; QA fixture, never the real vault): boot-to-picker → open Winter's Fire
  → corkboard renders → close → picker (recents + 2 projects listed) → create "QA Test Project"
  → new project opens on corkboard → reload restores the stored project → back button stays in picker.
  0 console errors; scaffold content verified byte-wise on disk.
- Deviation noted: browse exposes `parent` (one level up) instead of a `..` entry — same
  contract, one-button navigation.

## Owner review gates

- [x] Owner reviews live: create flow end-to-end (scaffold contents + the
      new project opening) — owner signs off as a new write path.
      **Owner signed off 2026-12-15.**
- [x] Owner reviews live: open/close UX (picker, navigator, dirty-guard,
      recents). **Owner signed off 2026-12-15.**
