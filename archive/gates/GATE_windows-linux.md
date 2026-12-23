# Gate: Windows and Linux native apps (Electron, no Proton)

Status: **superseded by the Tauri shell in v0.7.0; archived on the owner's
instruction, 2026-12-22.** The three Owner boxes were never signed off. They stay
unchecked because they describe the Electron builds.

Companion to `archive/tickets/TICKET-windows-linux.md`. Branch: `ticket/windows-linux`.
The build is done when every Behavior and Tests box is verified. The builder does not
check the Review or Owner boxes.

## Prerequisite

- [x] Owner chooses O1 (GitHub Actions matrix, needs a git remote) or O2
      (native Windows and Linux hosts). O3 (Mac cross-build only) is not accepted.

## Behavior acceptance tests

- [x] A-WL.1 `VAULT` unset: `GET /api/config` returns `defaultLocation`
      under `os.homedir()` (`<HOME>/Obsidian/My Vault`).
- [x] A-WL.2 `VAULT` set: `GET /api/config` returns the `VAULT` path exactly.
- [x] A-WL.5 Windows build exits 0; `win-unpacked/Story Studio.exe` and a
      `Story Studio Setup *.exe` installer exist.
- [x] A-WL.6 Linux build exits 0; `*.AppImage` and `*.deb` exist.
- [x] A-WL.7 Windows QA: picker, `/api/version` 200, fixture edit saves,
      Stay/Leave, port 4600 closes on quit.
- [x] ~~A-WL.8 Linux QA: same checks from the `AppImage`; `deb` installs.~~
      Dropped by the owner 2026-12-20. The owner does not need the hands-on
      Linux run or the `deb` install. The scripted `AppImage` run passed
      (see Native-host results).

## Tests / structure

- [x] A-WL.3 `npm run check` is green; no existing expectation changed except
      the `win32` skip of the chmod-000 test.
- [x] A-WL.4 macOS `app:build` still exits 0; `codesign --verify --deep` passes.
- [x] A-WL.9 `devDependencies` only; no `proton`/`wine` in scripts, config, or
      workflows; no `fs` import in `electron/*.js`.
- [x] A-WL.10 Docs updated: `ARCHITECTURE.md`, `CLAUDE.md`, `README.md`,
      `CHANGELOG.md`.
O1 was not chosen, so no workflow box applies.
- [x] Under O2: native-host build logs are recorded with the gate evidence.
      (`docs/evidence/windows-linux/`)

## Review (rsh, before merge)

Run every check on a `/tmp` fixture project (`node scripts/qa-server.js` copy),
never the real vault.

- [x] `npm run check` re-run on the branch by the reviewer.
- [x] Windows: the installer installs and the app starts from the Start menu,
      shows the project picker, and `curl http://127.0.0.1:4600/api/version`
      returns 200.
- [x] ~~Linux: the `AppImage` starts and the `deb` installs; same picker and
      `/api/version` checks.~~ The `AppImage` part passed; the `deb` install
      was dropped by the owner 2026-12-20.
- [x] Use: open the fixture project, edit a scene, save; the file on disk
      holds the new text.
- [x] Settings persist: set a theme and add a dictionary entry, quit, reopen;
      both are still set.
- [x] Close with unsaved text: the `Stay` / `Leave` dialog appears. `Stay`
      keeps the window and the text. `Leave` closes the window.
- [x] Quit: after the app quits, `curl http://127.0.0.1:4600/` fails to
      connect (the server stopped).
- [x] Second launch: a second launch focuses the first window; only one app
      process owns port 4600.
- [x] Port in use: with another process on 4600, the app shows the error box
      and quits.
- [x] Export: the manuscript export saves a file through the save dialog.
- [x] `:4599` and the QA server still start and serve while the app runs.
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

## Native-host results (rsh, 2026-12-20)

Hosts: Windows 11 Pro x64 (Node 24) and Ubuntu 26.04 x64 under WSL2 on the
same machine (Node 24, WSLg display).

- Windows first run of `npm run check`: 75 of 432 tests failed. Two product
  defects caused most of them, and both are fixed on the branch:
  - `writeTextAtomic` called `fsync` on a read-only handle. Windows refuses
    that with `EPERM`, so every save failed.
  - Project-relative paths used `\` on Windows (characters, link index,
    snapshots, plot note, new scene and character paths). The manifest and
    the frontend use `/`. `relPath` in `server/vault.js` and `path.posix.join`
    now give `/` on every platform.
- Four tests built paths for POSIX only (`/tmp`, `path.join` in an expected
  relative path). They are platform-neutral now. Their expected values on
  macOS are unchanged. This is a second exception to A-WL.3, beside the
  `win32` skip.
- `npm run check` after the fixes: macOS 433/433; Windows 432 pass and 1
  skip (chmod-000); Linux 433/433.
- A-WL.5: `npm run app:build:win` exits 0; `dist/win-unpacked/Story Studio.exe`
  and `dist/Story Studio Setup 0.4.0.exe` exist.
- A-WL.6: `npm run app:build:linux` exits 0; `dist/Story Studio-0.4.0.AppImage`
  and `dist/story-studio_0.4.0_amd64.deb` exist.
- A-WL.7 and A-WL.8, partial. A script started the packaged app (the
  unpacked `.exe` on Windows, the `AppImage` on Linux) with a temp project:
  `/api/version` 200; the window loads `http://127.0.0.1:4600/#/projects`
  with no Node access in the page; create project, add scene, add and delete
  character, save (text on disk), stale save 409, and snapshot all pass;
  paths use `/`; a window close quits the app with exit 0 and port 4600
  stops serving.
- Not verified, so A-WL.7 and A-WL.8 stay open: the `Stay` / `Leave` dialog,
  an edit typed in the window, the NSIS installer run and Start menu entry,
  and the `deb` install (it needs root).
- The `AppImage` needs `libnss3` and `libasound2` on the host. The `deb`
  declares `libnss3` as a dependency.

## Picker fix after owner use (rsh, 2026-12-20)

The owner opened the Windows app and met a dead end: the default location
did not exist, `Up one level` was disabled, and the picker had no path field.

- `browseDir` now names the nearest existing parent of a missing folder, so
  `Up one level` works.
- The picker path is an editable field. Enter or `Go` browses to the typed
  path. On Windows, type `D:\` to change drives.
- A default location that does not exist starts in its nearest existing folder.
- Verified in the packaged Windows window: missing folder shows the error with
  `Up` enabled; `Up` lists the home folder; a typed path with `Go` lists `C:\`.
  Verified in headless Chrome on the Mac against a temp server with a missing
  default: the picker starts in the nearest existing folder with no error.
- Tests: macOS 434/434; Windows 433 pass and 1 skip. Not re-run on Linux.

- Owner report 2026-12-20: the new NSIS installer installed and the picker works.
  rsh then started the installed copy through the Start menu shortcut on the
  owner's desktop session: `/api/version` returns 200 (version 0.4.0).
- Owner report 2026-12-20, installed Windows copy: a typed edit saves; the
  `Stay` / `Leave` dialog appears and both buttons work; the theme and a
  dictionary entry survive a restart; a second launch focuses the first
  window; the export saves through the save dialog. With the rsh checks
  above (quit closes port 4600), A-WL.7 passes.
- The Review boxes for these checks stay open until the same checks pass on
  Linux (A-WL.8).
- Owner decision 2026-12-20: drop A-WL.8 and the `deb` install check.
- rsh 2026-12-20, macOS: with the app serving on 4600, `:4599` answers 200
  and the QA server starts, answers 200 on 4612, and stops.
- rsh 2026-12-20, Linux: with another process on 4600, the `AppImage` does
  not serve and does not print `listening on`; the process stays open, which
  fits an open error box. The box itself was not seen over SSH.
- rsh 2026-12-20, Windows, port in use: with another process on 4600, the
  unpacked app does not serve. One window with the title `Error` and an `OK`
  button opens. After the window closes, every app process exits (exit code
  0), and the other process still owns 4600. rsh did not read the message
  text in the box.
- Review boxes checked on this evidence: Use, Settings, Close, Second launch,
  and Export from the owner's Windows report; Quit from the scripted runs on
  both hosts; Port in use from the Windows run above. On Linux only the
  scripted `AppImage` run and the indirect port check exist, because the
  owner dropped the Linux hands-on run.
- Merge note 2026-12-20: `main` already had picker memory (`d567c31`), which
  covers the same three owner reports: a *Jump to folder* field, a fallback
  to the home directory when the default is missing, and a failed browse
  that keeps the current folder. The merge keeps the `main` picker and drops
  the branch picker fix (path field, `Go`, `parent` on a failed browse). The
  installed Windows build predates the merge and still has the branch
  picker.
- rsh 2026-12-20, merged `main` on Windows: `npm run check` passes (436
  pass, 1 skip) after a fix to one test that failed at random
  (`875eb98`). `npm run app:build:win` exits 0. In the new unpacked build
  with a temporary profile: the picker starts in the home folder (the
  default location is now the home folder, see the next note), *Jump to folder* opens `C:\` (`Up`
  disabled at the root), and a bad path shows "Directory does not exist."
  and keeps the folder. The quit closes port 4600.
- Not repeated on merged `main`: the Linux run and the owner's hands-on
  Windows checks.
- Correction 2026-12-20: another session changed the default location to
  `os.homedir()` while rsh merged. Commit `875eb98` (a test fix by rsh)
  carried that change by accident; its message does not name it. The
  Windows results above include the change. A-WL.1 and the first-launch
  owner box above still name `Obsidian/My Vault`; that text is stale. The
  fallback from a missing default location was not exercised on Windows.

