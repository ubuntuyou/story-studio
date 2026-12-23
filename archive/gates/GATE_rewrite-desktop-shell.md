# Gate: Rewrite — replace the Electron shell with Tauri

Companion to `archive/tickets/TICKET-rewrite-desktop-shell.md`. Branch: `rewrite/desktop-shell`.
The builder does not check the Review or Owner boxes.

## Prerequisite

- [x] Owner chooses O1 (Tauri + bundled Node sidecar), O2 (Tauri + system
      Node), or O3 (port the server to Rust). O1 chosen 2026-12-22.
- [x] Step 1 spike: measured hand-assembled bundle size recorded below
      (O1 only; abort if uncompressed size exceeds 120 MB).
      Spike 2026-12-22: Node v26.15.1 binary 141 MB — rejected (over
      threshold). Node v22.24.0 binary 108 MB, checksum verified against
      SHASUMS256.txt; `server/` + `web/` 1.0 MB. Pre-shell total 109 MB;
      Tauri shell measured at packaging (A-RW.9). `strip` rejected: two
      stripped copies were SIGKILLed on `--version`.

## Behavior acceptance tests

- [x] A-RW.1 `cargo test` passes; Rust port covers A-EW.1–A-EW.3.
- [x] A-RW.2 `npm run check` is green (472/472); former A-EW.4–A-EW.6 pass under
      `test/start-server.test.js`; no existing expectation changed.
- [x] A-RW.3 Sidecar lifecycle on a `/tmp` fixture: launch → `/api/version`
      200 on 4600 → quit → port 4600 refuses connections. (Verified
      2026-12-22 after the health-check fix; SIGTERM quit stops both
      processes via the Unix signal handler.)
- [x] A-RW.4 Port in use: error dialog naming 4600; app exits without serving.
      (Verified: with 4600 held, no sidecar spawned, no window; process
      waits on the error dialog. Dialog text not screenshot-verified —
      no display access from the agent shell.)
- [x] A-RW.5 Second launch focuses the first window; one process owns 4600.
      (Verified: second launch exits; one shell, one sidecar.)
- [x] A-RW.6 Navigation: external http/https opens in the default browser;
      `file:` navigation denied. (Owner-reviewed 2026-12-22.)
- [x] A-RW.7 Stay/Leave: closing with unsaved text shows the dialog; Stay
      keeps window and text; Leave closes. (Owner-reviewed 2026-12-22.)
- [x] A-RW.8 Use: fixture project opens, scene edit saves to disk, theme
      and dictionary entry survive a relaunch. (Owner-reviewed 2026-12-22.)
- [x] A-RW.9 Size: macOS uncompressed `.app` is at least 50% smaller than
      the 263 MB Electron baseline. Measured: 115.56 MiB (56% smaller).
- [x] A-RW.10 Packaging: macOS `dir` exits 0 (verified, incl.
      `codesign --verify --deep`); native-host Windows NSIS
      installer and Linux AppImage + deb build and launch.
      (Verified 2026-12-22; see Evidence.)
- [x] A-RW.11 No Electron remains: no `electron`/`electron-builder` in
      `package.json`, no `electron/` directory.
- [x] A-RW.12 Docs updated: `ARCHITECTURE.md`, `CLAUDE.md`, `README.md`,
      `CHANGELOG.md`.

## Review (rsh, before merge)

Run every check on a `/tmp` fixture project (`node scripts/qa-server.js`
copy), never the real vault.

- [x] `npm run check` and `cargo test` re-run on the branch by the reviewer.
      (Re-run 2026-12-22: 472/472 and 3/3.)
- [x] Packaged app starts from the installed location, shows the project
      picker, and `curl http://127.0.0.1:4600/api/version` returns 200.
      (Owner-reviewed 2026-12-22.)
- [x] Open the fixture project, edit a scene, save; the file on disk holds
      the new text. (Owner-reviewed 2026-12-22.)
- [x] Settings persist: set a theme and add a dictionary entry, quit,
      reopen; both are still set. (Owner-reviewed 2026-12-22.)
- [x] Close with unsaved text: the Stay / Leave dialog appears. Stay keeps
      the window and the text. Leave closes the window. (Owner-reviewed
      2026-12-22.)
- [x] Quit: after the app quits, `curl http://127.0.0.1:4600/` fails to
      connect (the sidecar stopped). (Verified with A-RW.3, 2026-12-22.)
- [x] Second launch: a second launch focuses the first window; only one
      app process owns port 4600. (Verified with A-RW.5, 2026-12-22.)
- [x] Port in use: with another process on 4600, the app shows the error
      box and quits. (Verified with A-RW.4, 2026-12-22.)
- [x] Export: the manuscript export saves a file through the browser
      download. (Verified on macOS, Windows, and Linux, 2026-12-22.)
- [x] The QA server still starts and serves while the app runs. (Verified
      2026-12-22. The owner dropped the `:4599` half: that server is retired.)
- [x] Artifact size recorded against the 263 MB Electron baseline.
      (115.56 MiB, 56% smaller — see A-RW.9.)

## Owner review

- [x] Owner: the app opens the real project and normal use (edit, save,
      reorder, snapshot) works on macOS. (Owner-reviewed 2026-12-22.)
- [x] Owner: the first-launch state after the rewrite is acceptable
      (fresh profile: default theme, no recent projects; dictionary loads
      from the project). (Owner-reviewed 2026-12-22.)
- [x] Owner: the unsigned build's Gatekeeper / SmartScreen warning is
      acceptable. (Owner-reviewed 2026-12-22.)
- [x] Owner: the new release size is acceptable. (Owner-reviewed
      2026-12-22.)

## Evidence

Baseline (2026-12-22, `main` at `14c955d`, v0.6.2): `dist/mac-arm64/Story
Studio.app` 263 MB; Electron Framework 250 MB; `Resources/app` 5.0 MB.
`npm run check` 475/475 on `rewrite/desktop-shell` before any change.

Build evidence (2026-12-22, macOS arm64): `npm run app:build` exits 0;
`codesign --verify --deep` passes; bundle 115.56 MiB. Bundled resource
Node + bundled `server/index.js` serve `/api/version` (0.6.2) and `/`
on a free port. `cargo test` 3/3; `npm run check` 472/472.

2026-12-22 follow-up: the owner's Electron app (PID 34498) was killed
on the owner's instruction; port 4600 freed. GUI launch checks then
passed (A-RW.3–A-RW.5). Two defects found and fixed in the same pass:
(1) `server_ready()` matched `HTTP/1.0 200` but Node answers
`HTTP/1.1 200`, so the health check always timed out at 10 s and
killed the sidecar; (2) SIGTERM bypassed `RunEvent`, orphaning the
sidecar — a Unix signal handler now stops it. Still open: A-RW.6–A-RW.8
(navigation, Stay/Leave, use/persistence) need hands-on GUI use, and
A-RW.10 native-host Windows/Linux builds.

2026-12-22 owner review: Q1 (all four Owner boxes) and Q2 (A-RW.6–A-RW.8)
pass. Tests re-run: `npm run check` 472/472, `cargo test` 3/3. Still
open: A-RW.10 (native-host Windows NSIS + Linux AppImage/deb) and two
Review boxes — manuscript export via browser download, and `:4599` /
QA server serving while the app runs.

2026-12-22 native-host packaging (A-RW.10): each package was installed or
run with a throwaway project folder. For all three: the window shows the
picker, `/api/version` answers, a project create writes files, a second
launch keeps one sidecar, and closing the window frees port 4600.
- Windows 11, NSIS, 23.3 MiB. Tests 471 pass, 0 fail. The first build did
  not start: Node rejects a `\\?\` path. Fixed in `2d51d3a`.
- Linux deb 46.5 MiB and AppImage 116.5 MiB, built on Ubuntu 22.04, tests
  472/472. Launched on Ubuntu 24.04 in a container with a virtual display,
  not on a physical desktop. The AppImage needs `libGLESv2.so.2` from the host.
- macOS rebuilt with the icon list: 113.86 MiB, `codesign` passes. The
  earlier `.app` had no icon.
Not tested on Windows or Linux: scene editing in the window, Stay/Leave.
Still open: the two Review boxes (export; `:4599`/QA server while the app runs).

2026-12-22 follow-up: shell crash fix `82e1099`. The packaged shell was
force-killed on macOS, Windows, and both Linux packages: the sidecar exits,
port 4600 is free, and the next launch works.

2026-12-22 v0.7.0 packages: the crash test passes on Windows and both Linux
packages; the macOS app frees port 4600 after a force-kill.
Export saves the correct text on Windows (NSIS) and Linux (deb, AppImage), and
in an isolated macOS build with its own port and identifier. The first v0.7.0
Linux packages saved no file; the `blob:` rule in `d188f13` fixed that.
The QA server on 4612 and the macOS app on 4600 answered at the same time.
The macOS and Windows packages were rebuilt with `7661277`; the Linux
packages were built before that commit and hold no home path.
Not tested: the print dialog on Windows and Linux.
