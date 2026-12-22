# TICKET: Rewrite — replace the Electron shell with Tauri

Status: **spec only — not approved for build.** Owner decision on the
prerequisite (Part 1) is required before step 2.
Companion gate: `GATE_rewrite-desktop-shell.md`.
Branch: `rewrite/desktop-shell`. Builder: Muse (pi).

## Why

The v0.6.2 macOS release is 263 MB. Measured 2026-12-22:

- `Contents/Frameworks/Electron Framework.framework` is 250 MB — a full
  Chromium + Node.js runtime, shipped inside every build.
- The actual app, `Contents/Resources/app`, is 5.0 MB: `server/` 164 KB,
  `web/` 880 KB, `electron/` 8 KB, bundled `node_modules/` 4 MB
  (CodeMirror + Lezer).

The size is the Electron runtime, not Story Studio code. The Electron shell
itself is thin: `electron/main.js` starts `startServer({ port: 4600 })` in
process and opens one window on it. The frontend uses no Electron APIs
(`grep -rn "electron\|ipcRenderer\|require(" web/*.js` is clean), and
`server/index.js` already exports `startServer` behind an entry-script
guard. The shell is replaceable without touching server or frontend
behavior.

## Part 1 — General

### Prerequisite decision (owner, before step 2)

- **O1 — Tauri + bundled Node sidecar (recommended).** A Rust shell spawns
  a bundled Node binary running the unchanged `server/index.js`. Keeps
  `server/` and `web/` byte-for-byte behavior; replaces only the 250 MB
  Chromium runtime with the system webview (WKWebView / WebView2 /
  WebKitGTK). Expected size: ~70–90 MB uncompressed (the Node runtime
  alone is ~60 MB), roughly one third of the Electron build. This is the
  only option that preserves "one download, no prerequisites" without
  porting the server.
- **O2 — Tauri + system Node.** The shell locates a Node binary already
  installed on the host and refuses to start with a clear error when none
  is found. The app itself is ~10 MB, but it is no longer self-contained:
  every user must install Node 20+ first. Rejected as the default; keep as
  a fallback only if the O1 size gate fails.
- **O3 — Port the server to Rust.** Removes the Node runtime entirely and
  reaches ~15–25 MB, but rewrites `server/` (vault surgery, mtime guards,
  snapshot restore, compile) in a new language. The surgical-write and
  frontmatter invariants are the product. Not accepted without an owner
  decision that explicitly trades that risk for size.

### Scope

Replace `electron/` and the electron-builder packaging with a Tauri shell
that runs the existing Node server as a sidecar and opens one window on
`http://127.0.0.1:4600/`. The browser workflow (`npm start`, `:4599`, the
QA server, `npm run check`) keeps working unchanged. The packaged app
behaves like the Electron app: project picker, edit/save, Stay/Leave on
unsaved text, single instance, external links in the default browser,
server stopped on quit.

### Constraints

- `server/` and `web/` behavior does not change. The only permitted
  frontend change is a read-only dirty-flag bridge for the Stay/Leave
  dialog (step 3), and only if Tauri cannot read the existing guard.
- Only `server/vault.js` and `server/projects.js` import `fs`. The Rust
  shell may locate its bundled resources and sidecar binary; it never
  reads or writes vault or project files.
- The app server listens on `127.0.0.1` only, on the fixed port **4600**.
  `localStorage` is keyed to the origin, so a changing port loses theme
  and recent projects. (The webview profile is new, so first launch after
  the rewrite starts with a fresh profile — see Non-goals.)
- `npm run check` must not need Rust, Tauri, or a platform build. Rust
  unit tests run separately with `cargo test` in `src-tauri/`.
- Do not start, stop, or restart the `:4599` server. Do not use 4599 or
  4612 for the app.
- Never run the app or a test against the real vault. Use
  `node scripts/qa-server.js` fixtures or a temp folder under `/tmp/`.
- Builds target x64 on Windows and Linux, arm64 on macOS (same as today).
- The sidecar Node version is pinned, with a published checksum verified
  at fetch time. No unpinned `latest` download in a build script.
- Commits use Conventional Commits. Do not add a co-author trailer.
- Write comments and docs in short, active, present-tense sentences.

### Non-goals

- No port of `server/` to Rust (O3) or any server rewrite.
- No code signing, notarization, or auto-update.
- No custom app icon, menu, or native folder dialog. The in-app picker
  stays.
- No DMG in the first build; `dir` output first, as with Electron.
- No migration of Electron's `localStorage` profile into the Tauri
  profile. First launch after the rewrite is a fresh profile; the
  dictionary still loads from the project's `Studio/dictionary.json`.
- No Windows ARM64 or Linux ARM64 build.
- No change to `scripts/restart-server.js` or `scripts/qa-server.js`.

## Part 2 — Product

### What to build

1. A Tauri 2 shell (`src-tauri/`) that spawns the Node sidecar, waits
   until it answers, opens one window on `http://127.0.0.1:4600/`, and
   stops the sidecar on exit.
2. A Rust port of the pure navigation rules in `electron/shell-rules.js`,
   with unit tests mirroring A-EW.1–A-EW.3.
3. Shell parity: single instance, external http/https URLs in the default
   browser, other navigation denied, Stay/Leave when closing with unsaved
   text, port-in-use error box instead of a silent failure.
4. A pinned sidecar fetch script (`scripts/fetch-node-sidecar.sh`) that
   downloads the official Node distribution for the host target, verifies
   its checksum, and places it where `tauri.conf.json` expects it.
5. Packaging scripts replacing `app` / `app:build*`: macOS `dir`,
   Windows NSIS, Linux AppImage + deb, built on native hosts as before.
6. Removal of Electron: `electron/`, `electron` and `electron-builder`
   dev dependencies, the `build` key in `package.json`, and
   `test/electron-shell.test.js` (its `startServer` tests move to a
   neutrally named file; the `shell-rules` tests become Rust tests).

### Where it lives

- `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/main.rs`
  — the shell. `main.rs` supplies only Tauri calls; the navigation rules
  live in `src-tauri/src/shell_rules.rs` (pure, no Tauri import in the
  decision functions).
- `src-tauri/binaries/` — the fetched Node sidecar, gitignored, named
  `story-studio-node-<target-triple>`. It ships as a bundle resource
  (glob `binaries/story-studio-node-*`), not an `externalBin`: Tauri
  re-signs `externalBin` with the Hardened Runtime flag, which breaks
  Node's JIT (SIGTRAP, found in step 4). The shell finds it by prefix
  under `Resources/binaries/` or `Resources/_up_/binaries/`.
- `scripts/fetch-node-sidecar.sh` — pinned download + checksum verify.
- `package.json` — `app` runs the Tauri dev shell; `app:build`,
  `app:build:win`, `app:build:linux` run `tauri build` with the platform
  targets. `main` and the electron-builder `build` key are removed.
- `.gitignore` — add `src-tauri/target/`, `src-tauri/binaries/`, and the
  Tauri generated files it emits.
- Docs: `ARCHITECTURE.md` (replace the "Electron shell" section),
  `CLAUDE.md` (Commands + shell section), `README.md` (build steps),
  `CHANGELOG.md` under `[Unreleased]`.

### Interfaces

```rust
// src-tauri/src/shell_rules.rs — port of electron/shell-rules.js
pub const APP_PORT: u16 = 4600;
pub fn app_url(port: u16) -> String;              // http://127.0.0.1:<port>/
pub fn is_app_url(url: &str, port: u16) -> bool;  // http + 127.0.0.1 + port only
pub enum NavigationAction { Allow, External, Deny }
pub fn navigation_action(url: &str, port: u16) -> NavigationAction;
```

```sh
# scripts/fetch-node-sidecar.sh — one host target per run
NODE_VERSION=v22.24.0   # pinned LTS; bump deliberately, with the checksum.
# v26.15.1 was measured first: its binary is 141 MB, over the 120 MB spike
# limit. v22.24.0 is 108 MB. Do not strip the binary: stripped copies were
# SIGKILLed on startup in the spike.
# downloads node-<version>-<platform>-<arch>.tar.xz from nodejs.org,
# verifies SHASUMS256.txt, extracts the node binary, installs it as
# src-tauri/binaries/story-studio-node-<target-triple> (bundle resource)
```

The sidecar is spawned as `node <resource-dir>/server/index.js` with
`PORT=4600` and `VAULT` / `PROJECT_ROOT` passed through unchanged when
set. The shell polls `GET http://127.0.0.1:4600/api/version` until it
returns 200 (timeout: 10 s) before showing the window. On `EADDRINUSE`
the shell shows an error dialog naming port 4600 and exits without
opening a window. On exit the shell kills the sidecar process group and
waits for it to stop; port 4600 must refuse connections after quit.

Stay/Leave: the frontend's `beforeunload` guard already exists
(`web/session.js` owns the dirty flag). Tauri has no `will-prevent-unload`
equivalent, so step 3 decides between (a) a read-only bridge the shell
reads on `onCloseRequested` (for example a `window` flag the session
module sets), and (b) blocking the close and asking the page via `eval`
whether it is dirty. The dialog text and Stay/Leave buttons match the
Electron version. The mechanism is recorded in the step's commit message;
the behavior is what the gate checks.

### Behavior

- One window, 1400×900, minimum 1000×640, title "Story Studio", on
  `http://127.0.0.1:4600/`.
- Second launch focuses the first window; only one process owns port 4600.
- App-origin navigation is allowed; other http/https URLs open in the
  default browser; `file:`, `javascript:`, and malformed URLs are denied.
- Closing with unsaved text shows Stay/Leave. Stay keeps the window and
  the text; Leave closes and stops the sidecar.
- Quit stops the sidecar; `curl http://127.0.0.1:4600/` fails after quit.
- Theme and recent projects persist across relaunches in the Tauri
  profile (same fixed origin, same `localStorage` keys as today).
- `:4599` and the QA server keep working while the app runs.

## Part 3 — Execution

Build order. Each step exits only with its evidence recorded in the
gate; do not start a step whose prerequisite is unchecked.

1. **Decision + spike.** Record the O1/O2/O3 choice in the gate.
   Under O1, fetch the pinned Node sidecar on macOS and measure a
   hand-assembled bundle (Tauri shell + sidecar + `server/` + `web/`)
   before writing the shell. If the measured uncompressed size exceeds
   120 MB, stop and return to the owner with the number — do not proceed
   on hope. Done 2026-12-22: O1 chosen; v22.24.0 binary 108 MB +
   `server/` + `web/` 1.0 MB = 109 MB pre-shell; shell size measured
   at packaging (A-RW.9).
2. **Rust shell + sidecar lifecycle.** `shell_rules.rs` with tests,
   sidecar spawn/health-check/kill, single instance, port-in-use error.
   `cargo test` green; a scripted launch against a `/tmp` fixture shows
   `/api/version` 200 and port 4600 closed after quit.
3. **Window parity.** Navigation rules wired to `on_navigation` /
   `on_new_window`; Stay/Leave per the Interfaces decision. Browser-QA
   pass on a fixture: picker, edit/save to disk, Stay and Leave, theme
   persistence across relaunch.
4. **Packaging.** `tauri.conf.json` bundles + `fetch-node-sidecar.sh`;
   `npm run app:build` on macOS, then native-host Windows and Linux
   builds. Record artifact sizes next to the 263 MB Electron baseline.
5. **Electron removal.** Delete `electron/`, the dev dependencies, the
   `build` key, and the Electron test file; move the `startServer`
   tests. `npm run check` green with no Electron dependency; `grep -rn
   electron` over the repo (excluding `archive/`) matches only the
   changelog history.
6. **Docs.** `ARCHITECTURE.md`, `CLAUDE.md`, `README.md`,
   `CHANGELOG.md`. Owner review per the gate.

### Acceptance tests

Command: `npm run check` (Node) and `cargo test` in `src-tauri/` (Rust).
Native-host builds follow the `GATE_windows-linux.md` precedent: a Mac
cross-build is a smoke look, not proof.

- A-RW.1 `cargo test` passes; the Rust port covers A-EW.1–A-EW.3
  equivalents (app origin accepted; look-alikes rejected;
  allow/external/deny).
- A-RW.2 `npm run check` is green; the `startServer` tests (former
  A-EW.4–A-EW.6) pass under their new file; no existing expectation
  changed.
- A-RW.3 Sidecar lifecycle on a `/tmp` fixture: launch → `/api/version`
  200 on 4600 → quit → port 4600 refuses connections.
- A-RW.4 Port in use: with another process on 4600, the app shows an
  error dialog naming 4600 and exits without serving.
- A-RW.5 Second launch focuses the first window; one process owns 4600.
- A-RW.6 Navigation: an external http/https link opens in the default
  browser; a `file:` navigation is denied.
- A-RW.7 Stay/Leave: closing with unsaved text shows the dialog; Stay
  keeps window and text; Leave closes.
- A-RW.8 Use: fixture project opens, a scene edit saves to disk, theme
  and a dictionary entry survive a relaunch.
- A-RW.9 Size: macOS uncompressed `.app` is at least 50% smaller than
  the 263 MB Electron baseline; the measured size is recorded in the
  gate. (Under O2 the target is ≤ 25 MB.)
- A-RW.10 Packaging: macOS `dir` build exits 0; on native hosts the
  Windows NSIS installer and the Linux AppImage + deb build and launch.
- A-RW.11 No Electron remains: `electron` and `electron-builder` absent
  from `package.json`; no `electron/` directory; no `fs` import in the
  Rust shell's vault-adjacent code (the Rust shell reads no vault files).
- A-RW.12 Docs updated: `ARCHITECTURE.md`, `CLAUDE.md`, `README.md`,
  `CHANGELOG.md`.

Rules for the tests:

- Assert the setup first. A failed setup assertion means the test setup
  is wrong, not the code.
- Do not change an existing expectation. If an existing test turns red,
  leave it red and report it.
- Never QA against the real vault. Use a `/tmp` fixture.
- The builder does not check the Review or Owner boxes.

### Gates

See `GATE_rewrite-desktop-shell.md`.

### Consistency

- "Fixed port 4600" and "fresh webview profile": the port stays so the
  origin is stable; the profile is new because Tauri and Electron keep
  separate webview data. Persistence is verified within the Tauri
  profile (A-RW.8), not across the rewrite.
- "Server untouched" and "Stay/Leave parity": the dirty flag already
  lives in `web/session.js`; the shell reads it, it does not reimplement
  it.
- "Smaller release" and "O1 size": the gate measures the built artifact
  (A-RW.9) instead of trusting the framework's marketing number.
