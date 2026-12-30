/**
 * field-autocorrect.js — dictionary autocorrect for plain text fields
 * (synopsis, timeline notes, snapshot note). The main editor has its own
 * CodeMirror path in editor.js; both use the engine in dictionary.js.
 *
 * A boundary character corrects the word before the caret, as in the editor.
 * These fields are short and often end with a name, so Enter, Cmd/Ctrl+S, and
 * leaving the field also correct the last word, but only after the user typed.
 */
import { createDictionary, matchAt, correctPastedText } from './dictionary.js';

const TOKEN_CHAR = /[\p{L}\p{N}]/u;

/** The correction for the word that ends exactly at `caret`, or null. */
export function fieldMatch(index, value, caret) {
  if (caret < value.length && TOKEN_CHAR.test(value[caret])) return null; // inside a word
  const lineStart = value.lastIndexOf('\n', caret - 1) + 1;
  const match = matchAt(index, value.slice(lineStart, caret), caret - lineStart);
  if (!match || lineStart + match.end !== caret) return null;
  return { start: lineStart + match.start, end: caret, spelling: match.spelling };
}

/**
 * Attach autocorrect to an input or textarea. Call it before the field's own
 * keydown listener is added, so that a submit on Enter reads the corrected text.
 * Returns `{ correct(text) }` for a field that handles paste itself.
 */
export function attachFieldAutocorrect(field, { getDictionary, isEnabled }) {
  let typed = false; // typed since the last correction or undo
  const index = () => createDictionary(getDictionary()).index;
  const correct = (text) => (isEnabled() ? correctPastedText(index(), text) : text);

  function replace(start, end, text, keepUndo) {
    if (field.maxLength >= 0 && field.value.length - (end - start) + text.length > field.maxLength) return false;
    if (keepUndo) {
      // execCommand is the only way to edit a plain field and keep native undo.
      field.setSelectionRange(start, end);
      if (document.execCommand('insertText', false, text)) return true;
    }
    field.setRangeText(text, start, end, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  function correctAtCaret(keepUndo) {
    if (field.readOnly || !isEnabled() || field.selectionStart !== field.selectionEnd) return;
    const match = fieldMatch(index(), field.value, field.selectionStart);
    if (match) replace(match.start, match.end, match.spelling, keepUndo);
  }

  function finish(keepUndo) {
    if (typed) correctAtCaret(keepUndo);
    typed = false;
  }

  field.addEventListener('input', (e) => { typed = !String(e.inputType ?? '').startsWith('history'); });
  field.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Enter' || (mod && e.key.toLowerCase() === 's')) { finish(true); return; }
    if (mod || e.altKey || e.key.length !== 1 || TOKEN_CHAR.test(e.key)) return;
    correctAtCaret(true); // the browser then inserts the boundary character
  });
  field.addEventListener('blur', () => finish(false));
  field.addEventListener('paste', (e) => {
    if (e.defaultPrevented || field.readOnly) return;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text || /[\r\n]/.test(text)) return;
    const fixed = correct(text);
    if (fixed !== text && replace(field.selectionStart, field.selectionEnd, fixed, true)) e.preventDefault();
  });

  return { correct };
}
