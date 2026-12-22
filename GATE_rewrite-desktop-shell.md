# Gate: Rewrite — replace the Electron shell with Tauri

Companion to `TICKET-rewrite-desktop-shell.md`. Branch: `rewrite/desktop-shell`.
The builder does not check the Review or Owner boxes.

## Prerequisite

- [ ] Owner chooses O1 (Tauri + bundled Node sidecar), O2 (Tauri + system
      Node), or O3 (port the server to Rust). O1 is the recommendation.
- [ ] Step 1 spike: measured hand-assembled bundle size recorded below
      (O1 only; abort if uncompressed size exceeds 120 MB).

## Behavior acceptance tests

- [ ] A-RW.1 `cargo test` passes; Rust port covers A-EW.1–A-EW.3.
- [ ] A-RW.2 `npm run check` is green; former A-EW.4–A-EW.6 pass under
      the new test file; no existing expectation changed.
- [ ] A-RW.3 Sidecar lifecycle on a `/tmp` fixture: launch → `/api/version`
      200 on 4600 → quit → port 4600 refuses connections.
- [ ] A-RW.4 Port in use: error dialog naming 4600; app exits without serving.
- [ ] A-RW.5 Second launch focuses the first window; one process owns 4600.
- [ ] A-RW.6 Navigation: external http/https opens in the default browser;
      `file:` navigation denied.
- [ ] A-RW.7 Stay/Leave: closing with unsaved text shows the dialog; Stay
      keeps window and text; Leave closes.
- [ ] A-RW.8 Use: fixture project opens, scene edit saves to disk, theme
      and dictionary entry survive a relaunch.
- [ ] A-RW.9 Size: macOS uncompressed `.app` is at least 50% smaller than
      the 263 MB Electron baseline. Measured: ____ MB (O2 target: ≤ 25 MB).
- [ ] A-RW.10 Packaging: macOS `dir` exits 0; native-host Windows NSIS
      installer and Linux AppImage + deb build and launch.
- [ ] A-RW.11 No Electron remains: no `electron`/`electron-builder` in
      `package.json`, no `electron/` directory.
- [ ] A-RW.12 Docs updated: `ARCHITECTURE.md`, `CLAUDE.md`, `README.md`,
      `CHANGELOG.md`.

## Review (rsh, before merge)

Run every check on a `/tmp` fixture project (`node scripts/qa-server.js`
copy), never the real vault.

- [ ] `npm run check` and `cargo test` re-run on the branch by the reviewer.
- [ ] Packaged app starts from the installed location, shows the project
      picker, and `curl http://127.0.0.1:4600/api/version` returns 200.
- [ ] Open the fixture project, edit a scene, save; the file on disk holds
      the new text.
- [ ] Settings persist: set a theme and add a dictionary entry, quit,
      reopen; both are still set.
- [ ] Close with unsaved text: the Stay / Leave dialog appears. Stay keeps
      the window and the text. Leave closes the window.
- [ ] Quit: after the app quits, `curl http://127.0.0.1:4600/` fails to
      connect (the sidecar stopped).
- [ ] Second launch: a second launch focuses the first window; only one
      app process owns port 4600.
- [ ] Port in use: with another process on 4600, the app shows the error
      box and quits.
- [ ] Export: the manuscript export saves a file through the browser
      download.
- [ ] `:4599` and the QA server still start and serve while the app runs.
- [ ] Artifact size recorded against the 263 MB Electron baseline.

## Owner review

- [ ] Owner: the app opens the real project and normal use (edit, save,
      reorder, snapshot) works on macOS.
- [ ] Owner: the first-launch state after the rewrite is acceptable
      (fresh profile: default theme, no recent projects; dictionary loads
      from the project).
- [ ] Owner: the unsigned build's Gatekeeper / SmartScreen warning is
      acceptable.
- [ ] Owner: the new release size is acceptable.

## Evidence

Baseline (2026-12-22, `main` at `14c955d`, v0.6.2): `dist/mac-arm64/Story
Studio.app` 263 MB; Electron Framework 250 MB; `Resources/app` 5.0 MB.
`npm run check` 475/475 on `rewrite/desktop-shell` before any change.
