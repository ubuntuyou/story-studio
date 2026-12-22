# Gate: Obsidian wording — the studio is the only editor

Companion to `TICKET-obsidian-wording.md`. Branch: `ticket/obsidian-wording`.
Build after `archive/tickets/TICKET-studio-folder.md` is merged. The builder does not check the Review or
Owner boxes.

## Behavior acceptance tests

- [x] A-OW.1 `grep -rn "in Obsidian" server/ web/app.js web/index.html` has no match.
- [x] A-OW.2 `grep -rn "e.g. Obsidian" web/app.js` has no match.
- [x] A-OW.3 Garbled `characters:` test: the message matches `/text editor/`, not `/Obsidian/`;
      the precondition (`mode === 'garbled'`) is asserted first.
- [x] Each new text matches the ticket's table exactly.

## Tests / structure

- [x] A-OW.4 `npm run check` is green; no expectation changed except an old message string.
- [x] A-OW.5 `git diff --stat main` lists only the allowed files; nothing under `archive/`.
- [x] `ARCHITECTURE.md` holds the 2026-12-20 decision entry; `CLAUDE.md` and `CHANGELOG.md` updated.

## Review (rsh, before merge)

- [x] `npm run check` re-run on the branch by the reviewer.
- [x] QA server pass on a fixture with a multi-line `synopsis:` and a garbled `characters:`
      block: both notes show the new text in the editor fields and the Characters panel.
- [x] The growth popover foot shows the new text.

## Owner review

- [ ] Owner: the new wording reads correctly in normal use.
