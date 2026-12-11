/**
 * editor.js — the editor bundle entry.
 *
 * Bundled by esbuild into web/bundle.js (npm run build). Plain ES module.
 * Exposes initEditor(container, { initialBody, onChange }) → editor control.
 */
import { EditorView, keymap } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { history, defaultKeymap, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';

export function initEditor(container, { initialBody = '', onChange } = {}) {
  const updateListener = EditorView.updateListener.of((update) => {
    if (update.docChanged && onChange) onChange(update.state.doc.toString());
  });

  const doc = initialBody;
  const state = EditorState.create({
    doc,
    extensions: [
      markdown(),
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.lineWrapping,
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

  return {
    getValue: () => view.state.doc.toString(),
    setValue: (v) => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
    },
    focus: () => view.focus(),
    destroy: () => {
      view.destroy();
    },
  };
}
