# Gate: UI refinement

Companion to `TICKET_ui-refinement.md`. The agent verifies on the throwaway QA
fixture. The owner marks the visual review.

## Design choices

- [x] D1: each theme row shows its own colors in both modes; click, arrow keys,
      Escape, and reload persistence work; "Close project" works.
- [x] D2: card click, Open button, and drag reorder work; missing scenes stay marked.
- [x] D3: rows are 38 px apart; each plus button opens its prompt under the heading;
      Cancel and Escape close it and return focus; add and duplicate error work.
- [x] D4: set, edit, cancel, and clear work for the book target and the daily goal;
      the snapshot prompt opens and cancels.
- [x] D5: all four views open from the icons and the active view is marked.
- [x] D6: Save fills on a body, synopsis, or status edit and clears after a save;
      Cmd+S works; the status menu saves a listed and a custom value.
- [x] D6: an unlisted status value survives a body-only save byte for byte.

## Defects

- [x] F1, F2, F3, F5, F8, F11: `test/style.test.js` covers tokens; checked on screenshots.
- [x] F4: no outline on the focused editor.
- [x] F6: the timeline card shows words only; the inspector shows "Last edited".
- [x] F7: the picker shows no Metrics panel.
- [x] F10: the build ID is muted and right-aligned.

## General

- [x] Text contrast is at least 4.5:1 in all 10 theme and mode pairs (corkboard,
      editor, and settings menu).
- [x] Redesigned parts have no text below 14 px.
- [x] `npm run check` is green.

## Owner review

- [ ] Owner reviews the result in the app and signs off.

## Build notes (agent, 2026-12-29)

- `npm run check`: 482 pass, 0 fail.
- Browser checks ran in headless Chrome against an in-process server on a synthetic
  temp project, because another session owned the QA server on port 4612.
- Not checked: the Tauri window (WebKit), Windows, and Linux.
- Added beyond the ticket: Cmd+S saves from the status and synopsis fields.
