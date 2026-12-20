# Gate: Windows and Linux native apps (Electron, no Proton)

Companion to `TICKET-windows-linux.md`. Branch: `ticket/windows-linux`.
The build is done when every Behavior and Tests box is verified. The builder does not
check the Review or Owner boxes.

## Prerequisite

- [x] Owner chooses O1 (GitHub Actions matrix, needs a git remote) or O2
      (native Windows and Linux hosts). O3 (Mac cross-build only) is not accepted.

## Behavior acceptance tests

- [x] A-WL.1 `VAULT` unset: `GET /api/config` returns `defaultLocation`
      under `os.homedir()` (`<HOME>/Obsidian/My Vault`).
- [x] A-WL.2 `VAULT` set: `GET /api/config` returns the `VAULT` path exactly.
- [ ] A-WL.5 Windows build exits 0; `win-unpacked/Story Studio.exe` and a
      `Story Studio Setup *.exe` installer exist.
- [ ] A-WL.6 Linux build exits 0; `*.AppImage` and `*.deb` exist.
- [ ] A-WL.7 Windows QA: picker, `/api/version` 200, fixture edit saves,
      Stay/Leave, port 4600 closes on quit.
- [ ] A-WL.8 Linux QA: same checks from the `AppImage`; `deb` installs.

## Tests / structure

- [x] A-WL.3 `npm run check` is green; no existing expectation changed except
      the `win32` skip of the chmod-000 test.
- [x] A-WL.4 macOS `app:build` still exits 0; `codesign --verify --deep` passes.
- [x] A-WL.9 `devDependencies` only; no `proton`/`wine` in scripts, config, or
      workflows; no `fs` import in `electron/*.js`.
- [x] A-WL.10 Docs updated: `ARCHITECTURE.md`, `CLAUDE.md`, `README.md`,
      `CHANGELOG.md`.
O1 was not chosen, so no workflow box applies.
- [ ] Under O2: native-host build logs are recorded with the gate evidence.

## Review (rsh, before merge)

Run every check on a `/tmp` fixture project (`node scripts/qa-server.js` copy),
never the real vault.

- [x] `npm run check` re-run on the branch by the reviewer.
- [ ] Windows: the installer installs and the app starts from the Start menu,
      shows the project picker, and `curl http://127.0.0.1:4600/api/version`
      returns 200.
- [ ] Linux: the `AppImage` starts and the `deb` installs; same picker and
      `/api/version` checks.
- [ ] Use: open the fixture project, edit a scene, save; the file on disk
      holds the new text.
- [ ] Settings persist: set a theme and add a dictionary entry, quit, reopen;
      both are still set.
- [ ] Close with unsaved text: the `Stay` / `Leave` dialog appears. `Stay`
      keeps the window and the text. `Leave` closes the window.
- [ ] Quit: after the app quits, `curl http://127.0.0.1:4600/` fails to
      connect (the server stopped).
- [ ] Second launch: a second launch focuses the first window; only one app
      process owns port 4600.
- [ ] Port in use: with another process on 4600, the app shows the error box
      and quits.
- [ ] Export: the manuscript export saves a file through the save dialog.
- [ ] `:4599` and the QA server still start and serve while the app runs.
- [x] macOS: the existing `app:build` artifact still verifies (A-WL.4).

## Owner review

- [ ] Owner: the app opens the real project on Windows and Linux, and normal
      use (edit, save, reorder, snapshot) works.
- [ ] Owner: the first-launch state is acceptable on each platform (default
      theme, no recent projects; dictionary loads from the project; default
      location is `%USERPROFILE%\Obsidian\My Vault` on Windows).
- [ ] Owner: the unsigned Windows build's SmartScreen warning is acceptable.

## Review notes (rsh, 2026-12-20)

- Fixed: the build scripts used `--arch=x64`. electron-builder rejects that
  flag. The scripts now use `--x64`.
- Fixed: the `deb` target threw without a maintainer and a homepage.
  `package.json` now holds placeholder values for both.
- Fixed: the `win32` skip in the chmod-000 test did not return, so the test
  body still ran on Windows.
- Evidence on the Mac only: `npm run check` 432/432; the macOS build to a
  temp folder exits 0 and `codesign --verify --deep` exits 0; a Mac
  cross-build of the `deb` exits 0. The cross-build is a smoke look, not
  proof for A-WL.6.
- Open risk for A-WL.7: on Windows, `path.relative` returns backslash paths
  for character notes and the link index (`server/project.js`,
  `server/vault.js`). The frontend splits paths on `/`. Check character rows,
  wikilinks, and the continuity index in the Windows QA.

