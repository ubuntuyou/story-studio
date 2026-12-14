# TICKET: Pasted text never triggers the dictionary autocorrect

Status: future — not scheduled. Flagged by the owner (2026-12-12) during the
v0.3 dictionary approval; tracked here so it survives the session.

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

## Acceptance criteria

- [ ] Paste of a bare trigger word corrects to its spelling.
- [ ] Paste of multiple trigger words corrects each independently, in one
      transaction (one undo step).
- [ ] Punctuation-bearing pastes stay intact ("aine..." → "Áine...").
- [ ] Surrounding (pre-caret) text is unchanged.
- [ ] Correction is skipped when the Autocorrect toggle is off.
- [ ] Pasted text that is already correct leaves nothing changed.
- [ ] Browser-verified against a temp fixture (never the real vault).

## Out of scope

- Fuzzy matching (could apply to pasted text too, once it exists — separate
  ticket).
- Correcting text in rail inputs or note view.
- Multi-line paste across paragraphs — fix the single-paragraph case first.

## Notes / gotchas

- The v0.3 keydown handler pattern (`view.domEventHandlers` + preventDefault
  + single dispatch) is the natural place for this — a paste path that
  corrects the incoming string before insertion. Exact shape is an
  implementation choice for the future session, not a spec-level decision.
- The v0.3 engine is pure (`web/dictionary.js`); the paste path reuses the
  same match/fold logic rather than re-implementing it.
