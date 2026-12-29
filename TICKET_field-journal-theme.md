# TICKET: Field Journal theme

Status: **APPROVED 2026-12-29** (owner request: add the Field Journal
mock-up look, but without the dotted center-panel background; a subtle
faint flowy texture is acceptable).

Scope: frontend only — `web/theme.js`, `web/index.html`, `web/style.css`,
`test/theme.test.js`, plus docs. No server, API, vault, manifest,
dependency, `web/editor.js`, or `web/bundle.js` change.

## Behavior

- New style id `journal`, display name **Field Journal**, appended to
  `THEME_STYLES` after `classic`. Selectable in the settings menu beside
  the existing four styles; persisted and resolved like the others.
- Light and dark token blocks from the approved Style 5 mock-up
  (`docs/mockups/corkboard/build.py`):
  - light: sage/moss on cream (`--bg #e9e8d8`, `--surface #fdfbf0`,
    `--accent #3f6b3a`, …);
  - dark: forest floor (`--bg #16201a`, `--surface #2b3b2f`,
    `--accent #a8c686`, …).
- Center panel (corkboard stage) has **no dot grid**. It carries a very
  faint flowing-line texture (seamless repeating SVG waves) plus a soft
  wash, in both modes. Cards have no dot grid either: clean paper with
  the 5px accent top rule, italic serif titles and synopses, accent serif
  scene numbers, dashed status outline, binder/panel headings in accent.
- Timeline canvas uses the same faint flowing texture (no dots), items
  get the accent top rule, italic serif title, accent number.
- Settings menu still fits five theme buttons: theme/mode groups become
  a 3-column grid of individual buttons (wraps cleanly on narrow widths).
- Scrollbars inherit the journal tokens through the existing scrollbar
  rules.

## Out of scope

- Changing the mock-up files, the existing four styles, default theme,
  or stored-theme migration. No data is written to the vault.
