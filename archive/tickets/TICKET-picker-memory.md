# TICKET: Picker memory — remember the last browsed directory

Status: **done** — built and owner-signed off (`GATE_picker-memory.md` all boxes checked). **Approved by owner 2026-12-20 ("go")**.
Companion gate: `GATE_picker-memory.md`. Builder: Muse (pi). Branch: `ticket/picker-memory`.

## Part 1 — General

### Scope

The project picker forgets where it was browsing. `pickerDir` lives only in
page memory, so a reload or closing a project resets it to the default
location. When the default location (`~/Obsidian/My Vault`) does not exist,
the picker shows an error and disables *Up*, so a machine without Obsidian
dead-ends. This ticket makes the picker remember its last browsed directory,
adds a typed-path jump, and falls back to the home directory when the
default location is missing. The server browse/open/create APIs already
accept any absolute path; no API shape changes beyond one new field.

### Constraints

- `npm run check` must stay green with no existing expectation changed.
- Only `server/vault.js` and `server/projects.js` import `fs`. No new `fs`
  import anywhere.
- The remembered directory is per origin in `localStorage` (browser and
  Electron app keep their own, consistent with the Electron Notes N1).
  No server-side persistence.
- Do not start, stop, or restart the `:4599` server. Never QA against the
  real vault; use `node scripts/qa-server.js` fixtures or a `/tmp` folder.
- Commits use Conventional Commits. Do not add a co-author trailer.
- Write comments and docs in short, active, present-tense sentences.

### Non-goals

- No native folder dialog (still out of scope for the Electron shell).
- No change to `resolveProject`, `createProject`, or `browseDir` behavior.
- No change to the `VAULT` default in `server/index.js` (that fix belongs to
  `TICKET-windows-linux.md`); this ticket only reports `homeDir` from
  `/api/config`.
- No change to last-project auto-reopen or the Recent projects list.

## Part 2 — Product

### What to build

1. A pure start-directory rule, with unit tests.
2. Picker memory: persist the last successfully browsed directory in
   `localStorage`; restore it before falling back.
3. A *Jump to folder…* field in the picker that validates before switching.
4. A home-directory fallback when the default location is missing.
5. A failed browse keeps the previous good directory instead of clearing it.

### Where it lives

- `web/picker.js` (new): pure functions, no DOM, no storage.
  ```js
  /** First usable directory: stored, then defaultLocation, then homeDir.
   *  Usable means a non-empty string. Returns null when none qualifies. */
  export function resolveStartDir({ stored, defaultLocation, homeDir }) // → string | null
  ```
- `server/index.js`
  - Import `os` from `node:os`. `GET /api/config` gains `homeDir: os.homedir()`
    alongside the existing `defaultLocation`. The `VAULT` default line is
    untouched.
- `web/app.js`
  - New `story-studio.picker-dir` `localStorage` key: load/store helpers beside
    `loadStoredProject` / `storeProject`. Store only on a successful browse.
  - `refreshPicker()`: when `state.pickerDir` is unset, resolve the start
    directory with `resolveStartDir` over the stored value, `defaultLocation`,
    and `homeDir` from `GET /api/config`. Capture the previous good
    `pickerDir`/`pickerParent`/`pickerProjects` before browsing; on a failed
    browse, restore them and show the error (the stored key is untouched).
  - Render a *Jump to folder…* input and Go button beside the directory nav.
    Submitting validates with `browseDirectories` first; on success, set
    `pickerDir` to the returned `current` (realpath) and refresh; on failure,
    show the error and keep the current directory.
  - `closeProject()` keeps clearing in-memory `pickerDir`, so the next picker
    open restores the remembered directory from storage.
- `web/style.css`: style for the jump row, reusing the picker nav look.
- `test/picker.test.js` (new): unit tests for `resolveStartDir` plus a
  child-spawn test that `GET /api/config` reports `homeDir` (A-P.5).
- Docs: `ARCHITECTURE.md` (picker paragraph), `CHANGELOG.md` under
  `[Unreleased]`. `CLAUDE.md` and `README.md` need no change (no new
  commands or user-facing entry points).

### Behavior

- Reload or close-and-reopen the picker: it returns to the last browsed
  folder, not the default.
- The saved folder is gone or unreadable: the picker falls back to the
  default location, then to home, and never dead-ends on a missing folder.
- Typing a bad path into *Jump to folder…* shows an error and leaves the
  current folder and its listing in place.
- Creating a project still happens in the browsed folder; opening still
  requires a folder with exactly one root `longform:` manifest.

## Part 3 — Execution

### Build order

1. Add `web/picker.js` and `test/picker.test.js` (pure tests). Run
   `npm run check`.
2. Add `homeDir` to `/api/config`; add the A-P.5 spawn test. Run
   `npm run check`.
3. Wire memory, jump field, and error preservation into `web/app.js` plus
   `web/style.css`. Run `npm run check`.
4. Browser QA on a `node scripts/qa-server.js` fixture: browse deep, reload,
   picker restores; jump by typed path; bad path keeps current folder;
   create a project in a browsed folder.
5. Update the docs.

### Acceptance tests

Command: `npm run check`.

- A-P.1 `resolveStartDir` returns `stored` when it is a non-empty string,
  ahead of `defaultLocation` and `homeDir`.
- A-P.2 `resolveStartDir` skips empty, whitespace-only, and non-string
  `stored` values and returns `defaultLocation`.
- A-P.3 `resolveStartDir` returns `homeDir` when `stored` and
  `defaultLocation` are both unusable, and `null` when all three are.
- A-P.4 `npm run check` is green; no existing expectation changed.
- A-P.5 A child server reports `homeDir === os.homedir()` from
  `GET /api/config`.
- A-P.6 Browser QA: browse to a subfolder, reload — the picker shows that
  subfolder; jump by typed absolute path lands there; a bad path shows an
  error and keeps the current folder.

Rules for the tests:

- Assert the setup first. A failed setup assertion means the test setup is
  wrong, not the code.
- Do not change an existing expectation. If an existing test turns red, leave
  it red and report it.

### Gates

See `GATE_picker-memory.md`. The builder does not check the Review or Owner
boxes.

### Consistency

- "Remember the last directory" and "per origin": `localStorage` is keyed to
  the origin, so the browser and the Electron app (port 4600) remember
  separately — the same split already accepted for theme and recents.
- "Home fallback" and "default location": `defaultLocation` keeps meaning
  the `VAULT` root; `homeDir` is only a browsing fallback.
- "Jump validates first" and "failed browse keeps the current folder": both
  use the existing `browse` refusal as the gate, so no new error path appears.
