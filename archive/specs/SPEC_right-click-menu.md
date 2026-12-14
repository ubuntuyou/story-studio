> **Archived historical spec (2026-12-13).** The durable decisions and
> behavior from this spec live in `ARCHITECTURE.md` (product decisions +
> per-version sections). Treat this file as history, not current state.

# SPEC: Right-click text menu (v0.4)

Status: APPROVED 2026-12-12 (owner: <u>, self-contained popover, pointer-only for now, no shortcuts for now).

Builds on v0.3 (dictionary autocorrect, `SPEC_dictionary.md`). This spec adds
a **right-click menu in the editor** with text controls that insert the
proper Markdown tags around a selection — **bold, italics, underline,
strikethrough** — plus **add to / remove from the dictionary** for the word
under the caret or the selected text.

This is the first half of the rail re-home the owner flagged on 2026-12-11
("rail add/remove/import will move to a right-click menu and a separate
right-hand rail in a later ticket"). This spec delivers the right-click
menu. **The left-rail Dictionary section is not removed or changed by this
ticket** — re-homing it is a separate, later ticket.

## Motivation

The owner writes prose in an otherwise-unstructured editor. Wrapping text
in Markdown tags today requires typing `**`/`*` by hand and hoping the
brackets come out right. A right-click menu that applies the tags to the
current selection — and the two dictionary actions the owner reaches for
most often — removes that friction. The dictionary actions let the owner
put a word into the dictionary without opening the left rail.

## Terms

- **Menu**: the right-click popover.
- **Target word**: the selected text (collapsed whitespace), or — with no
  selection — the token under the caret.
- **Toggle wrap**: if the selection is already wrapped in the exact marker
  pair, the markers are removed; otherwise they are inserted around the
  selection.

## Design decisions

These are decided, not open. Change only by amending this spec.

- D1. **The menu lives on the editor surface.** Right-click on the editor
  body opens the popover at the cursor. Right-click anywhere else keeps
  the browser's normal menu.
- D2. **The popover is shell chrome owned by `app.js`, like the toolbar
  and the rail.** It does not live inside `editor.js`. `editor.js` stays a
  thin wrapper: it exposes `getSelectionInfo()` (returns the current
  selection — anchor/head, text, whether it is collapsed — and the
  word under the caret) and `wrapSelection(open, close)` (one transaction,
  inner text re-selected after the wrap). `app.js` attaches the
  `contextmenu` listener on the editor frame and performs actions against
  the editor control.
- D3. **Formatting actions toggle**, never blind-wrap: if the selection
  starts with the opening marker and ends with the closing marker (and the
  inner content is non-empty), the outer literal pair is removed (one
  transaction, one undo step). Otherwise the markers are inserted around the
  whole selection, including multi-line selections. This is a raw-edge
  toggle — the same behavior as VS Code / Obsidian: a selection wrapped in a
  *different* marker is not parsed; toggling a different marker over it
  removes the outer pair exactly as it appears. Nested markup is not
  unwrapped layer-by-layer; the owner should select the inner content to
  toggle a specific layer.
- D4. **Underline has no CommonMark syntax.** The tag used is inline HTML
  `<u>…</u>` — the Obsidian-native spelling for underline. It also matches
  what the app's own renderer can render (see T3). Strikethrough is
  `~~…~~` (GFM / Obsidian-native). Bold is `**…**`, italic is `*…*` —
  both already rendered by the app's renderer and the editor.
- D5. **Formatting wraps are always a single transaction** — one undo step,
  consistent with the autocorrect. The wrap is dispatched without any
  key event, so the autocorrect handler never fires on a wrap.
- D6. **Target word** for the dictionary actions: the selected text
  (trimmed, whitespace collapsed), or — with no selection — the token
  under the caret. The token rule: the maximal run of Unicode letter/number
  characters containing the caret; if the caret sits on a boundary character,
  the token immediately to the **left** of the caret wins (the word the
  owner just typed); if there is no token to the left (start of line), the
  token to the right.
- D7. **Add to dictionary** captures the target word as the `typed` part.
  The owner supplies the spelling — the entry cannot be auto-derived
  (the spelling is what the editor inserts, and "aine"→"aine" is a no-op
  by D8 of the dictionary spec). Duplicates reuse the same rule as the
  rail (folded-trigger match) → status "Already in dictionary." with no
  popover prompt. Fresh entries validate spelling through the same
  `normalizeEntry` rule as the rail (1–80 chars after trim, no control
  characters) and save to localStorage (`story-studio.dictionary`) and
  re-render the rail, exactly like the rail does.
- D8. **Remove from dictionary** matches an existing entry on the folded
  trigger of the target word (same folded-trigger rule as the rail's
  remove). It asks for the exact-consequence confirmation before deleting
  — the same `window.confirm` pattern as the rail ("Typing \"aine\" will
  no longer be autocorrected."). Accept → delete + persist + re-render
  the rail + status "Entry removed — aine." Cancel → keep everything.
  Entries that do not match are disabled in the menu.
- D9. **Menu items that have no applicable target are disabled, not
  hidden.** No selection → the four formatting items are disabled. No
  target word → Add and Remove are disabled. An existing entry for the
  target word disables Add. An entry not present for the target word
  disables Remove.
- D10. **The popover is transient.** It closes on outside click, Escape,
  scroll, resize, or after any action. It does not keyboard-navigate
  (arrow keys) — right-click is pointer-first; Escape and outside click
  are the dismiss paths.
- D11. **The underline tag is the one place the app's own renderer must
  change** (T3): `<u>` must render as underline in the note view and the
  compile view, and every other HTML tag must stay escaped. The renderer
  must never render untrusted HTML — only exactly `<u>` and `</u>` are
  unescaped, and only as source-typed tags.
- D12. **No changes to the left rail, the autocorrect, the toggle, or the
  save/guard flow.** The rail keeps its Dictionary section. The context
  menu is purely additive.
- D13. **The menu does not carry keyboard shortcuts.** Escape and mouse
  click are the dismiss/close paths; formatting actions are click-only
  in this ticket. Keyboard parity (⌘B/⌘I) is a future option.

## Scope — tickets

### T1 — Menu + formatting toggles

- `web/format.js` (pure, node-testable, mirrors the `dictionary.js`
  pattern): `toggleWrap(text, open, close)` returns
  `{ text, innerStart, innerEnd }` — if the text is already wrapped in the
  exact pair with a non-empty inner content, unwrap; otherwise wrap the
  whole text (multi-line allowed). Never loses text. No imports beyond
  stdlib; no DOM.
- `web/format.js` also exports `tokenAt(lineText, offset)` — the token
  under/left of the caret (D6): the maximal run of Unicode letter/number
  characters containing the caret; on a boundary caret the token to the
  left; none to the left → the first token to the right; no token on the
  line → `null`.
  Tests (`test/format.test.js`): unwrap when already wrapped (non-empty
  inner content), wrap otherwise, raw-edge nested behavior (italic over
  `**bold**` → `*bold*`; one bold layer of `***bold***` removed),
  multi-line selection, empty text, boundary-adjacent markers, empty
  inner content treated as not wrapped (never data-loss), underline
  asymmetric markers, overlapping markers treated as not wrapped
  (never data-loss), tokenAt on caret-on-boundary, caret at line start,
  caret past the end of the line, all-boundary lines.
- `web/editor.js`: expose `getSelectionInfo()` — `{ collapsed, text, word }`
  (for the popover: selection state + target word per D6) — and
  `wrapSelection(open, close)` — one dispatch (one undo step), inner text
  re-selected; the editor's existing `onChange` flow (dirty tracking, word
  count, status bar) handles the rest.
- `web/app.js`: attach the `contextmenu` listener on the editor frame;
  build the popover (`role="menu"`, items `role="menuitem"`); position it at
  the cursor, clamped to the viewport; close on outside click / Escape /
  scroll / resize. Items: **Bold**, **Italic**, **Underline**, **Strikethrough**.
  Disabled state per D9. A small ✓ marker shows the item is already applied
  to the current selection (at open time, re-computed on every open).
- `npm run build` after `editor.js` changes.

### T2 — Dictionary add / remove in the menu

- Add to the menu: **Add to dictionary**, **Remove from dictionary**
  (divider before them).
- Target word per D6. Add → popover transforms into a small inline
  prompt: the target word as a read-only "typed" label, a **spelling**
  input (Enter = Add, Escape = Cancel, blank = Cancel), **Add** /
  **Cancel** buttons. The typed word is fixed — the owner edits the
  spelling only. Validation: same `normalizeEntry` rule as the rail;
  duplicates (folded-trigger match) close the popover and set status
  "Already in dictionary." A validation error shows inline in the popover.
  Add → save localStorage + re-render rail + status
  "Entry added — aine → Áine." — the same strings as the rail.
- Remove → `window.confirm` with the exact consequence (same text as the
  rail). Accept → delete + save + re-render rail + status
  "Entry removed — aine." Cancel → nothing changes.
- Both actions refocus the editor after the popover closes.
- No keyboard-arrow navigation; events not handled are left to CodeMirror.

### T3 — Renderer support for the new tags

- `web/markdown.js`: extend `inline()`:
  - `~~text~~` → `<del>text</del>` (after escaping; safe).
  - The already-escaped `&lt;u&gt;...&lt;/u&gt;` → `<u>...</u>` — the only
    HTML unescape in the renderer. Everything else stays escaped.
  Tests for both, including that arbitrary HTML stays escaped (e.g.
  `<script>` → `&lt;script&gt;`) and that `~~` inside an already-escaped
  wiki link is left as-is.

### T4 — Browser QA + docs

- Browser QA against a temp fixture (never the real vault), covering every
  verification item below, plus the v0.2/v0.3 regressions (unsaved-changes
  guard, Save, stale-mtime flow).
- Docs: `ARCHITECTURE.md` (new deep module `web/format.js` + the menu seam),
  `CLAUDE.md` (new v0.4 section), `HANDOFF.md`, `CHANGELOG.md`, `GATE_right-click-menu.md`.

## Verification

- Unit: `npm test` — format.js tests green; existing 61 tests unchanged.
- Browser QA on a temp fixture copy (never the real vault):
  1. Select a word → right-click → **Bold** → `**word**`; right-click again
     on the same selection → **Bold** → `word`.
  2. Select → **Italic** → `*word*` → toggle off → `word`.
  3. Select → **Underline** → `<u>word</u>` → note view renders underline.
  4. Select → **Strikethrough** → `~~word~~` → note view renders strikethrough.
  5. Raw-edge toggle: select `**bold**` → **Italic** → `*bold*` (outer literal pair removed, per D3 — the plain selection flow is select plain text → toggle).
  6. No selection → all four formatting items disabled.
  7. No selection on an empty line → all items disabled.
  8. Select a word → right-click → **Add to dictionary** → prompt →
     spelling `QA Word` → Enter → entry persists, rail shows it, typing
     the word + Space corrects.
  9. Select a word that is already in the dictionary → **Add to dictionary**
     closes the popover, status "Already in dictionary.", nothing added.
  10. Select a word not in the dictionary → **Remove from dictionary** —
     disabled (item greyed, no dialog).
  11. Select a word in the dictionary → **Remove from dictionary** →
     confirm dialog → accept → status "Entry removed — …", rail row gone,
     the word no longer corrects.
  12. Caret on the boundary right of "aine" (no selection) → right-click →
     **Add to dictionary** → typed = `aine` (word to the left of the caret).
  13. Unsaved-changes guard, Save, stale-mtime flow unchanged (regression).

## Out of scope (explicit)

- No keyboard shortcuts (`⌘B`, `⌘I`) in this ticket.
- No right-click menu outside the editor body.
- No arrow-key / full keyboard navigation in the menu.
- No underline via `++text++`-style proprietary syntax — `<u>` is the one
  sanctioned spelling.
- No changes to the left-rail Dictionary section, the notes view's
  semantics, or the compile view's source.
- No image, heading, or list toggles (formatting scope is exactly
  bold/italic/underline/strikethrough).
- No vault writes, no server changes, no new API endpoints.

## Known boundaries

- Underline/strikethrough are Obsidian-native tags; the app's note view
  supports them after T3. Neither appears in Obsidian's source pane as
  anything special — both are inline, so they compose with emphasis,
  wiki links and lists.
- The popover is transient and mouse-first. Its dismiss paths are the only
  keyboard interaction.

## Gates

- Owner reviews this spec and the tickets before the build closes.
- Owner confirms the acceptance boxes in `GATE_right-click-menu.md` before
  the feature is declared done (GATE created after spec approval).

## Docs touched by the build

- `ARCHITECTURE.md` — new deep module (`web/format.js`) + the menu seam.
- `CLAUDE.md` — new v0.4 section.
- `HANDOFF.md`, `CHANGELOG.md` — per the keep-alive rules.
