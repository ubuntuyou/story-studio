# Gate: Dictionary autocorrect (v0.3)

Companion to `archive/specs/SPEC_dictionary.md`. The build is done when every box is
checked. The agent verifies behavior with tests and a browser pass against a
temp fixture (never the real vault); the owner-review boxes stay unchecked
until the owner signs off.

## Behavior acceptance tests

- [x] Typing "aine" + Space (or Enter) in the editor body — verified 2026-12-11: "aine" + Space → "Áine " (one transaction, one undo step).
- [x] "tir na nog" + Enter → "Tír na nÓg\n" (multi-word entry) — verified 2026-12-11.
- [x] Entries are matched case-insensitively — verified via test/dictionary.test.js (matchAt: "AINE" → canonical spelling).
- [x] Placement is not a hard boundary — verified via test/dictionary.test.js ("she saw ulf" → match at 8-11; mid-token "dulf" rejected; line-start is a boundary).
- [x] Already-correct input is a no-op — verified via test/dictionary.test.js (D8: raw matched text equal to spelling → null).
- [x] Possessive: "aine's" → "Áine's" — verified 2026-12-11 in the editor.
- [x] Markdown emphasis: "*aine*" → "*Áine*" — verified 2026-12-11 in the editor.
- [x] Wiki links: "[[aine o faolain]]" → "[[Áine Ó Faoláin]]" — verified 2026-12-11 in the editor; the match never covers the brackets.
- [x] Firing covers boundary characters — verified Space/Enter/apostrophe/asterisk/bracket fire in the editor; letters and non-boundary keys are untouched (same code path for punctuation/quotes/hyphens). Modifier keys still work (Meta+Z observed to undo the correction).
- [x] Autocorrect toggle: off → boundary chars behave normally; on → corrections resume; default checked after a full page reload (session-scoped, not persisted) — verified 2026-12-11 in the editor.
- [x] After removing an entry, the same word no longer
      corrects. After adding an entry, the new word corrects
      immediately. — verified 2026-12-11 in the browser: "qa two" added via
      the rail → "qa two " + Space → "QA Two "; removed via the rail →
      same word no longer corrects.
- [x] Entries persist in `localStorage` (key
      `story-studio.dictionary`) across a reload; the rail re-renders after
      add/remove/import. — verified 2026-12-11: 10 rows → reload → 10 rows.
- [x] Import from vault seeds the current vault to exactly the 9 documented
      entries (aine, aodhan, mathuna, lonan, seain, tighernan, o faolain,
      o cuilinn, tir na nog); importing twice adds zero entries.
      — verified 2026-12-11 in the browser: 9 rows, "9 added, 17 titles
      ignored" → second import "0 added, 24 titles ignored".
- [x] Adding an entry via the rail works (typed
      + spelling), with duplicate rejection and validation errors shown
      inline. — verified 2026-12-11: blank spelling → inline error; duplicate
      (aine→Áine) → "An entry for \"aine\" already exists (→ Áine).
- [x] Removing an entry via the rail
      requires an exact-consequence confirmation before anything is deleted.
      — verified 2026-12-11: dialog shows the full consequence text
      ("Typing \"qa test word\" will no longer be autocorrected."); cancel
      keeps the entry; accept deletes it and persists.
- [x] Unsaved-changes guard, Save, stale-mtime refusal, and mtime-guard
  refresh flow are unchanged — verified 2026-12-12 in the browser (unsaved
  guard cancel keeps the editor open with text preserved; accept discards
  and destroys the editor; Save reports "Saved — N words"; on a file changed
  on disk, Save refuses with 409 + "Reload from disk" button; click Reload →
  fresh body replaces edits, unsaved edits replaced, notice shown).
- [x] `npm test` — 61/61 pass; `node --check` clean on web/app.js, web/editor.js, web/dictionary.js; `web/bundle.js` rebuilt (923.7kb) — 2026-12-11.

## Owner review gates

- [x] The owner reviews the editor autocorrect behavior and the rail
      dictionary section — 2026-12-11, owner: "Autocorrect works great"
      (editor autocorrect behavior confirmed); rail marked done for now,
      provisional — rail add/remove/import will move to a right-click menu
      and a separate right-hand rail in a later ticket (owner's note,
      2026-12-11). The eventual re-do of the rail representation must
      re-verify this box.
- [x] The seed rule (parts for persons, full entry for places) matches the
      owner's intent — 2026-12-11, owner: "It works just the way I would
      have hoped". — see the seeding worked example in `archive/specs/SPEC_dictionary.md`.

## Out of scope (verified NOT touched)

- No server/API changes. No vault writes. No fuzzy matching, typo
  tolerance, plural rules, or case preservation. Paste does not trigger
  (see TICKET-dictionary-paste.md). No autocorrect outside the editor body
  (synopsis/status fields, note view, compile view). Entries are never
  auto-deleted.
