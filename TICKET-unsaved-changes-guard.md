# TICKET: Stale dirty flag can swallow unsaved changes on a refused remove

Status: fixed — verified 2026-12-11 (browser QA against the temp fixture).
Scope: frontend only (`web/app.js`). No server, vault, or test-suite changes
required. Fixable in one focused session.

## Context

`web/app.js`, `confirmRemove()` (~line 591), the removal path for rail items.
Three pieces interact:

1. `state.dirty` — true while the editor holds unsaved changes.
2. The confirm dialog — its text says *"Your unsaved changes in the editor
   will be discarded."* (line 594), but the text is shown **before** the
   delete runs.
3. `state.dirty = false` — set unconditionally at line 598, before the delete
   is attempted.

The editor itself (`state.editor`, the CodeMirror instance) is not destroyed
on the delete-failure path — only `showView(view !== 'editor')` and
`renderEditor()` destroy it. So after a delete failure the editor keeps its
DOM and text, but the app is told it is clean.

## Problem

Two manifestations of the same root cause:

- **A. Refused delete.** User opens an item, types (dirty=true), clicks the
  item's remove button, confirms. The delete fails (stale-mtime even after
  the refresh+retry added 2026-12-11, a transient server error, or a
  `file-delete-failed`). The failure path shows the error and returns — the
  editor is never destroyed and `state.dirty` was already cleared at line
  598. The user now navigates (Escape, Alt+1/Alt+2/Alt+3, rail click, or a view-mode
  button): `confirmDiscardIfDirty()` sees `state.dirty === false`, returns
  true, `showView` destroys the editor — **the unsaved text is destroyed
  silently**.
- **B. Successful delete of a *different* item.** User opens item A
  (dirty=true) and removes item B. `openItem_` is false, so the editor for A
  is never destroyed. Line 598 still clears `state.dirty`. The user keeps
  their text on screen, navigates away, and the guard never fires —
  same silent discard, with no confirmation even promised.

## Expected behavior

- Unsaved text is only discarded when the user has explicitly confirmed and
  the discard actually happens (success path where the open item is the one
  being deleted — the editor is destroyed and the text is gone).
- In every other case the open editor keeps its text and the dirty flag is
  preserved, so the existing `confirmDiscardIfDirty()` guard fires at the
  next navigation and asks before discarding.

## Acceptance criteria

- [x] `state.dirty` is not cleared before the delete attempt.
- [x] Success path, deleted item is the open item: editor destroyed,
      `state.dirty = false` (user confirmed the discard; text is gone).
- [x] Success path, open item is a *different* item: editor stays open,
      dirty flag preserved, guard fires on next navigation.
- [x] Failure path (any reason — 409 stale-mtime after retry, 500, network
      error): editor stays open, text untouched, dirty flag preserved,
      guard fires on next navigation; status bar shows the error.
- [x] The mtime-guard refresh + one retry in `confirmRemove()`
      (2026-12-11) is unchanged in behavior — failure semantics from the
      server still surface to the user.
- [x] `node --check web/app.js` passes; `npm test` still 34/34.

## Verification (browser, temp fixture only — never the real vault)

Spin up the fixture server (`PORT=4599 VAULT=/tmp/studio-fixture`,
`node server/index.js`, `playwright-core` + cached Chromium, `--no-save`
install, scripts at repo root). Then:

1. **A.** Open a scene → type → click remove on the same scene → accept
   dialog → delete refused (e.g. simulate a stale manifest: rewrite the
   manifest on disk past the retry window, or stop the server between
   refresh and delete) → confirm the editor still shows the typed text,
   the status bar shows the error, and pressing Escape (or Alt+1) prompts
   "You have unsaved changes…".
2. **B.** Open an item (dirty) → remove a *different* item → accept dialog →
   verify the editor is still open with the text, and the guard prompts on
   next navigation.
3. **Success path.** Open an item (dirty) → delete it → accept dialog →
   editor is destroyed (corkboard shown), no guard prompt on next
   navigation (the discard was confirmed and happened).
4. Re-run the full add/remove round-trip from the v0.2 browser QA to
   confirm no regression in the happy path.

## Out of scope

- Changing the confirm dialog's wording ("Your unsaved changes…") — the
  dialog is honest about intent; only the state handling is wrong.
- Server-side changes — none required.
- `state.dirty` status-line polish — only if trivial and adjacent.

## Notes / gotchas

- `state.dirty = false` legitimately belongs in exactly these places:
  `renderEditor()` (line 283), `doSave()` success (line 408), the stale-
  button reload (line 436), the v0.1 navigation guard (line 247), and the
  delete success path where the open item is the one being removed.
- Do **not** rename or refactor; change the minimal lines that became wrong.
- Editor destroy ordering: `showView()` destroys the editor *before*
  `renderEditor()` of the next item — the dirty flag must be cleared inside
  the same confirm/delete flow, not left to `renderEditor` (which would
  leave a stale `true` with an already-destroyed editor and a lying guard).
