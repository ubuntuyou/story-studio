# Gate: Picker as a proper file browser

Companion to `TICKET-picker-browser.md`. Branch: `ticket/picker-browser`.
Builder verifies with `npm run check` and browser QA on a QA fixture
(never the real vault). Owner signs off the Owner box.

## Behavior

- [x] A-B1 `body.picker-mode .layout` is a single column; `#view-projects`
      spans the full stage width (no empty side tracks).
- [x] A-B2 Toolbar is first: Up, breadcrumb, Jump-to-folder. Clicking a
      breadcrumb segment browses to that prefix; Up goes to the parent.
- [x] A-B3 Every folder row can be entered (name / Enter control), for
      projects and non-projects alike. Open appears only for projects.
- [x] A-B4 Projects sort before non-projects; within each group,
      alphabetical by name.
- [x] A-B5 Filter field filters rows by name, keeps focus, and shows a
      "no folders match" state when the filter matches nothing.
- [x] A-B6 Wide screens: listing + sidebar (Create, Recents) side by side.
      Narrow screens: listing first, sidebar below.
- [x] A-B7 Preserved: picker memory, jump validation, failed browse keeps
      the previous folder, create + presets + onboarding, recents, loading
      and empty states.

## Tests

- [x] A-T1 `pathSegments`: POSIX, root-only, trailing slash, Windows drive.
- [x] A-T2 `sortPickerEntries`: projects first, alphabetical, input not mutated.
- [x] A-T3 `filterPickerEntries`: case-insensitive substring; blank query
      returns all.
- [x] A-T4 `npm run check` green; no existing expectation changed
      (`git diff main -- test/` shows only additions to `test/picker.test.js`).
- [x] A-T5 Docs: `ARCHITECTURE.md` picker paragraph, `CHANGELOG.md`
      `[Unreleased]`.

## Browser QA (QA fixture)

- [x] Wide (1280px) screenshot: full-width browser, toolbar on top,
      sidebar at right.
- [x] Narrow (600px) screenshot: single column, listing first.
- [x] Enter a subfolder, breadcrumb back, Up; bad jump keeps the folder.
- [x] Filter narrows the listing; clearing restores it.
- [x] Open a project from the listing.

## Owner

- [x] **Owner** confirms the open/create screen reads as a file browser (2026-12-20).
