# TICKET: Corkboard themes — Corkboard / Editorial / Ink & Ember + settings menu

Status: **APPROVED 2026-12-19** (owner ruled on all open decisions; see
"Decisions" below). `GATE_corkboard-themes.md` created with the approval.
Owner selected styles 1–3 from `docs/mockups/corkboard/`, plus the current
look as a 4th style (Classic).

Scope: frontend only — `web/theme.js` (new, pure), `web/app.js`,
`web/index.html`, `web/style.css`, `test/theme.test.js` (new). No server,
API, vault, manifest, dependency, or `web/editor.js` change (hence no
`npm run build` / `bundle.js` rebuild). No data is written to the vault;
the theme is a browser preference.

## Context

The app has exactly one look, driven by `:root` tokens in `web/style.css`
plus one `@media (prefers-color-scheme: dark)` override block at the top,
and seven more scattered dark media queries for individual components
(`.notice.error`, timeline canvas, shortcuts overlay, snapshots, …). There
is no way to choose a theme, a light/dark mode, or to follow the OS
explicitly.

Three mock-ups were built and approved (owner, 2026-12-19):

- **Style 1 — Corkboard, Literally**: textured board, pastel paper tints,
  push-pins, washi tape, slight alternating tilt.
- **Style 2 — Editorial / Manuscript**: cream paper, hairline rules, ruled
  card lines, small-caps, red margin rule, no tints or shadows.
- **Style 3 — Nocturne / Ink & Ember**: plum-charcoal, ember-orange
  accents, gold hairlines, gradient cards with a soft ember glow.

The mock-ups used a two-column gallery grid. The owner liked it and
asked for two columns in the real app (2026-12-20), superseding the
single-column decision in `archive/gates/GATE_corkboard-reorder.md`. The real app
therefore uses `repeat(2, minmax(0, 1fr))` with 24px stage padding,
`min-height: 190px`, and 62px card left padding for the grip, falling
back to one column below a 1100px viewport.

## Problem

- One flat, all-one-colour look (owner, 2026-12-19): cards are
  indistinguishable except by title/status.
- Status is signalled by colour alone; scene order is visible only in
  the binder; a missing file looks like any other card.
- Light/dark is implicit OS behaviour — no explicit choice, no way to
  lock a mode, and the scattered media queries make a second theme
  impossible without touching every component.

## Expected behavior

### 1. Theme model

- Four styles, ids used everywhere (attribute values, storage, tests):
  `corkboard`, `editorial`, `nocturne`, `classic`. Display names:
  “Corkboard”, “Editorial”, “Ink & Ember”, “Classic”. Classic is the
  pre-theme current look (owner decision, 2026-12-19) — not the dropped
  Bauhaus mock-up, which was also numbered 4 in the mock-up gallery.
- Three modes: `light`, `dark`, `system`. `system` resolves through
  `matchMedia('(prefers-color-scheme: dark)')` at apply time and on OS
  changes while the app is open. Explicit `light`/`dark` ignore OS
  changes.
- Resolved state is written as two attributes on `<html>`:
  `data-theme-style` (`corkboard|editorial|nocturne`) and
  `data-theme-mode` (`light|dark` — always resolved, never `system`).
  All theme CSS keys off these attributes. After the build, **no rule
  in `web/style.css` keys a theme off `@media (prefers-color-scheme)`**
  (grep gate; the one legitimate media query is the JS `matchMedia`
  call, not CSS).
- Defaults (O1, owner-ruled 2026-12-19): style `nocturne`, mode `light` —
  first run is Ink & Ember in light mode, regardless of the OS. (Not
  `system`: the owner chose an explicit light default.)
- Persistence: `localStorage` key `story-studio.theme`, JSON
  `{ "style": "corkboard", "mode": "system" }`. Session-level, like
  `state.panelTab` — **not** per-project and not reset by
  `resetProjectState()`. Read/write wrapped in `try/catch` (the
  onboarding-key precedent); storage unavailable → fall back to the
  defaults in memory without throwing. A missing, unparseable, or
  invalid stored value (unknown style/mode, wrong types, extra keys
  ignored) falls back to the defaults field-by-field.
- **No flash of the wrong theme:** a tiny inline bootstrap script in
  `web/index.html` `<head>`, *before* the stylesheet link, reads the
  stored value and the OS preference and sets both attributes. It is
  deliberately self-contained (no module import — modules are deferred
  and would paint first); `web/theme.js` remains the single source of
  truth for the app logic, and `app.js` re-applies the same resolution
  on boot (idempotent, same result). The bootstrap script must never
  write to storage. Its resolution must match `theme.js` for every
  (stored, OS) combination — covered by the unit-test matrix for
  `theme.js` plus a browser check that a reload with a stored dark
  theme renders dark with no light paint (verified by screenshot, not
  by timing).

### 2. Token architecture

`web/style.css` is restructured so each (style × resolved mode) pair
defines the full token set under
`html[data-theme-style="…"][data-theme-mode="…"]`. The eight blocks are
the source of truth; the Appendix below transcribes the approved
mock-up values for styles 1–3 and the current `:root` values for Classic. Tokens:

- Existing, retained: `--bg`, `--surface`, `--surface-2`, `--text`,
  `--muted`, `--line`, `--accent`, `--accent-text`, `--danger`,
  `--code-bg`, `--radius`, `--shadow`.
- New: `--chrome` (topbar, binder, right panel — in the current CSS
  these use `--surface`; in Style 1 dark the mock-up chrome is dark
  while the cards stay paper, so the two must be separate),
  `--card-bg`, `--card-border`, `--card-shadow`, `--card-text`,
  `--done-bg`, `--done-text`, `--wip-bg`, `--wip-text`,
  `--unmarked-bg`, `--unmarked-text`, `--serif` (Georgia stack for
  all three styles), `--btn-radius`, `--tab-radius`.
- Style-specific structural rules live in one block per style
  (`.s1` equivalents become `html[data-theme-style="corkboard"] .card`
  etc.), keyed off the style attribute only — not the mode. Mode
  differences are token-only except where a mock-up explicitly
  required one (Style 1 dark chrome-button fixes are token-only once
  `--chrome` exists; Style 3's ember radial glow is stronger in dark
  via a `--glow` token, not a media query).
- Hard-coded colours are tokenized as part of this ticket: the
  `.card-status.is-done` / `.in-progress` hexes, `.notice.error`,
  and any other light/dark hex pair found in the audit. The build
  must grep `web/style.css` and show no remaining
  `prefers-color-scheme` and no remaining hard-coded status colours.

### 3. The three styles (corkboard)

All styles keep: two-column grid (owner decision, 2026-12-20 —
supersedes the single-column decision in `archive/gates/GATE_corkboard-reorder.md`;
single column only below a 1100px viewport), 190px min-height, grip on the
leading edge (34×44, `draggable` only on the grip), drop indicator,
`--shadow`/hover ring, title, status pill, clamped body, meta, and
“Open in editor”. `renderCorkboard()` gains two things only:

- A `.card-num` (zero-padded, O5) — `01`, `02`, … in manifest order.
- Status glyphs in the pill text: `✓ Done`, `◐ In progress`,
  `○ Unmarked` (existing class mapping `is-done` / `in-progress`
  retained; an `unmarked` class is added for the default branch).
  Status is therefore never colour-only.

Missing scenes keep exactly the data they have today: synopsis/excerpt
fallback in the body, `missing` in the meta in `--danger`. The card
gains an `.is-missing` class; per style the border treatment marks it
(Style 1: dashed `--danger` inset border; Style 2: `--danger` margin
rule instead of `--accent`; Style 3: `--danger` border). No invented
explanatory text — the mock-up's “File missing on disk” line is not
ported, because the app has no such copy and the meta already says it.

- **Corkboard (Style 1).** `--bg` is the board (light tan / dark
  walnut) with a dot texture on `.stage`; cards are paper:
  `--card-bg` cycles four tints by `:nth-child(4n+1…4n)`
  (`#fff7d6`, `#ffe9e3`, `#e6f0dd`, `#e3ecf7`), `--card-text`
  `#33241a` in both modes, push-pin + washi-tape pseudo-elements,
  alternating `--tilt` (`-1.2deg` / `1.1deg` / `-0.5deg` by
  `nth-child`), reset to `0deg` on `:hover` / `:focus-within` so a
  card being read or dragged is level. `transform` on the card must
  not break the drop indicator or the grip.
- **Editorial (Style 2).** `--shadow: none`; cards are ruled paper
  (`background-image: linear-gradient` with `--line` every 32px),
  4px `--accent` margin rule on the left, serif titles, small-caps
  uppercase status and “Open in editor”, italic body, large serif
  scene numbers in `--accent`. No tints, no shadows, no tilt.
- **Ink & Ember (Style 3).** Cards are a `--surface` → `--surface-2`
  diagonal gradient with an inset gold hairline and `--glow`; italic
  serif titles, ember scene numbers, ember-glow hover on
  `.view-tab.is-active` / `.card-open`. Light keeps ember + ink on
  parchment; dark is plum-charcoal. Both modes read as one story.
- **Classic (the current look).** Today's `:root` tokens and card
  treatment, tokenized: flat `--surface` cards, `1px solid
  var(--line)` border, `--shadow`, `--radius: 10px`, done
  `#2f6d3c` / wip `#8a6a1d` status pills. No tints, no tilt, no
  rules, no gradient. `--chrome` equals `--surface`. It is a
  first-class style, selectable like any other — not a fallback
  look for “no theme chosen”. Its dark block is today's
  `@media (prefers-color-scheme: dark)` `:root` values.

### 4. The rest of the app

Themes restyle the whole app through the tokens (O3) — the mock-ups
showed full chrome, and a corkboard-only theme would look broken
beside a flat binder. Binder, panel, topbar, status bar, manuscript,
compile, timeline, editor chrome, menus, and popovers inherit the
tokens; no per-view bespoke styling beyond the token audit and the
`.cm-editor` background (CodeMirror's default canvas is not
`--surface`; set `.cm-editor { background: var(--surface);
color: var(--text) }` if the audit shows the canvas ignoring the
token — CSS only, no `editor.js` / bundle change). Print output
inherits whatever theme is active; no print-specific theme work.

### 5. Settings menu

- A gear button in the topbar's right cell (`.topbar-right`, beside
  the growth pill), 44×44, `aria-haspopup="menu"`,
  `aria-expanded`, `aria-label="Settings"`, with the same SVG-icon
  treatment as the `.view-tab` buttons.
- Opens a popover panel (`#settings-menu`, `role="dialog"`,
  `aria-label="Settings"`) anchored to the button, mirroring the
  growth-popover pattern (`hidden` toggling, `state.settingsOpen`).
  Contents, in order: “Theme” — a three-option segmented control
  (Corkboard / Editorial / Ink & Ember / Classic); “Mode” — a three-option
  segmented control (Light / Dark / System). A full-width **Close Project** button sits at the bottom of the menu
  (owner decision, 2026-12-20: moved out of the topbar into the gear
  menu). It keeps the existing `#close-project` id and visibility rule
  (hidden when no project is open), closes the menu, and then calls
  the existing `closeProject()`.

The existing `.segmented`
  / `.segmented-btn` classes are generalized from two-off to N-off
  (the CSS is already generic; the reading-mode toggle is the
  two-off precedent). Each group is a `radiogroup` with
  `aria-checked`; arrow keys move within a group (the panel-tab
  arrow-key precedent); `Tab` moves between groups.
- Selecting an option applies **immediately** (attributes + tokens
  repaint, no reload, no server call, no vault write), persists to
  `localStorage`, and updates `aria-checked` / `.is-active`. The
  menu stays open after a change so both axes can be set in one
  visit; closing is by the gear button, an outside click (the
  document-click guard pattern used by the growth popover, scoped to
  a `.settings-zone` wrapper), or `Escape` (which returns focus to
  the gear button). Opening the settings menu closes the growth
  popover and vice versa — never two popovers at once.
- The menu works with no project open (picker view included); theme
  is a browser preference, not a project property.

### 6. Pure module

`web/theme.js` — no DOM, no `localStorage`, no `fetch` (the
`continuity.js` / `growth.js` precedent):

- `THEME_STYLES`, `THEME_MODES`, `DEFAULT_THEME` (`{ style:
  'nocturne', mode: 'light' }`).
- `parseTheme(raw)` — `string|null|undefined` → a valid theme,
  falling back field-by-field to the defaults.
- `serializeTheme(theme)` — theme → JSON string (invalid input →
  serialized defaults).
- `resolveTheme(theme, systemDark)` — → `{ style, mode, resolved }`
  where `resolved` is `light` | `dark`.
- `isValidTheme(theme)` — boolean guard for the storage path.

`web/app.js` owns the DOM/storage wiring: `applyTheme(theme)`,
`loadTheme()` / `saveTheme()`, the `matchMedia` listener (registered
once; re-resolves only when mode is `system`), the settings-menu
wiring, and the boot call. `state.theme` is session-level.

## Acceptance criteria (for the future session)

- [ ] Eight token blocks (4 styles × light/dark) in `web/style.css`;
      `grep -n 'prefers-color-scheme' web/style.css` returns nothing;
      no hard-coded status-pill colours remain. Tokens match the
      Appendix (or any deviation is noted in the gate with the
      screenshot that justifies it).
- [ ] `test/theme.test.js`: resolver matrix (3 styles ×
      light/dark/system × systemDark true/false), `parseTheme`
      (null, bad JSON, wrong types, unknown style/mode, field-by-field
      fallback), `serializeTheme` round-trip + invalid input, and
      `isValidTheme`. Full suite green.
- [ ] Browser, temp fixture (never the real vault): all eight
      style × mode combinations render correctly on the corkboard
      (light + dark via the menu, not just OS emulation, including
      Classic in both modes); switching is instant, persists across
      reload, and the settings menu shows the persisted choice on reopen.
- [ ] System mode follows OS changes live (Playwright
      `emulate_media` dark → light) while explicit light/dark do not;
      reload with a stored dark theme paints dark (no light flash).
- [ ] Settings menu: gear toggles, outside click and `Escape` close
      (focus returns to the gear), arrow keys move within a group,
      opening it closes the growth popover and vice versa, and it
      works on the project-picker view.
- [ ] Corkboard behaviour unchanged except the owner-requested
  two-column grid: 190px
      cards, drag-to-reorder (both pointer halves), stale-mtime
      notice, missing-scene draggability — verified in at least one
      tilted theme (Corkboard) and one shadowless theme (Editorial).
- [ ] Cards show `.card-num` and status glyphs (✓ / ◐ / ○) in all
      four styles; missing scenes carry `.is-missing` and the
      style's danger treatment. Editor view screenshot in one light
      and one dark theme shows a legible, on-theme canvas.
- [ ] No server, API, vault, manifest, dependency, `editor.js`, or
      `bundle.js` change; `git diff --stat` shows only
      `web/theme.js`, `web/app.js`, `web/index.html`,
      `web/style.css`, `test/theme.test.js`, docs.

## Out of scope

- Bauhaus and Field Journal mock-ups — dropped by the owner on
  2026-12-19 (the 4th build style is Classic, the current look,
  not Bauhaus). Their mock-ups stay in `docs/mockups/corkboard/`
  as reference only.
- A custom-colour picker, per-project themes, theme sync, or
  server-side preference storage.
- Changing corkboard layout (grid, card height, grip, drop
  semantics), card data, or status vocabulary.
- Editor (CodeMirror) syntax-theme work beyond the canvas
  background audit in §4.
- Keyboard shortcut for opening Settings.

## Decisions (owner, 2026-12-19 — all resolved; build may proceed)

- **O1 — Default. RESOLVED: `nocturne` + `light`** (explicit light,
  not `system`). Owner confirmed the question was which default to
  use; Ink & Ember in light mode on first run and on corrupt-storage
  fallback.
- **O2 — Settings location. RESOLVED: gear button in the topbar
  right cell.**
- **O3 — Scope of restyling. RESOLVED: whole app via tokens (§4).**
  Additionally: **keep the current look as a 4th style, `classic`**
  (current `:root` tokens and card treatment, tokenized; see
  Appendix).
- **O4 — Persistence. RESOLVED: `localStorage`, browser-wide.**
- **O5 — Scene numbers. RESOLVED: zero-padded (`01`, `02`, …).**

## Constraints / design notes

- One token source. If a style needs a colour that is not a token,
  add the token — do not inline a hex in a component rule. The
  Appendix is the contract for the eight blocks.
- The bootstrap script in `<head>` and `theme.js` will inevitably
  contain the same three style ids and three mode ids. That
  duplication is the price of no-flash; keep it to the id lists and
  the resolution rule, and never let the bootstrap write storage.
- The `matchMedia` listener must be registered once at boot, not
  per menu open, and must not re-apply (and re-save) when the mode
  is explicit.
- Follow the existing popover discipline: `hidden` + `aria-expanded`
  + outside-click + `Escape`-with-focus-return, exactly as the
  growth popover does. Do not invent a second menu system.
- 44px targets and ≥14px text in both modes (ui-guidelines R2/R3);
  status is never colour-only (§3).

## Notes / gotchas

- `web/style.css` has eight `@media (prefers-color-scheme: dark)`
  blocks in total — the `:root` block plus seven scattered through
  the file.
  Converting them is the bulk of the token work; the grep gate in
  Acceptance catches a missed one.
- Style 1 dark in the mock-up had a `--surface` that was paper
  while the chrome was dark — in the real CSS `--surface` is used
  by both, which is why `--chrome` and `--card-bg` are new tokens
  rather than a rename.
- The corkboard is single-column in the real app, so the
  `:nth-child(4n…)` tint cycle and tilt pattern run down a column,
  not across rows. Verify the tilt reset on `:focus-within` — the
  grip is a button inside the card.
- `renderCorkboard()` re-renders on every view switch; `.card-num`
  must be derived from the scene's position in `state.project.scenes`
  at render time, never cached.

---

## Appendix — token values from the approved mock-ups

Transcribed from `docs/mockups/corkboard/build.py` (styles 1–3).
`--chrome` / `--card-bg` are the mock-up's `--chrome` / `--tint`
roles made explicit; `--card-text` is `#33241a` for Corkboard in
both modes and `var(--text)` elsewhere. `--unmarked-*` is
`--surface-2` / `--muted` (with a `--line` border) in all eight.
`--serif: Georgia, 'Times New Roman', serif` in all three styles.

### Corkboard (Style 1)

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#a67c52` | `#4a3524` |
| `--chrome` | `#f7ead2` | `#2b2119` |
| `--surface` | `#fffdf6` | `#fbf3df` |
| `--surface-2` | `#f0e0c2` | `#eee0c2` |
| `--text` | `#33241a` | `#f3ead6` |
| `--muted` | `#7a5f45` | `#c9b494` |
| `--line` | `#d9c49c` | `#6b533a` |
| `--accent` | `#9c3d1e` | `#e0905f` |
| `--accent-text` | `#fff8ec` | `#23150c` |
| `--danger` | `#a12d1f` | `#f08a6a` |
| `--done-bg` / `--done-text` | `#2f6d3c` / `#eaf6ec` | same |
| `--wip-bg` / `--wip-text` | `#8a6a1d` / `#fdf3d8` | same |
| `--shadow` | `0 10px 18px rgba(60,40,15,.25)` | `0 10px 18px rgba(0,0,0,.45)` |
| `--radius` / `--btn-radius` / `--tab-radius` | `4px` / `6px` / `8px` | same |
| Card tints (4n cycle) | `#fff7d6`, `#ffe9e3`, `#e6f0dd`, `#e3ecf7` | same, `--card-text: #33241a` |

### Editorial (Style 2)

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#f3efe4` | `#14120e` |
| `--chrome` | `#faf7ec` | `#1d1a14` |
| `--surface` | `#fffdf6` | `#23201a` |
| `--surface-2` | `#ece6d3` | `#2e2a22` |
| `--text` | `#1d1a14` | `#ece6d3` |
| `--muted` | `#6e675a` | `#a89e88` |
| `--line` | `#c9c2ab` | `#4a4436` |
| `--accent` | `#8f1d22` | `#e0a458` |
| `--accent-text` | `#fff8ec` | `#1d1a14` |
| `--danger` | `#8f1d22` | `#e08a7a` |
| `--done-bg` / `--done-text` | `#1d1a14` / `#faf7ec` | `#ece6d3` / `#1d1a14` |
| `--wip-bg` / `--wip-text` | `transparent` / `#8f1d22` | `transparent` / `#e0a458` |
| `--shadow` | `none` | `none` |
| `--radius` / `--btn-radius` / `--tab-radius` | `2px` | `2px` |

### Ink & Ember (Style 3)

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#efe6d8` | `#171118` |
| `--chrome` | `#f7efe0` | `#211722` |
| `--surface` | `#fffaf0` | `#2a2030` |
| `--surface-2` | `#eadfc9` | `#382b3f` |
| `--text` | `#2a1e14` | `#f0e6dd` |
| `--muted` | `#7d6a52` | `#b9a6b3` |
| `--line` | `#d3c2a4` | `#4a3a4d` |
| `--accent` | `#b04a1e` | `#e8914f` |
| `--accent-text` | `#fff6ea` | `#241108` |
| `--danger` | `#9c2b1e` | `#f08a6a` |
| `--done-bg` / `--done-text` | `#2f6d3c` / `#eaf6ec` | `#3f7d4a` / `#eaf6ec` |
| `--wip-bg` / `--wip-text` | `#8a5a1d` / `#fdf3d8` | same |
| `--shadow` | `0 14px 32px rgba(20,8,4,.35)` | same |
| `--radius` / `--btn-radius` / `--tab-radius` | `14px` / `999px` / `12px` | same |

### Classic (current look, pre-theme)

Transcribed from the current `web/style.css` `:root` blocks.

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#f6f4ef` | `#191916` |
| `--chrome` (= `--surface`) | `#fffdf8` | `#232320` |
| `--surface` | `#fffdf8` | `#232320` |
| `--surface-2` | `#efece4` | `#2b2b27` |
| `--text` | `#26241f` | `#ece8de` |
| `--muted` | `#6f6a5e` | `#a8a294` |
| `--line` | `#d8d3c5` | `#3a382f` |
| `--accent` | `#7a2e1d` | `#e0905f` |
| `--accent-text` | `#fff7f0` | `#ffffff` |
| `--danger` | `#a12d1f` | `#f08a6a` |
| `--code-bg` | `#f3f1ea` | `#2c2c28` |
| `--done-bg` / `--done-text` | `#2f6d3c` / `#eaf6ec` | same |
| `--wip-bg` / `--wip-text` | `#8a6a1d` / `#fdf3d8` | same |
| `--unmarked-bg` / `--unmarked-text` | `--surface-2` / `--muted` | `--surface-2` / `--muted` |
| `--shadow` | `0 1px 2px rgba(38, 36, 31, 0.08), 0 8px 24px rgba(38, 36, 31)` | `0 1px 2px rgba(0, 0, 0, 0.35), 0 8px 24px rgba(0, 0, 0)` |
| `--radius` / `--btn-radius` / `--tab-radius` | `10px` / `999px` / `10px` | same |

`--code-bg` is not in the mock-ups (no code surfaces in the
corkboard mock). Build-time call: derive it from `--surface-2` in
each block and record the choice in the gate.
