# Gate: Picker memory — remember the last browsed directory

Companion to `TICKET-picker-memory.md`. Branch: `ticket/picker-memory`.
The build is done when every Behavior and Tests box is verified. The builder does not
check the Review or Owner boxes.

## Behavior acceptance tests

- [x] A-P.1 `resolveStartDir` prefers a usable stored directory.
- [x] A-P.2 `resolveStartDir` skips empty/whitespace/non-string stored values.
- [x] A-P.3 `resolveStartDir` falls back to `homeDir`, then `null`.
- [x] A-P.5 `GET /api/config` reports `homeDir` equal to `os.homedir()`.
- [x] A-P.6 Browser QA: reload restores the browsed folder; jump by typed
      path works; bad path keeps the current folder.

## Tests / structure

- [x] A-P.4 `npm run check` is green; no existing expectation changed.
- [x] Docs updated: `ARCHITECTURE.md`, `CHANGELOG.md`.
- [x] No new `fs` import; `web/picker.js` imports no DOM or storage.

## Review (rsh, before merge)

Run every check on a `/tmp` fixture project (`node scripts/qa-server.js`),
never the real vault.

- [ ] `npm run check` re-run on the branch by the reviewer.
- [ ] Browse deep into a fixture subfolder, reload: the picker restores it.
- [ ] Close and reopen the project: the picker restores the last folder.
- [ ] Jump to a typed absolute path lands there; a bad path errors and keeps
      the current folder.
- [ ] With the default location missing, the picker starts at home instead of
      dead-ending.
- [ ] Create a project in a browsed folder and open it; existing flows
      (open, recents, auto-reopen) still work.

## Owner review

- [ ] Owner: the picker remembers the last folder across reloads, and the
      jump field works on the real setup.
