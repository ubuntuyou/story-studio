# Gate: Corkboard themes — Corkboard / Editorial / Ink & Ember / Classic + settings menu

Companion to `TICKET-corkboard-themes.md` (APPROVED 2026-12-19; decisions
O1–O5 resolved: default `nocturne` + `light`, topbar gear, whole-app
restyle, browser-wide localStorage, zero-padded scene numbers; current
look kept as 4th style `classic`). The build is done when every box is
checked. The agent verifies behavior with tests and a browser pass
against a temp fixture (never the real vault); the owner marks the
experience gates.

Scope: frontend only (`web/theme.js`, `web/app.js`, `web/index.html`,
`web/style.css`, `test/theme.test.js`). Close Project lives inside the
settings menu (owner decision, 2026-12-20). No server, API, vault,
manifest, dependency, `editor.js`, or `bundle.js` change.

## Behavior acceptance tests

- [x] Eight token blocks (4 styles × light/dark) in `web/style.css`,
      keyed on `html[data-theme-style][data-theme-mode]`; token values
      match the ticket Appendix (deviations noted here with the
      justifying screenshot).
- [x] `grep -n 'prefers-color-scheme' web/style.css` returns nothing;
      no hard-coded status-pill colours remain in `web/style.css`.
- [x] `test/theme.test.js` passes: resolver matrix (4 styles ×
      light/dark/system × systemDark true/false), `parseTheme`
      (null, bad JSON, wrong types, unknown style/mode, field-by-field
      fallback), `serializeTheme` round-trip + invalid input,
      `isValidTheme`. Full `npm test` green.
- [x] Browser, temp fixture: all eight style × mode combinations
      render correctly on the corkboard via the settings menu
      (including Classic light/dark); switching is instant and the
      persisted choice shows on reopen.
- [x] Persistence: theme survives a reload; corrupt/invalid stored
      value falls back to `nocturne` + `light`; no vault/manifest
      write occurs on a theme change.
- [x] System mode follows OS changes live (Playwright
      `emulate_media` dark → light) while explicit light/dark ignore
      OS changes; reload with a stored dark theme paints dark
      (no light flash).
- [x] Settings menu: gear toggles; outside click and `Escape` close
      (focus returns to the gear); arrow keys move within a group;
      opening it closes the growth popover and vice versa; it works
      on the project-picker view (no project open).
- [x] Corkboard behaviour unchanged except the owner-requested
      two-column grid (2026-12-20; supersedes the single-column
      decision in `archive/gates/GATE_corkboard-reorder.md`, single column below
      1100px viewport): 190px cards, drag-to-reorder in both
      pointer halves, stale-mtime notice, missing-scene
      draggability — verified in Corkboard (tilted) and Editorial
      (shadowless).
- [x] Cards show `.card-num` (zero-padded) and status glyphs
      (✓ / ◐ / ○) in all four styles; missing scenes carry
      `.is-missing` and the style's danger treatment. Editor view
      screenshot in one light and one dark theme shows a legible,
      on-theme canvas.
- [x] `git diff --stat` shows only `web/theme.js`, `web/app.js`,
      `web/index.html`, `web/style.css`, `test/theme.test.js`, and
      docs (ticket/gate/evidence).

## Owner review gates

- [ ] The owner reviews the four themes in both modes live, the
      settings menu, and the default (Ink & Ember, light) on first
      run. **Owner sign-off required before the feature is declared
      done.**

## Out of scope (verified NOT touched)

- Bauhaus and Field Journal mock-ups (dropped; Classic is the 4th
  build style, not Bauhaus).
- Custom-colour picker, per-project themes, theme sync, server-side
  preference storage.
- Corkboard layout, card data, status vocabulary, CodeMirror
  syntax theming beyond the canvas-background audit.

## Build notes (agent, 2026-12-20)

- `--code-bg` for styles 1–3 is derived from `--surface-2` in each block
  (ticket Appendix build-time call; mock-ups had no code surfaces).
- The one remaining `prefers-color-scheme` string in `web/style.css` is
  the comment above the token blocks stating that no rule keys off it.
- QA was on a throwaway `scripts/qa-server.js` fixture (word-growth,
  --rm), with status frontmatter added and one file deleted in /tmp
  only, to exercise done/wip/missing. Evidence:
  `docs/evidence/themes-{nocturne,corkboard,editorial,classic}-{light,dark}.png`,
  `themes-editor-{light,dark}.png`, `themes-settings-menu.png`.

## Post-review fix (owner, 2026-12-20)

- Corkboard dark contrast: `--surface`/`--surface-2` were paper in dark
  mode (the mock-up's card colour), but chrome controls (view tabs,
  growth pill, add buttons, popovers) use them — light text on paper.
  Darkened to `#3a2c1f` / `#543f2c`; cards keep explicit pastel
  `nth-child` backgrounds, so only chrome changed. Grip colour set to
  paper-dark `#8a6a45` in both modes. Deviation from the Appendix,
  justified by `docs/evidence/themes-corkboard-dark.png` (re-shot).
- Two-column `.corkboard-grid` (`repeat(2, minmax(0, 1fr))`, single
  column below 1100px viewport), owner-requested.
