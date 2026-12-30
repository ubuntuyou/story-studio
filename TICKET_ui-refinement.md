# Ticket: UI refinement

Status: APPROVED 2026-12-29 (owner picks D1 B, D2 A, D3 A, D4 A, D5 A, D6 A; fixes F1-F8, F10, F11).
Source mockup: `docs/mockups/refinement/index.html`. Gate: `GATE_ui-refinement.md`.

## Problem

Every control has equal visual weight, so titles and prose do not stand out.
The review also found ten defects in color, shadow, layout, and hover states.

## Scope

- **D1 B** Settings: one row per theme with a live preview, a check on the
  selection, and a quiet "Close project" row.
- **D2 A** Cards: number and drag handle in the gutter. Status, word count, and
  Open share one footer line. A click on the card opens the scene.
- **D3 A** Binder: 30 px rows with an 8 px gap, plain numbers, and a plus button in
  each section heading. The add prompt opens under the heading.
- **D4 A** Metrics: label on the left, value on the right, bar below.
- **D5 A** Top bar: icons without boxes, a drawn settings icon, 56 px height.
- **D6 A** Editor header: status menu, labeled Autocorrect toggle, and a Save button
  that fills only when there are unsaved edits.
- **F1** Classic shadow has no alpha. **F2** `--card-bg` is not defined.
  **F3** Editorial rules cross the text. **F4** Dotted focus outline in the editor.
  **F5** "Add" text disappears on hover. **F6** Timeline date wraps.
  **F7** The picker shows an empty Metrics panel. **F8** Secondary text contrast.
  **F10** Build ID uses the accent color. **F11** Corners ignore the theme.

## Decisions

- The status menu offers Unmarked, Draft, In progress, Done, and Custom. An
  existing value that is not in the list stays as its own entry, byte for byte.
- The stored values stay `draft`, `wip`, and `done`.
- The Characters section keeps its collapse control.

## Not in scope

- **F9** (all text to a 14 px minimum). The owner did not select it. Only the
  redesigned parts use the 14 px minimum.
- Any server, vault, or `web/editor.js` change.
