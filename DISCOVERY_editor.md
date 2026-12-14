# Discovery — editor.js

Living notes on the gotchas and invariants of the CodeMirror shell that
hosts dictionary autocorrect.

## Invariants

- **Thin shell.** `initEditor(container, options)` owns nothing but the
  CodeMirror instance. Dictionary state lives outside it and is read via the
  `getDictionary()` getter (and firing via the `isEnabled()` getter) — the
  editor never re-inits or re-reads storage; a plain object from app.js is
  always enough.
- **Firing is a pure function of the text.** On every boundary-character
  keydown (Space, Enter, any non-letter/number key), the handler computes
  the current caret position, slices the line up to it, runs
  `createDictionary(getDictionary())` + `matchAt(index, lineText, caret -
  line.from)`, and if a match exists, replaces exactly the matched range
  with `spelling + key` (or `spelling + '\n'` for Enter) — one transaction,
  one undo step. No "correction in progress" state.
- **No-op guard.** When the raw matched text already equals the spelling,
  nothing happens (engine-side D8) — the handler returns the default event
  and the browser inserts the boundary character normally.
- **Everything else is untouched.** Modifier keys (ctrl/meta/alt), IME
  composition (isComposing / keyCode 229), non-single-char keys return
  `false` immediately so keymaps (history, selection) and the browser
  behave normally.

## Gotchas

- **`EditorView.domEventHandlers` handler signature is `(event, view)` —
  NOT `(view, event)`.** `bindHandler` wraps and calls
  `handler.call(plugin, event, view)`. A `(view, event)` signature silently
  misreads both arguments — `event.key` becomes undefined, the handler never
  fires, and no error is raised (this was the real T2 bug). Keep the call
  order right: `keydown: (event, view) => { ... tryAutocorrect(view, event) }`.
- **Ordering:** the autocorrect handler must win over the default `keymap`.
  The `keymap` facet binds Enter via the default `handleKeyEvents` path
  (Prec.default), so the domEventHandlers extension is wrapped in
  `Prec.highest(...)`. First handler to return true wins; do not re-order.
- **`Enter` is special:** the browser's default `Enter` behavior (insert a
  new line + indent) would double-insert after the correction, and the
  default keymap would also run. The handler swallows Enter when it
  matches (returns true after a dispatch of `spelling + '\n'`).
- **The bundle is gitignored** — rebuild with `npm run build` whenever
  `web/editor.js` changes; `web/app.js` loads the bundle directly.
- **No React in this codebase** (build is esbuild over plain JS).
