/**
 * format.js — text logic for the right-click text menu.
 *
 * Pure module: no DOM, no fs, no network. The editor owns the CodeMirror
 * view and exposes getSelectionInfo()/wrapSelection(); the shell (app.js)
 * owns the popover. This module holds the two behaviours that need no view:
 *
 *  - toggleWrap(text, open, close) — wrap or unwrap the exact marker pair.
 *      Returns { text, innerStart, innerEnd }: `text` is the new source, and
 *      innerStart/innerEnd are the offsets of the inner (unmarked) content
 *      within it — the editor re-selects that range after the dispatch.
 *      Unwrap only when the text is strictly wrapped (content non-empty),
 *      so a pathological selection like "****" is never silently destroyed.
 *
 *  - tokenAt(lineText, offset) — the token for the dictionary target word.
 *      The caret is an insertion point, so `offset` is the position between
 *      chars; the character at `offset` is the char to the RIGHT of the
 *      caret. Returns the maximal run of Unicode letter/number characters
 *      containing the caret; on a boundary caret the token to the LEFT; no
 *      token to the left → the first token to the right; no token on the
 *      line → null.
 */

const TOKEN_CHAR = /[\p{L}\p{N}]/u;

export function toggleWrap(text, open, close) {
  const wrapped = text.startsWith(open) && text.endsWith(close);
  const inner = wrapped ? text.slice(open.length, text.length - close.length) : '';
  if (wrapped && inner.length >= 1) {
    return { text: inner, innerStart: 0, innerEnd: inner.length };
  }
  const newText = open + text + close;
  return { text: newText, innerStart: open.length, innerEnd: open.length + text.length };
}

/**
 * The raw-edge unwrap rule, exported as a boolean for the menu's ✓ marker:
 * the text is wrapped in exactly this pair (outer literal pair, non-empty
 * inner content). Same rule as toggleWrap — one source of truth.
 */
export function isWrapped(text, open, close) {
  if (!text.startsWith(open) || !text.endsWith(close)) return false;
  const inner = text.slice(open.length, text.length - close.length);
  return inner.length >= 1;
}

export function tokenAt(lineText, offset) {
  const isToken = (i) => i >= 0 && i < lineText.length && TOKEN_CHAR.test(lineText[i]);

  // Token containing the caret (char to the right is a token char).
  if (isToken(offset)) {
    let start = offset, end = offset;
    while (isToken(start - 1)) start--;
    while (isToken(end + 1)) end++;
    return lineText.slice(start, end + 1);
  }

  // Boundary caret — the word the owner just typed is to the left.
  if (isToken(offset - 1)) {
    let start = offset - 1;
    while (isToken(start - 1)) start--;
    return lineText.slice(start, offset);
  }

  // Nothing to the left — the first token to the right.
  for (let i = offset; i < lineText.length; i++) {
    if (isToken(i)) {
      let end = i;
      while (isToken(end + 1)) end++;
      return lineText.slice(i, end + 1);
    }
  }
  return null;
}
