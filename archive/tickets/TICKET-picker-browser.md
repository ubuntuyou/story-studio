# TICKET: Picker as a proper file browser

Status: **done** — built and owner-signed off (`GATE_picker-browser.md` all boxes checked). **Approved by owner 2026-12-20** (owner request: the open/create
project screen looks like a thin strip on the left of a blank page; make it
look like a proper file browser). Companion gate: `GATE_picker-browser.md`.

## Scope

Only the open/create project screen (`#view-projects`, `renderProjectsView`
in `web/app.js`). No other screen changes. No server or API change: the
existing `GET /api/projects/browse` already returns immediate child
directories with `current` and `parent`.

## What is wrong

- `body.picker-mode` hides `.binder` and `.panel` with `display: none`, but
  `.layout` keeps its explicit `280px 1fr 300px` tracks, so the picker sits
  in the middle track with empty space on both sides.
- `.projects-view` caps at `max-width: 720px`.
- Order is create → recents → navigation → listing, so the browser itself
  is at the bottom.
- Non-project folders have a disabled Open button and no way to descend
  into them; the only navigation is Up and the typed-path jump field.
- The current directory is a plain text line; there is no breadcrumb.

## What to build

1. Collapse `.layout` to a single column in picker mode and let
   `.projects-view` fill the width.
2. Toolbar first: Up button, clickable breadcrumb of the current path,
   Jump-to-folder form.
3. Two-column body on wide screens: folder listing (main) + sidebar
   (Create a new project here, Recent projects). Stacked, listing first,
   under 1000px.
4. Listing rows are folders: a folder icon, the name as an Enter control,
   the full path, a Project / Not a project badge, and an Open button only
   for projects. Every row can be entered. Projects sort first, then
   alphabetical. A filter field filters the listing by name without
   re-rendering (focus stays in the field).
5. Pure helpers in `web/picker.js`: `pathSegments(dir)` (POSIX and
   Windows drive paths), `sortPickerEntries(entries)`,
   `filterPickerEntries(entries, query)`. Unit-tested in
   `test/picker.test.js`.

## Preserved behavior

Picker memory (`story-studio.picker-dir`), start-directory fallback,
jump validation, failed-browse-keeps-previous-folder, open, create
(including presets and the onboarding note), recents, loading and empty
states, and all existing error text. No existing test expectation changes.

## Verification

`npm run check` plus browser QA on a `node scripts/qa-server.js` fixture:
wide and narrow screenshots, Enter into a subfolder, breadcrumb back, Up,
filter, bad jump keeps the folder, Open a project.
