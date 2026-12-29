/**
 * editor.js — the editor bundle entry.
 *
 * Bundled by esbuild into web/bundle.js (npm run build). Plain ES module.
 * Exposes initEditor(container, { initialBody, onChange, getDictionary, isEnabled }) → editor control.
 *
 * The editor is a thin shell: it never owns dictionary state. The rail (app.js)
 * owns the entries and owns the toggle; both are live getters, re-read on every
 * boundary key — no editor rebuild on change; no owner of the right-click
 * menu — app.js exposes selection info and wraps actions. The actual matching
 * lives in dictionary.js (pure); the formatting/token logic lives in
 * format.js (pure). See archive/specs/SPEC_dictionary.md T2 and archive/specs/SPEC_right-click-menu.md T1.
 */
import { EditorView, keymap } from '@codemirror/view';
import { EditorState, Prec } from '@codemirror/state';
import { history, defaultKeymap, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { createDictionary, matchAt, correctPastedText } from './dictionary.js';
import { tokenAt, toggleWrap } from './format.js';

/** A boundary character is any single char that is not a Unicode letter or number. */
const IS_TOKEN_CHAR = /[\p{L}\p{N}]/u;

export function initEditor(container, { initialBody = '', onChange, getDictionary, isEnabled } = {}) {
  const readEntries = typeof getDictionary === 'function' ? getDictionary : () => [];
  const enabled = typeof isEnabled === 'function' ? isEnabled : () => true;

  const updateListener = EditorView.updateListener.of((update) => {
    if (update.docChanged && onChange) onChange(update.state.doc.toString());
  });

  /**
   * Boundary-character firing (SPEC D6). On Space/Enter/any other boundary
   * character, when the toolbar toggle is on, replace [start, caret) with the
   * canonical spelling and insert the boundary character — one transaction,
   * one undo step, cursor after the inserted text. Modifier-key, arrow,
   * composition and non-text keys return `false` (default behavior).
   *
   * Prec.highest so the keymap's own Enter binding (and everything else)
   * never steals the event away from the firing logic.
   */
  const autocorrectHandler = Prec.highest(EditorView.domEventHandlers({
    keydown: (event, view) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return false;
      if (event.isComposing || event.keyCode === 229) return false;
      return enabled() ? tryAutocorrect(view, event) : false;
    },
  }));

  /**
   * Paste autocorrect (TICKET-dictionary-paste). The fragment is evaluated
   * standalone via correctPastedText; when the toggle is on and the
   * correction differs, the selection is replaced in one dispatch (one
   * undo step, caret after the inserted text). Empty, missing, or
   * multi-line pastes return `false` so CodeMirror's default insertion
   * runs. Only `text/plain` is read — never the document around the
   * caret.
   */
  const pasteHandler = Prec.highest(EditorView.domEventHandlers({
    paste: (event, view) => {
      if (!enabled()) return false;
      const text = event.clipboardData?.getData?.('text/plain');
      if (!text || /[\r\n]/.test(text)) return false;
      const { index } = createDictionary(readEntries());
      const corrected = correctPastedText(index, text);
      if (corrected === text) return false;
      const from = Math.min(view.state.selection.main.from, view.state.selection.main.to);
      const to = Math.max(view.state.selection.main.from, view.state.selection.main.to);
      view.dispatch({
        changes: { from, to, insert: corrected },
        selection: { anchor: from + corrected.length },
      });
      return true; // handled — corrected text already inserted
    },
  }));

  function tryAutocorrect(view, event) {
    const key = event.key;
    const isEnter = key === 'Enter';
    if (!isEnter && (typeof key !== 'string' || key.length !== 1 || IS_TOKEN_CHAR.test(key))) {
      return false;
    }

    const caret = view.state.selection.main.head;
    const line = view.state.doc.lineAt(caret);
    const { index } = createDictionary(readEntries());
    const match = matchAt(index, line.text, caret - line.from);
    if (!match) return false;

    const insert = isEnter ? match.spelling + '\n' : match.spelling + key;
    const from = line.from + match.start;
    view.dispatch({
      changes: { from, to: caret, insert },
      selection: { anchor: from + insert.length },
    });
    return true; // handled — the boundary character is already inserted
  }

  const state = EditorState.create({
    doc: initialBody,
    extensions: [
      markdown(),
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.lineWrapping,
      autocorrectHandler,
      pasteHandler,
      updateListener,
      EditorView.theme({
        '&': { height: '100%', outline: 'none' },
        '.cm-content': { caretColor: 'var(--accent)' },
      }),
    ],
  });

  container.innerHTML = '';
  const view = new EditorView({ state, parent: container });
  view.focus();

  /**
   * Selection info for the right-click menu (archive/specs/SPEC_right-click-menu.md D6):
   * the selection state plus the target word — the selected text (trimmed,
   * whitespace collapsed) when there is one, else the token under/left of
   * the caret.
   */
  function getSelectionInfo() {
    const sel = view.state.selection.main;
    const collapsed = sel.empty;
    const from = Math.min(sel.from, sel.to);
    const to = Math.max(sel.from, sel.to); // selection is never reversed in CodeMirror
    const text = view.state.doc.sliceString(from, to);
    const trimmed = text.trim().replace(/\s+/g, ' ');
    let word = null;
    if (trimmed) {
      word = trimmed;
    } else {
      const caret = sel.head;
      const line = view.state.doc.lineAt(caret);
      word = tokenAt(line.text, caret - line.from);
    }
    return { collapsed, text, word };
  }

  /**
   * Wrap the current selection in the exact marker pair — one dispatch,
   * one undo step. No-op when the selection is collapsed; the markers are
   * inserted/removed per format.js#toggleWrap. The inner text is
   * re-selected after the wrap. No key event is dispatched (D5), so the
   * autocorrect handler never fires.
   */
  function wrapSelection(open, close) {
    const sel = view.state.selection.main;
    if (sel.empty) return;
    const from = sel.from;
    const to = sel.to;
    const text = view.state.doc.sliceString(from, to);
    const result = toggleWrap(text, open, close);
    view.dispatch({
      changes: { from, to, insert: result.text },
      selection: { anchor: from + result.innerStart, head: from + result.innerEnd },
    });
  }

  /**
   * Standard clipboard operations for the right-click menu. Copy writes
   * the selection via the Clipboard API; cut copies then deletes it in
   * one dispatch (one undo step, dirty via the update listener); paste
   * inserts the clipboard text at the selection in one dispatch, applying
   * the same single-line autocorrect correction as the native paste
   * handler (multi-line pastes insert raw, as there). All return a
   * promise of whether anything happened; failures resolve false.
   */
  async function copySelection() {
    const sel = view.state.selection.main;
    if (sel.empty) return false;
    try {
      await navigator.clipboard.writeText(view.state.doc.sliceString(sel.from, sel.to));
      return true;
    } catch {
      return false;
    }
  }

  async function cutSelection() {
    const sel = view.state.selection.main;
    if (sel.empty) return false;
    if (!(await copySelection())) return false;
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: '' } });
    return true;
  }

  async function pasteFromClipboard() {
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return false;
    }
    if (!text) return false;
    const insert = /[\r\n]/.test(text)
      ? text
      : correctPastedText(createDictionary(readEntries()).index, text);
    const sel = view.state.selection.main;
    const from = Math.min(sel.from, sel.to);
    const to = Math.max(sel.from, sel.to);
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
    });
    return true;
  }

  return {
    getValue: () => view.state.doc.toString(),
    setValue: (v) => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
    },
    focus: () => view.focus(),
    destroy: () => {
      view.destroy();
    },
    getSelectionInfo,
    wrapSelection,
    copySelection,
    cutSelection,
    pasteFromClipboard,
  };
}
