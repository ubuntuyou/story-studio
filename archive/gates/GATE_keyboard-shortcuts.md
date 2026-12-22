# Gate: Keyboard shortcuts + refresh persistence

Companion to `TICKET-keyboard-shortcuts.md` (APPROVED 2026-12-14). The build
is done when every box is checked. The agent verifies behavior with browser
passes against a temp fixture (never the real vault); the owner marks the
experience gates.

Scope: frontend only (`web/app.js` + `web/style.css`). No server changes; no
new dependency; no existing behavior removed.

## Behavior acceptance tests

- [x] `Cmd/Ctrl+S` fires the same save path as the button (identical stale-mtime
      refusal, busy guard, dirty flag, status bar) — verified on a throwaway
      fixture; ignored while focus is inside an INPUT/TEXTAREA/SELECT; no-op
      when the editor is not open. (Agent-verified 2026-12-14.)
- [x] `?` (`?` or `Shift+/`) opens the shortcuts overlay; lists Alt+1/2/3,
      Cmd/Ctrl+S, Escape, and `?` close — same keys the handlers implement;
      closes on Escape / `?` / backdrop click; ignored inside editable
      content (fields + `.cm-content`); renders in light and dark; no app
      console errors (one benign double-dialog harness artifact excluded).
      (Agent-verified 2026-12-14.)
- [x] Alt+1/2/3 unchanged; Escape → corkboard unchanged (picker/prompt-first,
      editable-content guard); menu Escape unchanged; CodeMirror keymap
      untouched (no Mod-Z/Y interception). (Agent-verified 2026-12-14: Alt+2/
      Alt+3 → editor/compile + hash transitions; Escape from editor unchanged;
      overlay-open key-ownership blocks all keys incl. Alt+1/2/3.)
- [x] Hash routing: boot restores the view from the hash — corkboard, editor
      with/without item, note, compile — matching the spec routes exactly.
      (Agent-verified 2026-12-14 via goto + reload across all four views.)
- [x] Hash transitions push the route (single choke point in showView);
      unknown/garbage hash → corkboard (no crash, no blank screen); stale
      path in the hash → the view's existing empty/error state, not a silent
      corkboard jump. (Agent-verified 2026-12-14: garbage → corkboard +
      replaceState normalization; stale path → editor error state; compile
      transition pushes the route.)
- [x] Browser back/forward restores each view. (Agent-verified 2026-12-14:
      editor → back → compile → forward → editor.)
- [x] `beforeunload` guard: unsaved editor → browser confirm on refresh/tab
      close; clean/unchanged editor does not fire it. No custom dialog.
      (Agent-verified 2026-12-14: dirty reload → confirm (cancel → text
      kept); clean reload → no confirm + editor restored.)
- [x] No server changes; no file writes; hash update is a single choke point.
      (Agent-verified 2026-12-14: diff shows only web/app.js + web/style.css + docs.)
- [x] The full test suite stays green (no new unit tests expected — frontend,
      browser QA covers it); ARCHITECTURE.md view-switching line updated in
      the same change. (Agent-verified 2026-12-14: 196/196; ARCHITECTURE.md
      frontend bullet now documents the overlay + route choke point.)

## Owner review gates

- [x] The owner reviews the keyboard shortcuts live against a temp fixture —
      Cmd/Ctrl+S, the `?` overlay (light + dark), refresh restoring each view,
      back/forward — and signs off. **Owner sign-off required before this is
      declared done.** Owner signed off 2026-12-14 (Cmd/Ctrl+S + `?` overlay
      first, then refresh persistence / back/forward / beforeunload confirmed
      the same day).

## Out of scope (verified NOT touched)

- New shortcuts beyond Save + overlay (no ⌘B/⌘I parity, no new view keys).
- Persisting unsaved editor text across a refresh.
- Shortcut customization/rebinding; arrow-key navigation inside the overlay.
- Any server or API change; any existing test change.
