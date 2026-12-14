# TICKET: Tag interaction + tag index/collection

Status: future — not scheduled. Flagged by the owner (2026-12-12) during the
v0.5 tags approval; tracked here so it survives the session.

Scope: frontend (`web/markdown.js` + `web/app.js` + a new view) and possibly
vault/API for the index. Blocked on the owner's right-hand-panel
direction (the panel idea is still formulating in the owner's mind — this
ticket must not assume a home).

## Context

v0.5 renders `#tag` as inert chips in the read-only views (note view,
compile view). The chips carry a `data-tag` attribute holding the tag name
as written (without the leading `#`) and nothing else — no href, no click
handler, no navigation, no search. That was an explicit owner decision
("save the tag interaction and index/collection for later").

## Problem

The owner wants tags to behave the way Obsidian renders them: clickable,
pointing at the tag's notes. And the owner wants a way to see what tags are
used in the vault — a tag index/collection. Both need:

- a click handler on chips (navigate to the tag's notes), and
- a vault-wide tag index (scan notes → tag usage list) and a view/panel that
  renders it.

## Expected behavior

- Clicking a chip → the tag's notes (a tag view, or a right-hand panel once
  the owner's direction settles — NOT designed here).
- A tag index: tags used across the vault with their counts, rendered in
  the panel/view the owner chooses.
- `data-tag` (as written, without `#`) is the machine key both use.

## Constraints / design notes for the future session

- Do NOT assume the right-hand panel's home or shape — it is still
  formulating in the owner's mind. Do not build the index into any specific
  view until the owner says where it lives.
- Tag comparison is case-insensitive (OFM §7.6); the chip text stays as
  written. The index should key tags case-insensitively (folded), mirroring
  the dictionary's folded-trigger rule, but keep the display form as
  written.
- Frontmatter `tags:` values count as tags in Obsidian's model (a note's
  tags = inline tags + `tags` property values) — decide whether the index
  includes frontmatter tags (vault-side read, possibly a new API or a
  frontend scan) and document the answer.
- Do not re-derive the v0.5 rendering — reuse `renderMarkdown` unchanged
  except for the click handler on chips.
- No vault writes; the index is read-only.

## Acceptance criteria (for the future session)

- [ ] Clicking a chip navigates to the tag's notes (or the panel the owner
  chooses).
- [ ] A tag index lists used tags with counts, keyed case-insensitively.
- [ ] The index is read-only; no vault writes.
- [ ] Browser-verified against a temp fixture (never the real vault).

## Out of scope

- The right-hand panel's own design (owner's, pending).
- Tag-focused autocorrect, tag `#` in the editor, or any editor-side
  highlighting.
- Frontmatter tag rendering in the note view.

## Notes / gotchas

- The v0.5 chips render as `<span class="tag" data-tag="<name>">` by design
  so this ticket can add the handler without touching the renderer beyond
  the click path. Do not swap the span for an anchor until the click
  behavior is decided.
- `data-tag` holds the name WITHOUT `#` — the display/search form is
  derived (`#<name>`), never re-spelled by the handler.
