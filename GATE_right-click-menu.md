# Gate: Right-click text menu (v0.4)

Companion to `archive/specs/SPEC_right-click-menu.md`. The build is done when every box is
checked. The agent verifies behavior with tests and a browser pass against a
temp fixture (never the real vault); the owner-review boxes stay unchecked
until the owner signs off.

## Behavior acceptance tests

All checked 2026-12-12 against a fresh temp fixture (`/tmp/studio-fixture-qa`,
server port 4601, never the real vault).

- [x] **Formatting toggles wrap/unwrap** — select word → right-click → toggle
  → tag inserted; re-select and toggle again → unwound; one undo step per
  toggle. Verified: Bold `**Aodhan**`, Italic `*Fintan*`, Underline
  `<u>Rian</u>`, Strikethrough `~~closer~~`; re-select inner text → right-click
  → Bold → markers removed. Cmd+Z (macOS historyKeymap — not Ctrl+z) undoes
  exactly one transaction per toggle (wrap → undo → plain).
- [x] **Underline renders** (compile view; note view) — compile view contains
  `<u>Rian</u>` live; the note view shares the identical `renderMarkdown`
  call (unit-tested, incl. multi-pair). The note view itself is not reachable
  via this fixture UI (no wikilinks in any body — the only route in is a
  wiki-link click). Owner review box below covers the note-view/Obsidian
  render.
- [x] **Strikethrough renders** (compile view; note view) — compile view
  contains `<del>closer</del>` live; the note view shares `renderMarkdown`
  (unit-tested, incl. wiki-link placeholder protection). Same reachability
  caveat as underline; owner review box covers it.
- [x] **Raw-edge toggle semantics (D3)** — select the exact 10-char span of
  `**Aodhan**` (not the 11-char span including the trailing space) →
  right-click → menu shows ✓ Bold | ✓ Italic | Underline | Strikethrough →
  click Italic → raw `*Aodhan*` (bold markers gone, italic applied); Cmd+Z
  restores the starting `**Aodhan**`. Nested markup is not parsed.
- [x] **Empty selection disables all four formatting items** — caret-only
  right-click → Bold/Italic/Underline/Strikethrough all `disabled`;
  Add/Remove enabled subject to entry match.
- [x] **Add to dictionary from the menu works** — select "Aine" → right-click
  → Add → popover opens (typed = "Aine", spelling placeholder, error hidden)
  → type "Áine" + Enter → status "Entry added — Aine → Áine."; rail row
  "Aine → Áine" appears; localStorage
  `[{"typed":"Aine","spelling":"Áine"}]`; typing "aine " corrects to "Áine ".
- [x] **Add with an existing entry is a no-op** — re-select "Aine" (already in
  dictionary) → right-click → Add → status "Already in dictionary."; menu
  closes; rail unchanged; nothing written.
- [x] **Remove from dictionary via the menu works** — select "Aine" →
  right-click → Remove (enabled) → exact-consequence confirm
  ("Remove entry \"Aine\" (→ Áine)? Typing \"Aine\" will no longer be
  autocorrected.") → accept → status "Entry removed — Aine."; rail row gone;
  localStorage `[]`; typing "aine " no longer corrects.
- [x] **Remove with no matching entry is disabled** — select "Aodhan" (no
  matching entry) → right-click → Remove greyed (no dialog).
- [x] **Target word uses the token to the left of a boundary caret** — caret
  between "Aine" and the following space (no selection) → right-click →
  Add → typed label "Aine"; same for "Aodhan" (typed "Aodhan").
- [x] **Validation errors surface inline in the popover** — select "Aodhan" →
  Add → Enter with blank spelling → inline error "Spelling is required."
  (hidden:false), popover stays open; duplicate (existing entry) → status
  "Already in dictionary.", popover closes.
- [x] **Unsaved-changes, Save, stale-mtime refusal and mtime-guard refresh
  flows unchanged** — dirty guard (cancel keeps editor text; accept
  discards + destroys editor, corkboard visible); Save → "Saved — N words" /
  "No changes to save."; append a test line to the fixture Portent.md with
  the editor holding the old mtime → Save → 409 + status "Save refused —
  the file changed on disk." + notice + "Reload from disk" button; click
  Reload → editor shows fresh content, notice "Reloaded from disk. Unsaved
  edits were replaced."; fixture restored and editor re-loaded clean.
- [x] **npm test / node --check / bundle rebuilt** — 85/85 pass (61 existing
  + 16 format + 8 markdown); `node --check` clean on web/app.js, web/editor.js,
  web/format.js, web/markdown.js; `web/bundle.js` rebuilt (925.8kb).

## Owner review gates

- [x] The owner reviews the right-click menu behavior in the editor —
      formatting toggles, disabled states, and the dictionary add/remove
      flow (owner signed off 2026-12-13).
      *Owner sign-off received 2026-12-13 — owner reviewed the menu behavior
      and was satisfied (owner's message of 2026-12-13).*
- [x] The owner confirms the `<u>` + `~~` tags render as intended in the
      note view, the compile view, and in Obsidian — by the owner, in a real
      vault session (note view is app-side; Obsidian rendering is the
      owner's call).
      *Owner sign-off received 2026-12-13 — owner confirmed the `<u>` + `~~`
      rendering in the note view, compile view, and Obsidian (owner's message
      of 2026-12-13).*

## Out of scope (verified NOT touched)

- No keyboard shortcuts (⌘B/⌘I), no arrow-key navigation.
- No underline via `++` syntax; `<u>` is the sanctioned spelling.
- No changes to the left-rail Dictionary section (the rail re-home is a
  separate ticket — owner's note, 2026-12-11).
- No autocorrect changes; no paste changes; no server/API changes; no vault
  writes; no changes to the save/guard flow.
