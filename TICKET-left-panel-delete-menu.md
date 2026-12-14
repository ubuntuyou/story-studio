# TICKET: Left panel — delete via right-click menu, no × button

Status: approved 2026-12-13. **Done 2026-12-13** — built, agent-verified, and owner-signed off (GATE_left-panel-delete-menu.md: all agent boxes + owner review box checked 2026-12-13).

Scope: frontend only (`web/app.js` + `web/style.css`; `web/index.html` only if a
static affordance moves). No server, vault, manifest, or test-suite changes —
the confirm dialog, delete flow, and stale-mtime refresh/retry are byte-for-byte
unchanged; only the affordance moves. No new dependency.

## Context

Every item in the left panel (binder) carries a per-row × (`remove-btn`)
today: scene rows, plot row, character rows (`railRow`, `web/app.js` ~line
322), and dictionary rows (`dictRow`, ~line 969). The v0.4 right-click text
menu (`web/app.js`, "Right-click text menu") established the popover pattern —
`role="menu"`, built per open, destroyed on close, outside-click/Escape/
scroll/resize close, position-clamping, `.menu` CSS classes — but it is scoped
to the editor surface and operates on the editor's selection through
`getSelectionInfo()`. It is not reusable directly.

## Problem

- The × is a persistent, always-visible affordance that competes with the row
  title. The owner wants delete to be a right-click action; the rail reads
  cleaner without it.

## Expected behavior

- No × renders anywhere in the left panel — scene/plot/character rows and
  dictionary rows alike. Rows keep their height, width, typography, active
  highlight, and hover states; only the × column disappears (the flex layout
  adapts — `.binder-item` gap, `.binder-scene`/`.binder-character` flex
  rules already handle this).
- Right-clicking any item row (any part of it, not just a handle) opens a
  small menu with a single item: `Remove <kind>` carrying the item's title
  (e.g. `Remove Scene — Birth of a Flame`, `Remove character — Aine`,
  `Remove entry — aine → Áine`).
- The Remove item runs the **identical** flow the × did: `window.confirm`
  with the exact-consequence text (and the unsaved-changes clause when the
  open item is the one being deleted — unchanged, `consequenceLine` +
  `confirmRemove`), then `state.removing`, the mtime refresh + one retry
  (scenes only), the delete, `refreshProject()`, status line. Failure
  handling unchanged.
- The menu is one popover at a time, closes on outside-click / Escape /
  scroll / resize, does not trap focus, and never opens over a view where the
  row is not under the pointer.
- The menu opens on the row itself (row contextmenu), and the row's normal
  click behavior (open scene/plot/character in the editor; dictionary rows
  inert) is unchanged.

Pointer-only (Q1, owner-decided 2026-12-13): the menu opens on right-click
only — no keyboard context-menu-key path, no keyboard shortcut. Keyboard-only
users lose the delete trigger entirely; the owner accepted this trade-off
(the menu is the desktop-pointer pattern for this rail). Keyboard-only focus
on a row remains unchanged otherwise.

## Acceptance criteria (for the future session)

- [ ] No × renders anywhere in the left panel (scene, plot, character,
      dictionary rows). Layout and typography otherwise unchanged.
- [ ] Right-click on any left-panel row opens the menu; Remove runs the same
      confirm + delete flow byte-for-byte (dialog text identical to today's ×
      path).
- [ ] Dictionary rows included in the same right-click behavior (owner
      decision, 2026-12-13).
- [ ] Open/cancel/failure paths behave exactly as today's × path.
- [ ] Menu closes on outside-click / Escape / scroll / resize; one popover.
- [ ] Menu is pointer-only: no keyboard context-menu-key path or other
      keyboard shortcut (owner decision, 2026-12-13).
- [ ] `npm run check` passes; browser QA on a temp fixture (never the real
      vault): right-click delete of scene / plot / character / dictionary
      row, cancel + failure paths, light + dark, 0 console errors.

## Open decisions (owner, at review)

- Q1 — keyboard path: RESOLVED 2026-12-13 — pointer-only, no keyboard
  context-menu-key path or shortcut.
- Q2 — scope: RESOLVED 2026-12-13 — dictionary entries stay included.

## Out of scope

- The right-hand panel's per-row × (`panel-remove`) — unchanged; it is not
  in the left panel. (A future ticket can unify the two if the owner wants.)
- Any change to the delete write path, the confirm dialog text or policy
  (R8 of the UI rules: delete confirms — unchanged), the stale-mtime
  refresh/retry, or `state.removing` semantics.
- Corkboard cards and the right panel left alone; no context menus there.
- Undo, drag-to-delete, a keyboard-only delete path (Q1 resolved
  pointer-only).

## Constraints / design notes for the future session

- Do NOT route the rail's menu through the v0.4 `openMenu()` — that function
  reads the editor's selection (`getSelectionInfo()`) and refocuses the
  editor. Build a small sibling (e.g. `openItemMenu(event, { label, onRemove })`)
  reusing the `.menu`/`.menu-item` CSS classes and the shared/position-clamp
  and close helpers where they are currently inline in the editor menu block.
  Leave the editor's menu untouched (v0.4 contract).
- `window.confirm` stays the delete confirmation — the menu is a pointer
  trigger, not a third modal.
- `railRow`/`dictRow` render per section; the contextmenu handler attaches on
  the row (the `<li>`), which also covers the text span itself.

## Notes / gotchas

- Dictionary rows are `li` + inert `span` (not a button); attach the
  handler on the `<li>` and do not add row click behavior.
- `.binder-item` is `display: flex`; dropping the × sibling leaves the
  button/span flexing to fill — no width change needed, but verify the
  scene-number counter (`.binder-scene::before`) and the missing-file opacity
  are unchanged.
- The × column's removal shifts every row left by ~34px; keep the rail
  width at 280px and verify the vertical rhythm in the browser pass (light
  and dark).
