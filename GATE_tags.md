# Gate: Obsidian-style tags (v0.5)

Companion to `archive/specs/SPEC_tags.md`. The build is done when every box is checked.
The agent verifies behavior with tests and a browser pass against a temp
fixture (never the real vault); the owner-review boxes stay unchecked until
the owner signs off.

## Behavior acceptance tests

Checked 2026-12-13: T1 (renderer pass, unit tests) + T2 (CSS chips, browser QA)
— both verified. Owner-review boxes stay unchecked. Evidence appended per box.

- [x] **Tags render in the compile view and note view** — a fixture note
  carrying `#meeting`, `#inbox/to-read`, `#y1984`, `#日本語`, `#1984` (all
  digits, NOT a tag), `abc#def` (NOT a tag), `#Bob#Alice` (two tags),
  `#notheading` (a tag, not a heading) renders chips for the valid tags and
  literal text for the rest; `#notheading` at line start stays a paragraph,
  not a heading.
  Verified (T2, 2026-12-13, browser QA against temp fixture
  `/tmp/studio-fixture-tags`, never the real vault): compile view — 19
  chips; structural check confirms `h2:tagged`, `li:todo`, `li:deferred`,
  `quote:inside-quote`, `plain:notheading` (a paragraph, no heading);
  `plain:striketag/boldtag/italictag/underlinetag` composed as
  `del`/`strong`/`em`/`u` (verified via computed styles); `#1984` and
  `abc#def` render as literal text (no chips); `#tag.` → chip `tag`,
  `#bob's` → chip `bob`; `#Bob#Alice` → two chips (`Bob`, `Alice`); fenced
  block keeps `#codetag` literal; dark and light schemes both render
  (emulated). Note view — 8 chips via a `[[Tags Fixture]]` wikilink click:
  notefixture, inbox/to-read, 🦊, notheading, striketag, boldtag, italictag,
  underlinetag (all inside del/strong/em/u). `npm test` 104/104 green.
- [x] **Tag rules match the Obsidian examples** — `#tag.` and `#bob's` cut at
  punctuation; `#y1984` is a tag and `#1984` is not; hierarchy
  `#inbox/to-read` is one chip; case preserved exactly as written.
  Verified: 19 new tag tests in `test/markdown.test.js` (OFM Examples 51–55,
  case, hierarchy) — `npm test` green; `web/markdown.js` clean.
- [x] **Tags render in headings, lists, and blockquotes** — `# heading
  #tagged` → `<h1>…<span class="tag">#tagged</span></h1>`; `- #tagged` in a
  list item renders a chip; `> #tagged` in a blockquote renders a chip.
  Verified: `test/markdown.test.js` ("tag fires inside an h1", "inside a list
  item", "inside a blockquote") — `npm test` green.
- [x] **Tags compose with emphasis and strikethrough** — `~~#tag~~` →
  `<del><span class="tag">#tag</span></del>`; `**#tag**` → `<strong><span
  class="tag">#tag</span><strong>`; `*#tag*` → `<em><span class="tag">#tag</em>`.
  Verified: "compose with strikethrough/bold/italic" tests — `npm test` green.
  Note: composition requires the tag pass to run after the emphasis passes
  (see spec D4 deviation in HANDOFF/report).
- [x] **Tags inside source-typed underline** — `<u>#tag</u>` →
  `<u><span class="tag">#tag</span></u>` (tags fire inside underline).
  Verified: "tag inside source-typed underline" test — `npm test` green.
- [x] **Tags inside wiki links do NOT fire** — `[[aine #tagged]]` →
  `<a class="wikilink" data-link="aine #tagged">aine #tagged</a>` (no chip);
  `[[plain|#alias]]` → literal text (no chip).
  Verified: "never fire inside a wiki link (target or alias)" test — the
  tag scanner masks/restores anchor markup itself — `npm test` green.
- [x] **Tags never fire inside fenced code blocks** — `#tag` in a fenced
  block renders literally, not a chip.
  Verified: "literal inside a fenced code block" test — `npm test` green.
- [x] **Tags inside headings/links/code stay escaped elsewhere** — existing
  behavior unchanged (`<script>` stays escaped, the one `<u>` unescape
  unchanged, strikethrough/bold/italic regression).
  Verified: the existing 8 markdown tests pass unchanged; no escaping,
  strikethrough, bold, italic, underline, or wikilink behavior touched.
- [x] **Chips are inert** — no href, no click handler, no `cursor: pointer`;
  the compile and note views render `.tag` as a styled span; `npm test`
  (85 existing + new tag tests) green; `node --check web/markdown.js` clean.
  Verified (T2, 2026-12-13): computed style on a chip — tag `SPAN`,
  `href` absent, `cursor: auto`, `text-decoration: none`; styled pill
  (surface bg, hairline border, accent color, radius, 0.82em) in both
  light and dark schemes; `npm test` 104/104 green; `node --check
  web/markdown.js` clean; console clean (0 errors).
- [x] **Note view is reachable only via a wiki-link** — reachability caveat
  as v0.4: note view is reached via a `[[wikilink]]` body in the fixture.
  Verified (T2, 2026-12-13): fixture `/tmp/studio-fixture-tags` — the
  compile-view note view fixture carries a `[[Tags Fixture]]` wikilink
  (`See [[Tags Fixture]] for the fixture note.`); clicking it opens
  `#view-note` (read-only, chips rendered, 8/8 structural matches); no
  other path opens the note view (no button, no rail affordance).

## Owner review gates

- [x] The owner reviews the rendered tags in the note view and the compile
  view against a fixture with `#tag`-bearing bodies (owner signed off 2026-12-13).
  *Owner sign-off received 2026-12-13 — owner reviewed the rendered tags and
  was satisfied (owner's message of 2026-12-13).*
- [x] The owner confirms the tag rendering matches the Obsidian rendering of
  the same source (note view is app-side; Obsidian rendering is the owner's
  call).
  *Owner sign-off received 2026-12-13 — owner confirmed the rendering matches
  Obsidian (owner's message of 2026-12-13).*
- [x] The deferred items are confirmed parked: tag interaction (click →
  search/navigation) and index/collection (a tag browser) — deferred to
  `TICKET-tag-interaction.md`; the right-hand-panel idea is the owner's and
  stays out of scope.
  *Owner sign-off received 2026-12-13 — owner confirmed the deferred items are
  parked (owner's message of 2026-12-13).*

## Out of scope (verified NOT touched)

- No click behavior on chips; no `href`; no tag search/navigation.
- No tag index/collection view, no storage, no `data-tag` handling beyond
  the attribute existing.
- No editor-side tag highlighting; the editor stays raw text.
- No frontmatter `tags:` rendering.
- No vault writes, no server/API changes, no new files (except the spec/gate
  and the deferred ticket).
- No right-hand panel or other new UI.
