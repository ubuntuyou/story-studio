# Gate: Dictionary per project — one `Studio/dictionary.json` per project

Companion to `TICKET-dictionary-per-project.md`. Branch: `ticket/dictionary-per-project`.
The build is done when every Behavior and Tests box is verified. The builder does not
check the Review or Owner boxes.

## Behavior acceptance tests

- [x] A-DP.1 `parseDictionary` handles missing, garbled, wrong-version, and malformed files.
- [x] A-DP.2 `parseDictionary` drops invalid entries; first entry per folded trigger wins.
- [x] A-DP.3 `validateEntries` accepts a clean list and refuses bad input with `bad-entries`.
- [x] A-DP.4 `getDictionary` on a project with no `Studio/` folder is empty and creates nothing; `putDictionary` creates `Studio/dictionary.json` (`version: 1`).
- [x] A-DP.5 Re-saving identical entries is a no-op (`changed: false`); a wrong mtime is `stale-mtime` and leaves the bytes unchanged.
- [x] A-DP.6 PUT without a mtime refuses against an existing file, succeeds against a missing one.
- [x] A-DP.7 API round-trip: missing `X-Project-Path` → 400; duplicate trigger → 400 `bad-entries`; stale → 409; clean PUT then GET returns the same entries.
- [x] A-DP.8 `web/api.js` wrappers: `X-Project-Path` sent, 409 returns the WriteResult envelope, GET failure throws with the server message.

## Tests / structure

- [x] A-DP.9 No `localStorage.setItem(DICT_STORAGE_KEY, ...)` remains; `node:fs` imports stay in `vault.js` and `projects.js` only.
- [x] A-DP.10 `npm run check` is green with no other expectation changed.
- [x] Docs updated: `ARCHITECTURE.md`, `docs/discovery/DISCOVERY_dictionary.md`, `CLAUDE.md`, `CHANGELOG.md`.
- [x] `web/editor.js`, `web/index.html`, `web/style.css` untouched; `web/bundle.js` not rebuilt. (`web/dictionary.js` gained a header-comment-only persistence note.)

## Review (rsh, before merge)

Run on `/tmp` copies via `node scripts/qa-server.js` (two fixture projects), never the real vault.

- [x] `npm run check` re-run on the branch by the reviewer.
- [x] Entry added in project A; project B starts empty and does not correct; switching back to A restores the entry and the correction.
- [x] Right-click add and remove in A persist after a page reload; the editor autocorrect follows removal immediately.
- [x] Import from vault in B seeds B's titles only; A is unchanged.
- [x] Legacy global `localStorage` key seeded: opening a project with no sidecar migrates the entries into `Studio/dictionary.json` and removes the global key; a second project then starts empty.
- [x] The autocorrect toggle still works and stays session-scoped.

## Owner review

- [ ] Owner: after merge and `node scripts/restart-server.js`, the real project's dictionary entries load, and a new project starts with an empty dictionary.
- [ ] Owner: the existing browser dictionary entries migrated into the real project's `Studio/dictionary.json` instead of being lost.
