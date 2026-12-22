# TICKET: Pasted text triggers the dictionary autocorrect

Status: **built + verified 2026-12-19, owner signed off 2026-12-19** — owner approved the tightened spec
(including standalone fragment evaluation and multi-line fallback to default
insertion) and confirmed paste autocorrect works as expected. Companion gate: `GATE_dictionary-paste.md` (all checks green). Flagged by
the owner (2026-12-12) during the v0.3 dictionary approval.

Scope: frontend only (`web/dictionary.js` and/or `web/editor.js`). No server,
vault, or test-suite restructuring required.

## Context

The v0.3 firing model (archive/specs/SPEC_dictionary.md, D6) intercepts printable
boundary characters (Space, Enter, punctuation, brackets, quotes, emphasis
marks, apostrophes, hyphens — any non-letter/number) plus Enter. Typing
"aine" produces triggers at the boundary before the next word; pasting
"aine" produces no boundary key, so no match is detected and the word is
never corrected.

## Problem

- Paste `aine` (or `tir na nog`, or `aine's`) into the editor body — the text
  lands verbatim, uncorrected. This is a deliberate v0.3 boundary, documented
  in archive/specs/SPEC_dictionary.md; it is a real gap for a user who copy-pastes names
  into prose.

## Expected behavior

- Pasting `aine` → `Áine`. Pasting `tir na nog` → `Tír na nÓg`. Pasting a
  mixed string ("the one she trusts is aine") → only the trigger word is
  corrected; surrounding text and punctuation are preserved byte-for-byte.
- One undo step per paste (single transaction).
- Respects the Autocorrect toggle and the editor's current contents (paste
  at a caret with existing text — only the pasted fragment is corrected, no
  global pass).
- No correction for text pasted outside the editor (the rail inputs,
  frontmatter, note view, compile view).

## Matching rules (pinned)

The pasted fragment is evaluated **standalone** — the document text before
the caret is never consulted for boundary checks and is never modified.

- Scan the fragment left to right. At each caret position `p` (1..length),
  call the existing pure `matchAt(index, fragment, p)`; it returns the
  longest folded trigger that is a suffix ending at `p`, with the same
  left-boundary rule as typing (the raw character before the match, if any,
  must not be a Unicode letter or number).
- A match is accepted only if the raw character **after** the match (if any)
  is also not a Unicode letter or number. So `ainex` and `xaine` do not
  correct; `aine's` → `Áine's` and `aine...` → `Áine...` do.
- On an accepted match, replace `[start, end)` with the spelling and resume
  scanning at `end` — matches never overlap, and a multi-word trigger
  (`tir na nog`) is matched as one unit by `matchAt`.
- If the corrected fragment is identical to the pasted fragment, no
  correction dispatch happens; default insertion proceeds.
- Paste over a selection replaces the selection with the corrected fragment
  in the single dispatch; caret lands after the inserted text.
- Multi-line pastes (fragment contains `\n` or `\r`) are **not** corrected:
  the handler returns `false` and CodeMirror's default insertion runs.
  Single-paragraph case only.
- The handler reads `event.clipboardData.getData('text/plain')` only. No
  clipboard data or empty text → return `false` (default behavior).

## Implementation shape (pinned)

- Pure correction function in `web/dictionary.js` (e.g.
  `correctPastedText(index, text)` → corrected string), built on `matchAt`;
  no new fold/match logic. Unit-tested in `test/dictionary.test.js`.
- `web/editor.js` gains a `paste` handler beside the existing `keydown`
  handler (`Prec.highest`, `EditorView.domEventHandlers`): check
  `enabled()`, read `text/plain`, reject empty/multi-line, call the pure
  function, and dispatch once only when the result differs. No server,
  vault, or `app.js` changes — `getDictionary`/`isEnabled` getters already
  exist.

## Acceptance criteria

- [x] Paste of a bare trigger word corrects to its spelling.
- [x] Paste of multiple trigger words corrects each independently, in one
      transaction (one undo step).
- [x] Punctuation-bearing pastes stay intact ("aine..." → "Áine...").
- [x] Mid-token text is not corrected (`ainex`, `xaine`); `aine's` → `Áine's`.
- [x] Surrounding (pre-caret) text is unchanged; paste over a selection
      replaces the selection and corrects the fragment in one transaction.
- [x] Correction is skipped when the Autocorrect toggle is off.
- [x] Pasted text that is already correct leaves nothing changed (no
      correction dispatch).
- [x] Multi-line paste inserts uncorrected via default behavior.
- [x] Pure correction function unit-tested in `test/dictionary.test.js`
      (bare, multiple, multi-word, punctuation, mid-token, already-correct).
- [x] Browser-verified against a temp fixture (never the real vault).

## Out of scope

- Fuzzy matching (could apply to pasted text too, once it exists — separate
  ticket).
- Correcting text in rail inputs or note view.
- Multi-line paste across paragraphs — fix the single-paragraph case first.

## Notes / gotchas

- The v0.3 keydown handler pattern (`view.domEventHandlers` + preventDefault
  + single dispatch) is the template for the paste handler; the shape is
  pinned in "Implementation shape" above.
- The v0.3 engine is pure (`web/dictionary.js`); the paste path reuses
  `matchAt` rather than re-implementing match/fold logic.
