# Gate: Electron wrapper — Story Studio as a macOS app

Companion to `TICKET-electron-wrapper.md`. Branch: `ticket/electron-wrapper`.
The build is done when every Behavior and Tests box is verified. The builder does not
check the Review or Owner boxes.

## Behavior acceptance tests

- [x] A-EW.1 `isAppUrl` accepts the app origin.
- [x] A-EW.2 `isAppUrl` rejects `localhost`, another port, `https`, a look-alike host, `file:`, `''`, `null`.
- [x] A-EW.3 `navigationAction` returns `allow` / `external` / `deny` as the ticket lists.
- [x] A-EW.4 `startServer({ port: 0 })` resolves; `GET /api/version` returns 200.
- [x] A-EW.5 A second `startServer` on the same port rejects with `EADDRINUSE`.
- [x] A-EW.6 Importing `server/index.js` starts no server.

## Tests / structure

- [x] A-EW.7 `npm run check` is green; no existing expectation changed.
- [x] A-EW.8 No `fs` import in `electron/*.js`.
- [x] A-EW.9 `npm run app:build` exits 0; `dist/mac-arm64/Story Studio.app` exists.
- [x] A-EW.10 `codesign --verify --deep` on the `.app` exits 0.
- [x] `electron` and `electron-builder` are in `devDependencies` only; `dependencies` is unchanged.
- [x] `dist/` is in `.gitignore`; `git status` shows no build output.
- [x] Docs updated: `ARCHITECTURE.md`, `CLAUDE.md`, `README.md`, `CHANGELOG.md`.

## Review (rsh, before merge)

Run every check on a `/tmp` fixture project (`node scripts/qa-server.js` copy), never the real vault.

- [x] `npm run check` re-run on the branch by the reviewer.
- [x] Open: the built `.app` starts from Finder (`open`), shows the project picker, and
      `curl http://127.0.0.1:4600/api/version` returns 200.
- [x] Use: open the fixture project, edit a scene, save; the file on disk holds the new text.
- [x] Settings persist: set a theme and add a dictionary entry, quit, reopen; both are still set.
- [x] Close with unsaved text: the `Stay` / `Leave` dialog appears. `Stay` keeps the window
      and the text. `Leave` closes the window.
- [x] Close with no unsaved text: the window closes with no dialog.
- [x] Quit: after the app quits, `curl http://127.0.0.1:4600/` fails to connect (the server stopped).
- [x] Second launch: a second `open` focuses the first window; only one app process owns port 4600.
- [x] Port in use: with another process on 4600, the app shows the error box and quits.
- [x] Export: the manuscript export saves a file through the save dialog.
- [x] `:4599` and the QA server still start and serve while the app runs.

## Owner review

- [x] Owner: the app opens the real project, and normal use (edit, save, reorder, snapshot) works.
- [x] Owner: the first-launch state in Notes N1 (default theme, no recent projects; dictionary loads from the project) is acceptable.
