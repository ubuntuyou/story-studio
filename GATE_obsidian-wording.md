# Gate: Obsidian wording — the studio is the only editor

Companion to `TICKET-obsidian-wording.md`. Branch: `ticket/obsidian-wording`.
Build after `TICKET-studio-folder.md` is merged. The builder does not check the Review or
Owner boxes.

## Behavior acceptance tests

- [ ] A-OW.1 `grep -rn "in Obsidian" server/ web/app.js web/index.html` has no match.
- [ ] A-OW.2 `grep -rn "e.g. Obsidian" web/app.js` has no match.
- [ ] A-OW.3 Garbled `characters:` test: the message matches `/text editor/`, not `/Obsidian/`;
      the precondition (`mode === 'garbled'`) is asserted first.
- [ ] Each new text matches the ticket's table exactly.

## Tests / structure

- [ ] A-OW.4 `npm run check` is green; no expectation changed except an old message string.
- [ ] A-OW.5 `git diff --stat main` lists only the allowed files; nothing under `archive/`.
- [ ] `ARCHITECTURE.md` holds the 2026-12-20 decision entry; `CLAUDE.md` and `CHANGELOG.md` updated.

## Review (rsh, before merge)

- [ ] `npm run check` re-run on the branch by the reviewer.
- [ ] QA server pass on a fixture with a multi-line `synopsis:` and a garbled `characters:`
      block: both notes show the new text in the editor fields and the Characters panel.
- [ ] The growth popover foot shows the new text.

## Owner review

- [ ] Owner: the new wording reads correctly in normal use.
