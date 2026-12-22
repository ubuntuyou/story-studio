# Gate: Dictionary paste — pasted text triggers the dictionary autocorrect

Companion to `TICKET-dictionary-paste.md` (APPROVED 2026-12-19 — owner approved the
tightened spec, including standalone fragment evaluation and multi-line fallback
to default insertion). The build is done when every box is checked. The agent
verifies behavior with tests and a browser pass against a temp fixture (never
the real vault); the owner marks the experience gates.

Scope: frontend only (`web/dictionary.js` pure correction function + `web/editor.js`
paste handler). No server, vault, or `app.js` changes; no new dependency.

## Behavior acceptance tests

- [x] Paste of a bare trigger word corrects to its spelling (`aine` → `Áine`).
- [x] Paste of multiple trigger words corrects each independently, in one transaction (one undo step).
- [x] Punctuation-bearing pastes stay intact (`aine...` → `Áine...`); `aine's` → `Áine's`.
- [x] Mid-token text is not corrected (`ainex`, `xaine`).
- [x] Surrounding (pre-caret) text is unchanged; paste over a selection replaces the selection and corrects the fragment in one transaction.
- [x] Correction is skipped when the Autocorrect toggle is off.
- [x] Pasted text that is already correct leaves nothing changed (no correction dispatch).
- [x] Multi-line paste inserts uncorrected via default behavior.
- [x] Multi-word trigger pastes as one unit (`tir na nog` → `Tír na nÓg`).
- [x] No correction for text pasted outside the editor (rail inputs, frontmatter, note view, compile view).

## Tests / QA

- [x] Pure correction function unit-tested in `test/dictionary.test.js` (bare, multiple, multi-word, punctuation, mid-token, already-correct).
- [x] Browser pass light + dark on a temp fixture (never the real vault): bare, multiple, punctuation, toggle-off, selection, multi-line cases; one undo step per paste; 0 console errors from this feature.
- [x] `npm run check` green; existing dictionary/editor behavior unchanged (typing autocorrect still fires on boundary keys).

## Owner review

- [x] Owner: paste-correction behavior acceptable in live use against a temp fixture (single undo step, toggle respected, surrounding text untouched). Signed off 2026-12-19 — owner reviewed autocorrect on paste and confirmed it works as expected.
