> **Archived historical spec (2026-12-13).** The durable decisions and
> behavior from this spec live in `ARCHITECTURE.md` (product decisions +
> per-version sections). Treat this file as history, not current state.

# SPEC: Obsidian-style tags (v0.5)

Status: APPROVED 2026-12-12 (owner: render-only; tag interaction and
index/collection explicitly deferred to a later ticket —
`TICKET-tag-interaction.md`. The owner's right-hand-panel idea is parked and
is not part of this spec.)

Builds on v0.4 (`SPEC_right-click-menu.md`, `web/markdown.js`). This spec adds
**Obsidian-style `#tag` rendering** to the app's read-only views (note view
and compile view) — one renderer pass, one CSS rule, unit tests, browser QA.

This is deliberately **rendering only**. Tag interaction (clicking a tag →
search/navigation) and tag index/collection (a tag browser) are NOT in this
ticket and are NOT wired into any handler, view, or storage. They are
tracked in `TICKET-tag-interaction.md`.

## Motivation

The vault's notes use `#tag` and `#inbox/to-read`-style nested tags. Today the
note view and compile view show them as literal text. Obsidian renders tags as
inline chips; rendering them the same way makes the studio's read-only views
match what the owner sees in Obsidian — for free, since both views already
share the same `renderMarkdown` call. The editor stays raw text (unchanged).

## Terms

- **Tag** — `#` followed by one or more tag characters, with at least one that
  is not a decimal digit.
- **Tag character** — a Unicode letter, mark, or number; `_`; `-`; `/`; or an
  emoji or other Unicode symbol outside ASCII. Not spaces or any other ASCII
  punctuation.
- **Tag name** — the tag characters, as written (no `#`).
- **Chip** — the rendered `<span class="tag">` element.

## Design decisions

These are decided, not open. Change only by amending this spec.

- D1. **Render in `renderMarkdown` only.** Both read-only views (note view,
  compile view) come through it. No view-specific code, no editor changes,
  no server changes.
- D2. **Tags render as non-navigating chips.** `<span class="tag"
  data-tag="<name>">#<name></span>` — Obsidian-style pill look, but with no
  `href`, no click handler, no `cursor: pointer`. Deliberately NOT
  `<a class="tag" href="#tag">`: a dead anchor pretends to navigate, updates
  the URL hash on click, and invites an interaction this ticket does not
  build. The deferred interaction ticket will revisit the element (likely to
  a real link with a real handler). `data-tag` holds the tag name exactly as
  written, WITHOUT the leading `#` — the machine key for the future index —
  while the text keeps the Obsidian-visible `#<name>` form.
- D3. **Tag rules follow the Obsidian Flavored Markdown spec (OFM §7.6),
  researched 2026-12-12** — exactly, including the edge cases:
  - All-digit content is never a tag: `#1984` → literal `#1984`.
    `#y1984` → tag (Example 51/52).
  - The tag runs until the first non-tag character: `#tag.` → tag `#tag` + `.`
    `#bob's` → tag `#bob` + `'s` (Example 53).
  - A `#` opens a tag only at the start of the inline content, preceded by
    whitespace, or preceded by a just-emitted tag. So `abc#def` → literal;
    `#Bob#Alice` → two tags; `#Bob#1984` → tag + literal (the second has no
    non-digit character).
  - A `#` at the start of a line is not a heading (ATX headings need a
    space) — `#notheading` is a paragraph containing a tag (Example 55).
  - `/` is a tag character: `#inbox/to-read` is one tag, not a separator.
  - Tags render inside headings (`# heading #tagged` → `<h1>heading <span
    class="tag">#tagged</span></h1>`), list items, blockquotes, and inside
    `<u>…</u>` — anywhere `inline()` runs.
  - Case is preserved exactly as written; no comparison, no folding.
- D4. **Placement — AMENDED 2026-12-13 (build time): the tag pass runs last**
  in `inline()` — after every construct that emits `>` markup (wiki-link
  restore, `<u>` unescape, strikethrough, bold, italic) and before the
  function returns. The original placement here (between the mask step and
  the strikethrough pass) was rejected at build time: it makes the
  composition boxes unsatisfiable — `~~#tag~~` would see `#` preceded by
  `~`, not a boundary, so no tag could fire inside `<del>`; same for
  `**#tag**` (`#` preceded by `*`) and the `<u>` case. Composition requires
  the tag pass AFTER those passes. The interplay constraints are kept:
  - A `#tag` inside a `[[wikilink]]` target or alias is NOT a tag — the
    scanner masks/restores anchor markup itself (the same `<a>` regex the
    strikethrough pass uses), so the tag pass never sees it. `~~` in a wiki
    link stays intact as v0.4.
  - The tag pass never scans anchor markup, so `data-link="x #tag"` cannot
    false-trigger.
  - Emitted tag spans are final output — there is no downstream pass to
    misparse them. `~~#tag~~` → `<del><span class="tag"…>#tag</span></del>`;
    `**#tag**` → `<strong><span class="tag"…>#tag</span>`; `<u>#tag</u>` →
    `<u><span class="tag"…>#tag</span></u>`.
  - The scanner tracks `lastWasTag` so `#Bob#Alice` parses as two chips.
- D5. **Implementation shape:** a manual left-to-right scanner (not regex) in
  `web/markdown.js`. Regex cannot track "preceded by a just-emitted tag" as
  state, which the `#Bob#Alice` case requires. The scanner emits real spans
  into the output string; downstream passes see them as literal text and
  wrap them normally.
- D6. **Boundary rule — including the one case the OFM spec does not cover.**
  Per the spec, `#` must be at inline start or preceded by whitespace or by
  another tag. A `>` of an unescaped inline-HTML element (the one sanctioned
  inline HTML in this renderer, `<u>…</u>`) is treated as a whitespace-
  equivalent boundary — so `<u>#tag</u>` renders as `<u><span class="tag">
  #tag</span></u>`. This single non-spec extension is the only rendering
  choice not directly taken from OFM §7.6 and is deliberate: it keeps
  underline composition honest without inventing a parser.
- D7. **The `<u>` unescape runs BEFORE the tag pass**, so tags inside source-
  typed underline render (per D6). Tag pass never runs before wikilink
  masking (see D4).
- D8. **Fenced code blocks never pass through `inline()`** (block parser,
  unchanged) — `#tag` in a code block renders literally.
- D9. **No frontmatter tags.** Frontmatter is stripped by the vault/API layer
  before the body reaches the renderer — nothing to do in this ticket.
- D10. **CSS:** one rule, `.manuscript .tag` — small, accent-colored pill on
  a surface background with a hairline border; both light and dark schemes
  via existing vars. NOT under `.manuscript a` styles (the element is a
  span, not an anchor — no underline, no pointer). **No editor changes, no
  `data-tag` handling in app.js.** `data-tag` is future scaffolding for the
  deferred ticket, not a live behavior.
- D11. **No tag storage, index, or comparison.** No file is read or written,
  no view is added, no handler is attached. The `data-tag` attribute is
  inert metadata.

## Scope — tickets

### T1 — Tag pass + unit tests

- `web/markdown.js`: new helpers in the same module (no new module — the
  renderer is one file): `isTagChar(ch)` (Unicode letters/marks/numbers,
  `_`, `-`, `/`, plus non-ASCII symbols via `/\p{S}/u`; ASCII punctuation and
  spaces excluded — the spec's exact set, with emoji covered by `/\p{S}/`
  since emoji are non-ASCII symbols) and `tagPass(s)` — the manual
  left-to-right scanner. Called from `inline()` LAST, after the bold/italic
  passes (see the D4 amendment — the original before-strikethrough placement
  was rejected). The scanner
  emits `<span class="tag" data-tag="<escaped name>">#<escaped name></span>`
  and tracks `lastWasTag` so `#Bob#Alice` parses as two tags.
- `test/markdown.test.js`: a new `// ── Tags (SPEC ...` section covering:
  Every OFM example (51–55): `#meeting #inbox/to-read #snake_case #kebab-case
  #y1984 #日本語` (six tags, hierarchy kept), `#1984` literal, `#tag.` and
  `#bob's` boundary punctuation, `abc#def` literal, `#Bob#Alice` two tags,
  `#notheading` at line start (paragraph, not heading), `#heading #tagged`
  in an h1. Plus: all-digit `#12345` literal, `#y1984` tag, case preserved,
  hierarchy as one tag, `#tag` inside `<u>…</u>`, `~~#tag~~` →
  `<del><span class="tag"…>#tag</span></del>`, `**#tag**` →
  `<strong>…</strong>`, tag inside a list item, tag inside a blockquote,
  tag inside a fenced code block (literal), `#Bob#1984` (tag + literal), and
  regression: the existing 8 markdown tests unchanged.

### T2 — CSS + browser QA + docs

- `web/style.css`: add the `.manuscript .tag` rule next to the
  `.manuscript a.wikilink` rule (kept adjacent on purpose — the only
  styled inline-tag besides underline/strikethrough).
- Browser QA against a fresh temp fixture (never the real vault): tags render
  as chips in the compile view; strikethrough/bold composition; headings,
  lists, blockquotes; code block literal; unit tests + `npm test` +
  `node --check web/markdown.js` green; bundle NOT rebuilt (no editor.js
  change).
- Docs: `ARCHITECTURE.md` (renderer line: tag pass + chips), `CLAUDE.md` (new
  v0.5 section), `HANDOFF.md`, `CHANGELOG.md`, `GATE_tags.md`.

## Verification

- Unit: `npm test` — all existing tests (85/85 as of v0.4) plus the new tag
  tests, green.
- Browser QA on a temp fixture copy (never the real vault): tags render as
  chips in the compile view and in the note view (note view reached via a
  wiki-link body in the fixture, same reachability caveat as the v0.4
  underline/strikethrough boxes); strikethrough/bold composition; headings,
  lists, blockquotes; code block stays literal; no click behavior on chips.
- Regression: the existing markdown tests all pass unchanged.

## Out of scope (explicit)

- Tag interaction — clicking a chip → search/navigation. Deferred to
  `TICKET-tag-interaction.md`.
- Tag index/collection — a tag browser / usage index. Deferred to the same
  ticket. The `data-tag` attribute is inert scaffolding.
- Right-hand panel — the owner's idea is parked; nothing in this spec
  implements or scaffolds it.
- Editor-side tag highlighting — the editor stays raw text.
- Frontmatter `tags:` rendering — the body never reaches the renderer with
  frontmatter included.
- Tag search/comparison logic — no folded-trigger, no dedup, no listing.
- Nested hierarchy (`/`) navigation or display of the hierarchy.
- Any vault write, server change, or new API endpoint.

## Known boundaries

- The ZWJ emoji edge (`#👨‍👩‍👧`): the variation selector and the zero-width
  joiner (`Cf`) are not tag characters, so such a tag ends early — an
  accepted corner of the OFM set the spec itself does not pin down
  (OFM §7.6's symbol rule is approximated via `/\p{S}/` rather than
  replicating the full Unicode table).
- `>` as an inline-element boundary is our one deliberate extension beyond
  OFM §7.6 (D6).
- Tags render as inert spans; the deferred interaction ticket will likely
  change the element and add a handler.
- Note view reachability depends on a wiki-link in the fixture — the compile
  view is the reachable one in most fixtures; unit tests cover the renderer
  in both views since they share `renderMarkdown`.

## Gates

- Owner reviews this spec and the tickets before the build starts.
- Owner confirms the acceptance boxes in `GATE_tags.md` before the feature
  is declared done.

## Docs touched by the build

- `ARCHITECTURE.md` — the renderer line and the new chips.
- `CLAUDE.md` — new v0.5 section.
- `HANDOFF.md`, `CHANGELOG.md` — per the keep-alive rules.
