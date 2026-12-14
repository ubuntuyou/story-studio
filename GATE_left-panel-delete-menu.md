# Gate: Left panel — delete via right-click menu

Companion to `TICKET-left-panel-delete-menu.md` (APPROVED 2026-12-13). The build
is done when every box is checked. The agent verifies behavior with a browser
pass against a temp fixture (never the real vault); the owner marks the
experience gates.

Scope: frontend only (`web/app.js` + `web/style.css`; `web/index.html` only if
a static affordance moves). No server, vault, manifest, or test-suite changes —
the confirm dialog, delete flow, and stale-mtime refresh/retry are
byte-for-byte unchanged; only the affordance moves. No new dependency.

## Behavior acceptance tests

Agent-verified 2026-12-13 against a temp fixture (qa-server, fresh /tmp copy of the source vault), never the real vault. Evidence: DOM inspection + screenshots (light + dark), byte-for-byte dialog-text checks, the cancel/failure paths, and one missing-file row. Owner review gates below stay unchecked.

- [x] No × (`remove-btn`) renders anywhere in the left panel — scene rows,
      plot row, character rows, dictionary rows. Verified by DOM inspection
      and screenshot (light + dark).
- [x] Rows keep their height, width, typography, active highlight, and hover
      states after the × column disappears; the rail stays 280px wide; the
      scene-number counter (`.binder-scene::before`) and missing-file opacity
      are unchanged.
- [x] Right-clicking any part of a left-panel row opens the menu (scene,
      plot, character, dictionary). The menu is one popover at a time,
      `role="menu"`, built per open, destroyed on close.
- [x] The Remove item runs the **identical** flow the × did: the same
      `window.confirm` exact-consequence text (including the unsaved-changes
      clause when the open item is the one being deleted), the same
      `state.removing` / mtime refresh + one retry (scenes) / delete /
      `refreshProject()` / status line. Dialog text verified byte-for-byte
      against today's × path (diff the confirm strings).
- [x] Open/cancel/failure paths behave exactly as the × path: cancel
      leaves state untouched; a failed delete (e.g. refused `stale-mtime`)
      shows the same status-bar error and keeps the row; a successful delete
      removes the row and re-renders the rail.
- [x] Dictionary rows are included in the same right-click behavior (owner
      decision, 2026-12-13): right-click → menu shows Remove entry →
      identical confirm + delete flow (`confirmRemoveEntry` path unchanged).
- [x] Keyboard behavior unchanged: rows keep focus and their click/open
      behavior; the delete menu is pointer-only — no keyboard context-menu-key
      path or other keyboard shortcut (owner decision, 2026-12-13).
- [x] Menu closes on outside-click / Escape / scroll / resize; no focus trap.
- [x] Menu is a sibling popover reusing the v0.4 `.menu`/`.menu-item` CSS classes — the editor's v0.4 menu is untouched (diff: no changes to `openMenu`, `format.js`, or the editor's contextmenu path; new code is `openItemMenu`/`closeItemMenu` plus the row `contextmenu` listeners).
- [x] `npm run check` passes (133/133).

## Owner review gates

- [x] The owner reviews the delete flow live — right-click on a scene /
      plot / character / dictionary row, the confirm dialog, cancel and
      failure paths, with light + dark screenshots, against a temp fixture.
      **Owner sign-off required before the feature is declared done.**
      Owner sign-off received 2026-12-13 — owner reviewed and was satisfied
      (owner session, same day); the owner gate is closed.

## Out of scope (verified NOT touched)

- The right-hand panel's per-row × (`panel-remove`) — unchanged; not in the
  left panel.
- Any change to the delete write path, the confirm dialog text or policy
  (R8: delete confirms — unchanged), the stale-mtime refresh/retry, or
  `state.removing` semantics.
- Corkboard cards and the right panel: no context menus there.
- Undo, drag-to-delete, a keyboard-only delete path.
