# TICKET: Obsidian wording — the studio is the only editor

Status: **ready to build** (owner decision 2026-12-20: "studio will be the only editor from now on").
Companion gate: `GATE_obsidian-wording.md`. Builder: Muse (pi). Branch: `ticket/obsidian-wording`.
Build this ticket after `archive/tickets/TICKET-studio-folder.md` is merged. Both tickets touch `server/vault.js`
and `CHANGELOG.md`.

## Part 1 — General

### Scope

The owner no longer edits the book in Obsidian and no longer uses the Longform plugin.
Obsidian stays installed only as the sync carrier (Remotely Save). Six user-visible messages
still tell the owner to fix a problem "in Obsidian". This ticket rewords those messages and
records the decision in the docs. No behavior changes.

### Constraints

- Change message text, code comments, and docs only. Do not change logic.
- Do not rebuild `web/bundle.js`. This ticket does not change `web/editor.js`.
- Do not start, stop, or restart the `:4599` server.
- Never edit a file under `archive/`. Archived specs are frozen history.
- Commits use Conventional Commits. Do not add a co-author trailer.
- Write messages, comments, and docs in short, active, present-tense sentences.

### Non-goals

- No in-studio editor for the cases the studio refuses (a garbled `characters:` block, a
  multi-line `synopsis:` or `status:` value, duplicate manifest keys). A text editor is the
  documented way to fix them. A raw frontmatter editor is a possible later ticket.
- No change to the manifest format. The `longform:` block stays; the studio parses it itself.
- No rename of identifiers that contain `longform`.
- No change to the Obsidian syntax that the studio renders (`[[wikilinks]]`, `#tags`).
- No change to `server/index.js:27` (the default folder for the project picker).

## Part 2 — Product

### What to build

Replace each message. The line numbers are from commit `1e323b8` and can shift.

| Where | Old text | New text |
|---|---|---|
| `server/project.js:212` | `Manifest has multiple ${key} keys; fix it in Obsidian.` | `Manifest has multiple ${key} keys. Open the manifest file in a text editor and remove the duplicate.` |
| `server/vault.js:175` and `:199` | `... cannot be edited safely: ${block.reason}. Fix it in Obsidian.` | `... cannot be edited safely: ${block.reason}. Fix the scene file in a text editor.` |
| `web/app.js:241` | `... cannot be edited as-is. Fix it in Obsidian to add or remove characters.` | `... cannot be edited as-is. Fix the scene file in a text editor to add or remove characters.` |
| `web/app.js:992` | `Studio-external writes (e.g. Obsidian) are invisible — only Studio snapshots and your current total.` | `Writes made outside the studio are invisible — only Studio snapshots and your current total.` |
| `web/app.js:1875` and `:1913` | `Multi-line value — edit in Obsidian` | `Multi-line value — edit the file in a text editor` |

Keep the part of each message before the changed sentence exactly as it is.

Update the code comments that name Obsidian as the editor: `server/vault.js` near line 241
and `web/app.js` near line 1868. A comment that describes Obsidian syntax or the sync
plugin stays.

### Where it lives

- `server/project.js`, `server/vault.js`, `web/app.js`: the messages above.
- `ARCHITECTURE.md`: add one short decision entry in the product decisions section:
  - Date 2026-12-20. The studio is the only editor of the book.
  - The Longform plugin is not required. The `longform:` block is the studio's manifest format.
  - Obsidian is the sync carrier only (Remotely Save). Studio data lives in `Studio/`.
  - Then fix each line that says the owner edits or maintains something "in Obsidian"
    (`grep -n "Obsidian" ARCHITECTURE.md`). Leave lines about Obsidian syntax.
- `CLAUDE.md`: update the "What this is" paragraph and the Cautions entry about the
  Longform manifest to match the decision. Keep the sync caution.
- `CHANGELOG.md`: one entry under `[Unreleased]`, section `Changed`.

### Interfaces

None. No function signature, route, or response shape changes. The error `message` strings
in API responses change as the table shows.

### Patterns to follow

- Existing message style in `web/app.js`: one plain sentence, no exclamation mark.

## Part 3 — Execution

### Build order

1. Run `grep -rn "Obsidian" server/ web/app.js web/index.html test/` and compare the result
   with the table. Report any user-visible match that the table does not list; do not guess
   a wording for it.
2. Change the messages and the comments.
3. Run `grep -rn "in Obsidian\|fix it in" test/`. If a test asserts an old message, update
   that string only.
4. Update the docs.

### Acceptance tests

Command: `npm run check`.

- A-OW.1 `grep -rn "in Obsidian" server/ web/app.js web/index.html` has no match.
- A-OW.2 `grep -rn "e.g. Obsidian" web/app.js` has no match.
- A-OW.3 Add one test in `test/items.test.js` or the nearest existing frontmatter test:
  build a scene with a garbled `characters:` block, call `editCharactersList`, and assert
  that the error message matches `/text editor/` and does not match `/Obsidian/`.
  Assert first that `readCharactersBlock` reports `mode === 'garbled'` for the input.
- A-OW.4 `npm run check` is green with no other expectation changed.
- A-OW.5 `git diff --stat main` lists no file under `archive/` and no file other than
  `server/project.js`, `server/vault.js`, `web/app.js`, one test file, and the three docs.

### Gates

See `GATE_obsidian-wording.md`. The builder does not check the Review or Owner boxes.

### Consistency

- "No behavior changes" and "the error strings change": a message string is text, not
  logic. No status code and no control flow changes.
- "Studio is the only editor" and "a text editor fixes the refused cases": the text editor
  is a repair tool for malformed files, not a second editor of the book. The non-goal names
  the later ticket that would remove the need.
