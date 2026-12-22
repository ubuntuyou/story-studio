# TICKET: Electron wrapper — Story Studio as a macOS app

Status: **done** — built and owner-signed off (`GATE_electron-wrapper.md` all boxes checked). Originally ready to build (owner request 2026-12-20: "spec a ticket for the Electron wrapper").
Companion gate: `GATE_electron-wrapper.md`. Builder: Muse (pi). Branch: `ticket/electron-wrapper`.

## Part 1 — General

### Scope

The studio runs today as a Node server plus a browser tab. This ticket adds an Electron
shell, so the owner starts the studio as one macOS app with a Dock icon and its own window.
The shell starts the existing server inside the app process and shows the existing frontend.
The server code and the frontend code keep their behavior. The browser workflow
(`npm start`, `:4599`, the QA server, the tests) keeps working unchanged.

### Constraints

- Only `server/vault.js` and `server/projects.js` import `fs`. The new `electron/` files must not import `fs`.
- `node server/index.js` must behave exactly as before: same port rules, same two log lines.
  Eight test files start the server this way and wait for the `listening on` line.
- The app server listens on `127.0.0.1` only. Never `0.0.0.0`.
- The app uses the fixed port **4600**. `localStorage` is keyed to the origin,
  so a changing port would lose the theme and the recent projects. (The dictionary
  is per-project server state in `Studio/dictionary.json` — the port does not affect it.)
- New packages are dev dependencies only: `electron` and `electron-builder`. No other package.
- `npm run check` must not need Electron. Tests run under plain Node.
- Do not start, stop, or restart the `:4599` server. Do not use port 4599 for the app.
- Never run the app or a test against the real vault. Use `node scripts/qa-server.js` fixtures
  or a temp folder under `/tmp/`.
- Commits use Conventional Commits. Do not add a co-author trailer.
- Write comments and docs in short, active, present-tense sentences.

### Non-goals

- No code signing with a Developer ID, no notarization, no DMG, no auto-update.
- No Windows or Linux build.
- No custom app icon. The default Electron icon stays for this version.
- No custom menu. The default Electron menu provides Edit, View, and Window.
- No native folder dialog. The existing in-app project picker stays.
- No copy of browser `localStorage` into the app. See Notes, N1.
- No build stamp. In the packaged app `/api/version` reports the version and commit `unknown`.
- No saved window size or position.
- No change to `scripts/restart-server.js` or `scripts/qa-server.js`.

## Part 2 — Product

### What to build

1. A start seam in the server, so another module can start it without a child process.
2. An Electron main process that starts the server and opens one window on it.
3. A pure rules module for the window's navigation decisions, with unit tests.
4. Package scripts and builder configuration that produce `dist/mac-arm64/Story Studio.app`.

### Where it lives

- `server/index.js`
  - Wrap the current `http.createServer(...)` + `server.listen(...)` in
    `export function startServer({ port, host })`. See Interfaces.
  - At the bottom, start the server only when the file is the entry script:
    `if (import.meta.url === pathToFileURL(process.argv[1]).href) startServer({ port: PORT })`.
    Keep the two `console.log` lines inside `startServer`.
- `electron/main.js` (new): the main process. See Behavior.
- `electron/shell-rules.js` (new): pure functions, no Electron import, no `fs`. See Interfaces.
- `test/electron-shell.test.js` (new): tests for `shell-rules.js` and for `startServer`.
- `package.json`
  - `"main": "electron/main.js"`.
  - Scripts: `"app": "npm run build && electron ."` and
    `"app:build": "npm run build && electron-builder --mac dir"`.
  - A `"build"` key for electron-builder: `appId: "local.story-studio"`,
    `productName: "Story Studio"`, `asar: false`,
    `files: ["server/**", "web/**", "electron/**", "package.json"]`,
    `mac: { target: "dir", identity: "-" }` (`"-"` = ad-hoc signature; arm64 macOS refuses unsigned code).
- `.gitignore`: add `dist/`.
- Docs: `ARCHITECTURE.md` (new section "Electron shell"), `CLAUDE.md` (Commands block +
  one short section), `README.md` (how to build and open the app), `CHANGELOG.md` under `[Unreleased]`.

### Interfaces

```js
// server/index.js
/** Start the HTTP server. Resolves when it listens. Rejects on a listen error
 *  (for example EADDRINUSE). `host` defaults to '127.0.0.1'. */
export function startServer({ port, host = '127.0.0.1' } = {})  // → Promise<{ server, port }>

// electron/shell-rules.js
export const APP_PORT = 4600;
export function appUrl(port = APP_PORT)            // → 'http://127.0.0.1:4600/'
/** True only for http://127.0.0.1:<port>/... — the app's own origin. */
export function isAppUrl(url, port = APP_PORT)     // → boolean; false for malformed input
/** 'allow' for the app origin, 'external' for other http/https URLs, 'deny' for everything else. */
export function navigationAction(url, port = APP_PORT)
```

### Behavior of `electron/main.js`

- **Single instance.** Call `app.requestSingleInstanceLock()`. A second launch quits at once,
  and the first instance restores and focuses its window (`second-instance` event).
- **Start.** After `app.whenReady()`, call `startServer({ port: APP_PORT })`, then create the window.
- **Port in use.** When `startServer` rejects, call `dialog.showErrorBox` with the title
  `Story Studio cannot start` and a text that names port 4600 and the error code. Then quit.
  Do not fall back to another port.
- **Window.** One `BrowserWindow`, 1400 × 900, minimum 1000 × 640, title `Story Studio`.
  `webPreferences`: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
  No preload script. Load `appUrl()`.
- **Navigation.** On `will-navigate`, use `navigationAction`: `allow` continues; `external`
  cancels and calls `shell.openExternal(url)`; `deny` cancels. `setWindowOpenHandler` returns
  `{ action: 'deny' }` always, and calls `shell.openExternal` for `external` URLs.
- **Unsaved text on close.** The frontend has a `beforeunload` guard (`web/app.js` near
  line 3706). In Electron, a `beforeunload` guard blocks the close silently and shows no
  dialog. Handle `webContents.on('will-prevent-unload')`: show `dialog.showMessageBoxSync`
  with the message `You have unsaved changes.` and the buttons `Stay` (default, cancel) and
  `Leave`. On `Leave`, call `event.preventDefault()`, which lets the window close.
- **Quit.** `window-all-closed` calls `app.quit()` on every platform. `before-quit` closes the HTTP server.

### Patterns to follow

- `test/api.test.js` (near line 28) shows how a test starts the server on a temp project.
  The new `startServer` test calls the function directly with `port: 0`.
- `web/session.js` + its test: a pure module with the platform call kept outside. Use the
  same split for `shell-rules.js` and `main.js`.

## Part 3 — Execution

### Build order

1. Add `startServer` and the entry-script check. Run `npm run check`. It must be green with
   no test edited before step 2.
2. Add `electron/shell-rules.js` and `test/electron-shell.test.js`.
3. Install the two dev dependencies. Add `electron/main.js`, the scripts, and the builder key.
4. Run `npm run app:build`. Confirm the `.app` exists.
5. Update the docs.

### Acceptance tests

Command: `npm run check`. A-EW.1 to A-EW.6 are in `test/electron-shell.test.js`.

- A-EW.1 `isAppUrl` is true for `http://127.0.0.1:4600/` and `http://127.0.0.1:4600/api/version`.
- A-EW.2 `isAppUrl` is false for `http://localhost:4600/`, `http://127.0.0.1:4599/`,
  `https://127.0.0.1:4600/`, `http://127.0.0.1:4600.evil.test/`, `file:///etc/passwd`, `''`, and `null`.
- A-EW.3 `navigationAction` returns `allow` for the app URL, `external` for
  `https://example.com/`, and `deny` for `file:///etc/passwd`, `javascript:alert(1)`, and `''`.
- A-EW.4 `startServer({ port: 0 })` resolves with a port above 0, and
  `GET /api/version` on that port returns status 200. Close the server in the test.
- A-EW.5 A second `startServer` on the same port rejects with `code === 'EADDRINUSE'`.
  Assert first that the first server is listening.
- A-EW.6 Importing `server/index.js` starts no server. Run a child process:
  `node -e "await import('./server/index.js')" --input-type=module` with `PORT=0`.
  The child exits with code 0 within 5 seconds and its output has no `listening on` line.
- A-EW.7 Every existing test passes with no expectation changed.
- A-EW.8 `grep -n "from 'node:fs'\|require('fs')\|from 'fs'" electron/*.js` has no match.
- A-EW.9 `npm run app:build` exits 0 and `dist/mac-arm64/Story Studio.app` exists.
- A-EW.10 `codesign --verify --deep "dist/mac-arm64/Story Studio.app"` exits 0.

Rules for the tests:

- Assert the setup first. A failed setup assertion means the test setup is wrong, not the code.
- Do not change an existing expectation. If an existing test turns red, leave it red and report it.
- If `identity: "-"` does not produce a valid signature (A-EW.10), report the exact output.
  Do not remove the acceptance test.

### Gates

See `GATE_electron-wrapper.md`. The builder does not check the Review or Owner boxes.

### Consistency

- "The server keeps its behavior" and "wrap the listen call": the entry-script check keeps
  `node server/index.js` identical; A-EW.7 proves it through the eight spawning tests.
- "Fixed port" and "the browser workflow keeps working": 4600 differs from 4599 (default
  server) and 4612 (QA server), so all three can run at once.
- "No `fs` outside `vault.js` and `projects.js`": `electron/main.js` needs no file access;
  the server module does all of it. A-EW.8 checks this.
- "No build stamp" and the status bar's stale-build indicator: the packaged app always runs
  the code it was built from, so a stale browser tab cannot occur there.

## Notes

- **N1: Browser settings do not carry over.** The app has its own storage, separate from
  the browser's. On first launch the app has the default theme, no recent projects, and
  shows the onboarding note. The dictionary is not affected: it loads from the project's
  `Studio/dictionary.json`, the same file the browser uses. A settings export/import is a
  possible later ticket.
- **N2: The app is a snapshot of the code.** `npm run app` runs the repo's current code.
  The packaged `.app` runs the code from its build. After a studio change, run
  `npm run app:build` again and replace the installed copy.
- **N3: Install is a manual step.** The owner copies `Story Studio.app` to `/Applications`.
- **N4: Any local program can still reach `127.0.0.1:4600`.** This matches the `:4599`
  server today. Server hardening is a separate ticket if the owner wants it.
