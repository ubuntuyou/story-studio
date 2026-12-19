# TICKET: Keyboard shortcuts + refresh persistence

Status: **done** — built, verified, and owner-signed off 2026-12-14 (`GATE_keyboard-shortcuts.md` all boxes checked). Originally approved 2026-12-14 — owner resolved Q1–Q4 (Save binding
`Cmd/Ctrl+S`; full `?` overlay; minimal scope; Alt+1/2/3 kept) and approved
the hash-route design for refresh persistence, including the `beforeunload`
guard for an unsaved editor. Companion gate: `GATE_keyboard-shortcuts.md`.

Scope: frontend only (`web/app.js` + `web/style.css` + `web/index.html` if
needed). No server changes; no new dependency; no existing behavior removed.

## Context

Keyboard-relevant today (verified 2026-12-14):

- `Alt+1`/`Alt+2`/`Alt+3` — corkboard / editor / compile (global, in
  `web/app.js`, not documented or discoverable anywhere).
- `Escape` — global; ignored in editable content; closes add-prompt/picker
  first; returns to corkboard from any other view.
- Menu `Escape` — right-click menu and item menu close themselves (capture
  phase).
- Editor — CodeMirror defaultKeymap + historyKeymap (`Mod-Z`/`Mod-Y`).
- **No shortcut for Save** — button only.
- No keyboard help surface — nothing lists the above.

A `refresh` reloads the page in the app's current state machine: the URL has
no routing (the `Compile` anchor is a dead `#/compile` with `preventDefault`),
`state` is in-memory, so boot always renders the corkboard regardless of the
page the user was on.

## Expected behavior — shortcuts (approved 2026-12-14)

- **Save** — `Cmd/Ctrl+S` fires the same `doSave()` the Save button calls,
  only when the editor view is active and focus is not inside an
  INPUT/TEXTAREA/SELECT (goal inputs and fields own their keystrokes).
  Stale-mtime refusal, busy guard, dirty-flag and status-bar outcomes are
  identical to the button. Not a no-op when the editor is not open.
- **Help overlay** — `?` (key `?` or `Shift+/`) opens a full-screen
  shortcuts dialog (centered card over a dim backdrop; `role="dialog"`,
  `aria-modal`, labelled). Lists the studio-level shortcuts:
  `Alt+1/2/3` view switch, `Cmd/Ctrl+S` save (editor), `Escape` back to
  corkboard, `?` close. One small line noting the editor's own `Mod-Z`/`Mod-Y`.
  Opens from anywhere except inside editable content; closes with `Escape`,
  `?`, or backdrop click. No arrow-key navigation inside the card — it is a
  display, not an interactive surface.
- **Kept as-is** — `Alt+1/2/3` view switching; `Escape` → corkboard;
  menus' own Escape; CodeMirror's keymap. Nothing is removed.

## Expected behavior — refresh persistence (PROPOSED, not approved)

Route the app over the URL hash so boot restores the current page instead of
always rendering the corkboard:

- Routes: `#/corkboard` (default, no hash), `#/editor` (placeholder),
  `#/editor/<encoded path>`, `#/note/<encoded path>`, `#/compile`.
  Paths are percent-encoded with the same string the binder/rail use.
- Boot parses the hash and restores the matching view; unknown/garbage hash
  → corkboard. `hashchange` restores the same way (back/forward).
- Transitions push the route into the hash (single choke point in `showView`,
  plus a boot-time replace); the dead `#/compile` anchor becomes honest.
- A stale path in the hash (note deleted since) → the view's normal
  empty/error state (e.g. "Could not load…"), not a silent corkboard jump.
- Unsaved-editor changes across a refresh are still lost (inherent to a
  reload) — the page restores the editor view with the same item open and an
  honest status; nothing claims the text survived.
- **`beforeunload` guard**: while the editor has unsaved changes
  (`state.dirty`), a refresh or tab close fires the browser's standard
  confirm dialog — same honesty level as the existing in-app discard prompt.
  No custom dialog; no new storage semantics.

### Proposed scope boundary for persistence

In: corkboard, editor (with/without an open item), compile, note. Out:
nothing in the editor beyond restoring the same item — no unsaved-text
persistence.

## Acceptance criteria (for the future session)

Shortcuts:
- [x] `Cmd/Ctrl+S` saves with identical behavior to the button (verified on a
      throwaway fixture, light surfaces); ignored while focus is in goal
      inputs/fields; not a no-op outside the editor view.
- [x] `?` opens the overlay anywhere (except inside editable content); same
      source of truth as the handlers it documents; Escape/`?`/backdrop
      closes it; no focus trap; overlay renders identical in light and dark.
- [x] `Alt+1/2/3` unchanged; `Escape` → corkboard unchanged (including its
      editable-content guard and picker/prompt-first handling).
- [x] Fragment lint: no dead shortcuts; all keys above documented in the
      overlay; no key collisions with the menu Escape or CM's keymap.

Refresh persistence (pending owner sign-off on the design):
- [x] Refresh from corkboard → corkboard; from compile → compile; from the
      editor with an item → editor with that item; from a note view → the note.
- [x] Refresh from the editor with no item → the editor placeholder.
- [x] Unknown/garbage hash → corkboard (no crash, no blank screen).
- [x] Stale path in the hash → the view's existing empty/error state, no
      silent jump to corkboard.
- [x] Browser back/forward across view switches restores each view.
- [x] Unsaved-editor refresh/tab-close triggers the browser's built-in
      beforeunload confirm; a clean/unchanged editor does not.
- [x] No file writes, no server changes; hash update is a single choke point.

## Out of scope

- New shortcuts beyond the above (no ⌘B/⌘I wrap parity, no arrow-key reorder,
  no new view keys) — consistent with the owner's documented pointer-only /
  minimal-keyboard bias.
- Persisting unsaved editor text across a refresh.
- Shortcut customization / rebinding.
- Arrow-key navigation inside the overlay.

## Open decisions (owner, at approval)

- Q-A — Save binding: **RESOLVED 2026-12-14** — `Cmd/Ctrl+S`.
- Q-B — Overlay: **RESOLVED 2026-12-14** — full `?` overlay.
- Q-C — Scope: **RESOLVED 2026-12-14** — minimal; no new shortcuts beyond Save + overlay.
- Q-D — Alt+1/2/3: **RESOLVED 2026-12-14** — kept exactly as-is.
- Q-E — Refresh persistence: **RESOLVED 2026-12-14** — hash routes in the
  design above. Alternative rejected: sessionStorage-only (no browser
  history, meaningless `#/compile` anchor).
- Q-F — `beforeunload` on dirty editor: **RESOLVED 2026-12-14** — built in;
  standard browser confirm only.

## Constraints / design notes for the future session

- Keep the route parser and restore logic **one small module** — reused by
  boot (hash restore), transitioned by `showView` (pushState), and by
  `hashchange` (back/forward). Do not add a second router.
- If the hash is edited in the URL bar, boot must parse it defensively
  (garbage → corkboard, never a crash).
- The Escape handler must consult the overlay BEFORE the picker/prompt and
  corkboard-return checks (overlay closes first).
- Document-level handlers treat focus inside fields (INPUT/TEXTAREA/
  SELECT) as field-owned: ignored (fields own their keystrokes) — the same
  rule `Escape` follows today. `?` additionally ignores focus inside
  `.cm-content`. `Cmd/Ctrl+S` is the one exception that fires inside the
  editor (that is its primary case); it must stay ignored inside goal
  inputs/fields. Do NOT intercept CM keys (`Mod-Z`/`Mod-Y`).
- The `doSave()` closure lives inside `renderEditor`; expose it on state
  (`state.saveFn`, cleared in `destroyEditor`) rather than inventing a
  second save path.
- Overlay is DOM built in `app.js` (matching the rest of the app — no
  index.html markup needed); styles go in `style.css` next to the other
  overlays/menus.
- No changes to `web/api.js`, `server/*`, or any existing test.
- Add the overlay + route to `ARCHITECTURE.md` (living doc) in the same
  change — the view-switching line there mentions only Alt+1/2/3 today.

## Notes / gotchas

- `state.view` + `showView` are the single choke point for view switches
  (openItem, openNote, goToView, delete flow, boot) — route updates live in
  `showView`, nothing else writes the hash.
- The `Compile` controller already posts nothing to the server; its dead
  `href="#/compile"` anchor is intentional-looking and becomes honest with
  routing.
- Restoring the editor on refresh does NOT recreate the editor scene's
  dirty flag — nothing is unsaved after a reload by construction; status
  bar must not claim otherwise.
- The delete flow nulls `scenePath` before `showView('corkboard')`, so the
  hash update at that point writes `#/corkboard` — correct.
