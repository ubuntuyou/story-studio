# TICKET: Windows and Linux native apps (Electron, no Proton)

Status: **superseded by the Tauri shell in v0.7.0; archived on the owner's
instruction, 2026-12-22.** See `archive/tickets/TICKET-rewrite-desktop-shell.md`.
Companion gate: `archive/gates/GATE_windows-linux.md`. Builder: Muse (pi). Branch: `ticket/windows-linux`.

## Part 1 — General

### Scope

The Electron shell built in `archive/tickets/TICKET-electron-wrapper.md` ships today only as a
macOS `.app`. This ticket packages the same shell as native Windows and Linux
apps with electron-builder. The server code, the frontend code, and the
Electron shell keep their behavior. The browser workflow (`npm start`,
`:4599`, the QA server, the tests) keeps working unchanged.

Proton is not used. Proton translates Windows binaries to Linux through Wine.
A native Linux build needs no translation layer, and a Windows build runs
natively on Windows. No app in this ticket runs under Proton or Wine.

### Prerequisite decision (owner, before build)

The repo has no git remote and no CI. Windows and Linux artifacts must come
from a native host or a CI matrix, not from a cross-build on the Mac alone.
Choose one before step 3:

- **O1 — GitHub Actions matrix (recommended).** Add a remote, then a workflow
  that builds on `macos-latest`, `windows-latest`, and `ubuntu-latest`.
- **O2 — Native machines.** Build on a Windows host and a Linux host by hand
  and keep the artifacts with the gate evidence.
- **O3 — Cross-build from the Mac.** Not accepted as proof. A cross-built
  artifact may be produced for a smoke look, but A-WL.5–A-WL.8 require a
  native-host build.

### Constraints

- No Proton, no Wine, no Windows-on-Linux wrapper of any kind.
- `electron` and `electron-builder` stay dev dependencies only. No new package.
- `npm run check` must not need Electron or any platform build. Tests run
  under plain Node.
- Only `server/vault.js` and `server/projects.js` import `fs`. `electron/*.js`
  keeps no `fs` import and gains no platform branch unless a finding forces one.
- The app server listens on `127.0.0.1` only, on the fixed port **4600**.
- Do not start, stop, or restart the `:4599` server. Do not use port 4599 or
  4612 for the app.
- Never run the app or a test against the real vault. Use a `/tmp` fixture
  (`node scripts/qa-server.js`) or a temp folder under `/tmp/`.
- Windows and Linux builds target `x64` only. The macOS build keeps `arm64`.
- Commits use Conventional Commits. Do not add a co-author trailer.
- Write comments and docs in short, active, present-tense sentences.

### Non-goals

- No Windows code signing. Unsigned builds show a SmartScreen warning; that is
  accepted for this version.
- No custom app icon, menu, or native folder dialog on any platform.
- No Flatpak, snap, or RPM. Linux ships `AppImage` and `deb` only.
- No ARM64 Windows or Linux build.
- No auto-update, no build stamp change.
- No change to `scripts/restart-server.js` or `scripts/qa-server.js`.
- No change to `electron/main.js` behavior (single instance, window size,
  navigation rules, Stay/Leave dialog, `before-quit` server close).

## Part 2 — Product

### What to build

1. A Windows-safe default vault path in `server/index.js`.
2. Windows and Linux builder targets and build scripts in `package.json`.
3. A native-host build path: a CI matrix workflow (O1) or a documented
   native-host procedure (O2).
4. Windows and Linux QA against `/tmp` fixtures.

### Where it lives

- `server/index.js`
  - Replace `path.join(process.env.HOME, 'Obsidian', 'My Vault')` with
    `path.join(os.homedir(), 'Obsidian', 'My Vault')` and import `os` from
    `node:os`. Windows does not set `HOME`; the current default throws at
    startup there. `os.homedir()` returns `%USERPROFILE%` on Windows and
    `$HOME` on macOS and Linux. The `VAULT` env override and the entry-script
    guard keep their behavior.
- `package.json`
  - Keep `"app:build": "npm run build && electron-builder --mac dir"`.
  - Add `"app:build:win": "npm run build && electron-builder --win nsis --x64"`.
  - Add `"app:build:linux": "npm run build && electron-builder --linux AppImage deb --x64"`.
  - Add a `win` key under `build`: `{ "target": "nsis" }`.
  - Add a `linux` key under `build`:
    `{ "target": ["AppImage", "deb"], "category": "Utility" }`.
  - `x64` is the CLI flag `--x64`, not a `win`/`linux` config key; electron-builder 26
    rejects `arch` inside those keys and rejects `--arch=x64` ("Unknown argument: arch").
  - The `deb` target needs a maintainer and a homepage, or the build throws.
    Add `"maintainer": "Story Studio <story-studio@localhost>"` under `linux`
    and a top-level `"homepage": "https://story-studio.invalid"`. Both are
    placeholders; no personal data goes in `package.json`.
  - Keep the existing `mac` key, `files`, `asar: false`, `appId`, and
    `productName` unchanged.
- `.github/workflows/build-apps.yml` (only under O1): on `push` and
  `pull_request`, a matrix of `macos-latest`, `windows-latest`, and
  `ubuntu-latest` runs `npm ci`, `npm run check`, and the platform build
  script, then uploads `dist/` as an artifact. No secrets.
- `test/` — new acceptance tests for the vault default (A-WL.1, A-WL.2), in
  `test/electron-shell.test.js` or a new `test/platform-defaults.test.js`.
  Follow `test/api.test.js` (near line 28): spawn `server/index.js` on a free
  port with `VAULT` deleted and `HOME`/`USERPROFILE` set to a temp dir
  (`os.homedir()` reads `$HOME` on POSIX and `%USERPROFILE%` on Windows),
  then read `GET /api/config`.
- `test/snapshots.test.js` — the `A-B6` chmod-000 test skips on `win32` only:
  permission bits do not block an Administrator read there. Every other
  expectation stays unchanged, including the Unix behavior.
- Docs: `ARCHITECTURE.md` (extend the "Electron shell" section), `CLAUDE.md`
  (Commands block), `README.md` (per-platform build and open), `CHANGELOG.md`
  under `[Unreleased]`.

### Behavior

- Windows and Linux apps behave like the macOS app: one window on
  `http://127.0.0.1:4600/`, single instance, external http/https URLs open in
  the default browser, Stay/Leave on unsaved text, server closed on quit.
- The default project location becomes `%USERPROFILE%\Obsidian\My Vault` on
  Windows and stays `$HOME/Obsidian/My Vault` elsewhere when `VAULT` is unset.
- The packaged Windows installer is the NSIS setup program. The packaged
  Linux artifacts are a runnable `AppImage` and an installable `deb`.

## Part 3 — Execution

### Build order

1. Apply the `os.homedir()` fix and add the A-WL.1/A-WL.2 tests. Run
   `npm run check`. It must be green with no other expectation changed.
2. Add the `win`/`linux` builder keys and the two build scripts. Run
   `npm run check` and confirm the macOS build still passes (A-WL.4).
3. Record the O1/O2 decision. Under O1, add the workflow and run it. Under
   O2, build on each native host.
4. Run the Windows QA (A-WL.7) and Linux QA (A-WL.8) on `/tmp` fixtures.
5. Update the docs.

### Acceptance tests

Command: `npm run check`. A-WL.1–A-WL.4 and A-WL.9 run under Node. A-WL.5–A-WL.8
run on native hosts.

- A-WL.1 `VAULT` unset and `HOME`/`USERPROFILE` set to a temp dir:
  `GET /api/config` returns `defaultLocation` equal to
  `<home>/Obsidian/My Vault`.
- A-WL.2 `VAULT` set to a temp dir: `GET /api/config` returns that exact
  path, even when `HOME` differs.
- A-WL.3 `npm run check` is green; no existing expectation changed except the
  `win32` skip of the chmod-000 test.
- A-WL.4 `npm run app:build` still exits 0 and
  `codesign --verify --deep "dist/mac-arm64/Story Studio.app"` exits 0.
- A-WL.5 On a Windows host, `npm run app:build:win` exits 0;
  `dist/win-unpacked/Story Studio.exe` exists and a
  `dist/Story Studio Setup *.exe` installer exists.
- A-WL.6 On a Linux host, `npm run app:build:linux` exits 0;
  `dist/*.AppImage` and `dist/*.deb` exist.
- A-WL.7 Windows QA: the app opens, shows the project picker,
  `curl http://127.0.0.1:4600/api/version` returns 200, a fixture scene edit
  saves to disk, Stay/Leave behaves as on macOS, and quitting closes port 4600.
- A-WL.8 Linux QA: the same checks pass from the `AppImage` (the `deb`
  installs and launches).
- A-WL.9 `electron` and `electron-builder` are in `devDependencies` only;
  `dependencies` is unchanged; `grep -rn "proton\|wine" package.json
  electron/ .github/` (case-insensitive) has no match; no `fs` import in
  `electron/*.js`.
- A-WL.10 Docs updated: `ARCHITECTURE.md`, `CLAUDE.md`, `README.md`,
  `CHANGELOG.md`.

Rules for the tests:

- Assert the setup first. A failed setup assertion means the test setup is
  wrong, not the code.
- Do not change an existing expectation. If an existing test turns red, leave
  it red and report it. The one allowed exception is the `win32` skip in A-WL.3.
- A native-host build or QA run is the only evidence for A-WL.5–A-WL.8. A
  Mac cross-build does not satisfy them.

### Gates

See `archive/gates/GATE_windows-linux.md`. The builder does not check the Review or Owner
boxes.

### Consistency

- "Same shell, native builds" and "no Proton": electron-builder compiles a
  real Linux binary and a real Windows binary; the shell code is shared.
- "Fixed port" and "browser workflow keeps working": 4600 differs from 4599
  and 4612 on every platform.
- "`os.homedir()` fix" and "macOS/Linux behavior unchanged": on macOS and
  Linux `os.homedir()` returns `$HOME`, the same value the current code reads.
