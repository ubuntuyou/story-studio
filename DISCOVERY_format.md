# Discovery — format.js

Living notes on the gotchas and invariants of the pure text logic for the
right-click text menu. Update when a gotcha appears.

## Invariants

- **Pure module.** No DOM, no `fs`, no network. `web/editor.js` exposes
  `getSelectionInfo()` / `wrapSelection()` and owns the CodeMirror view;
  `web/app.js` owns the popover. `format.js` holds the two behaviours that
  need no view: `toggleWrap` (wrap/unwrap) and `tokenAt` (the dictionary
  target word), plus `isWrapped` (the raw-edge unwrap rule, exported as a
  boolean for the menu's ✓ marker).
- **Selection text is displayed raw; unwrap only when strictly wrapped.**
  `toggleWrap` returns the inner text only when the selection is exactly
  wrapped (`startsWith(open) && endsWith(close)` and non-empty inner
  content). A pathological selection like `****` (wrapped, empty inner) is
  never silently destroyed — it wraps instead.
- **One source of truth for the raw-edge rule.** `isWrapped` is exactly the
  same predicate as the branch inside `toggleWrap`. The menu's ✓ marker and
  the unwrap behaviour must never drift apart — do not hand-roll a second
  check for the marker.
- **Raw-edge semantics (D3).** A selection wrapped in a *different* marker
  (e.g. `**bold**`) is not parsed; toggling another marker over it removes
  the outer pair exactly as it appears and inserts the new one. Nested
  markup is not understood — do not add a parser.
- **`tokenAt` uses the character at `offset`.** The caret is an insertion
  point, so `offset` is the position between chars; the char at `offset` is
  the char to the RIGHT of the caret. On a boundary caret (char at `offset`
  is not a token char) it returns the token to the LEFT — the word the
  owner just typed. No token to the left → the first token to the right.

## Gotchas

- **`tokenAt` empty-string edge.** An empty `lineText` (e.g. caret on an
  empty line) returns null for any offset — `isToken(offset)` is false
  (offset >= length), the left-token branch is false, and the right-token
  loop finds no token. Callers must handle null (menu shows an empty
  Add prompt label, not a match).
- **Boundary caret vs. "char under caret".** The naive reading ("the char
  under the caret") is wrong for an insertion-point caret — the char under
  the caret is the char to the right. The caret-between-chars / token-to-
  the-left rule is deliberate (spec D6) and is also what makes a
  never-selected Add flow target the word just typed.
- **`isWrapped` unwrap is symmetric with `toggleWrap`.** Both return
  `inner.length >= 1`. If you change the unwrap rule in one place, change
  the other — the menu's ✓ marker reads `isWrapped` and the wrap uses
  `toggleWrap` on the same selection, so the marker and the mutation must
  agree.
- **Selection text is trimmed/whitespace-collapsed by the caller**, not by
  this module. `format.js` never trims — the editor does (in
  `getSelectionInfo`). Do not add trimming here; it would mask the
  raw-edge rule.
- **Unicode-letter matching.** `TOKEN_CHAR` is `/[\p{L}\p{N}]/u` — same
  class as the autocorrect key handler. Do not simplify to `[\w]` — it
  drops diacritics/letters outside ASCII.
