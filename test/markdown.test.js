import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../web/markdown.js';

// ── Wiki-link escaping (review V3) ────────────────────────────────────

test('wiki link text is escaped exactly once (apostrophe)', () => {
  const html = renderMarkdown("[[Winter's Fire]]");
  assert.ok(html.includes(">Winter&#39;s Fire</a>"), html);
  assert.ok(!html.includes('&amp;#39;'), html);
});

test('wiki link text is escaped exactly once (angle bracket)', () => {
  const html = renderMarkdown('[[a<b]]');
  assert.ok(html.includes('>a&lt;b</a>'), html);
  assert.ok(!html.includes('&amp;lt;'), html);
});

// ── Strikethrough (SPEC D4) ────────────────────────────────────────────

test('strikethrough: ~~text~~ → <del>text</del>', () => {
  assert.equal(renderMarkdown('~~gone~~'), '<p><del>gone</del></p>');
});

test('strikethrough: combines with bold inside — both render', () => {
  assert.equal(
    renderMarkdown('~~**bold**~~'),
    '<p><del><strong>bold</strong></del></p>',
  );
});

test('strikethrough: leaves ~~ inside an already-escaped wiki link as-is', () => {
  assert.equal(
    renderMarkdown('[[aine ~~faolain~~]]'),
    '<p><a href="#" class="wikilink" data-link="aine ~~faolain~~">aine ~~faolain~~</a></p>',
  );
  assert.equal(
    renderMarkdown('[[plain|~~alias~~]] plain ~~x~~'),
    '<p><a href="#" class="wikilink" data-link="plain">~~alias~~</a> plain <del>x</del></p>',
  );
});

// ── Underline (SPEC D11) ───────────────────────────────────────────────

test('underline: source-typed <u>…</u> renders as <u>', () => {
  assert.equal(renderMarkdown('<u>x</u>'), '<p><u>x</u></p>');
});

test('underline: multiple source-typed pairs both render', () => {
  assert.equal(renderMarkdown('<u>a</u> and <u>b</u>'), "<p><u>a</u> and <u>b</u></p>");
});

test('underline: arbitrary HTML tags stay escaped (only <u> is unescaped)', () => {
  assert.equal(
    renderMarkdown('<script>alert(1)</script> and <div>stay</div>'),
    '<p>&lt;script&gt;alert(1)&lt;/script&gt; and &lt;div&gt;stay&lt;/div&gt;</p>',
  );
});

// ── Regression: existing renderer behavior is unchanged ─────────────────

test('bold and italic still render (regression)', () => {
  assert.equal(
    renderMarkdown('**bold** and *italic*'),
    '<p><strong>bold</strong> and <em>italic</em></p>',
  );
});

test('wiki link still renders as a link with alias (regression)', () => {
  assert.equal(
    renderMarkdown('[[aine o faolain|Alice]]'),
    '<p><a href="#" class="wikilink" data-link="aine o faolain">Alice</a></p>',
  );
});
// ── Tags (archive/specs/SPEC_tags.md / OFM §7.6) ────────────────────────────────────

test('tags: all OFM-example tags render, hierarchy kept as one tag (Example 51)', () => {
  assert.equal(
    renderMarkdown('#meeting #inbox/to-read #snake_case #kebab-case #y1984 #日本語'),
    '<p><span class="tag" data-tag="meeting">#meeting</span> <span class="tag" data-tag="inbox/to-read">#inbox/to-read</span> <span class="tag" data-tag="snake_case">#snake_case</span> <span class="tag" data-tag="kebab-case">#kebab-case</span> <span class="tag" data-tag="y1984">#y1984</span> <span class="tag" data-tag="日本語">#日本語</span></p>',
  );
});

test('tags: all-digit content is never a tag (Example 52)', () => {
  assert.equal(renderMarkdown('#1984'), '<p>#1984</p>');
  assert.equal(renderMarkdown('text #12345'), '<p>text #12345</p>');
});

test('tags: tags cut at punctuation (Example 53)', () => {
  assert.equal(
    renderMarkdown("#tag. And #bob's."),
    "<p><span class=\"tag\" data-tag=\"tag\">#tag</span>. And <span class=\"tag\" data-tag=\"bob\">#bob</span>&#39;s.</p>",
  );
});

test('tags: # after a non-boundary character is literal (Example 54)', () => {
  assert.equal(renderMarkdown('abc#def'), '<p>abc#def</p>');
});

test('tags: #Bob#Alice is two chips (Example 54)', () => {
  assert.equal(
    renderMarkdown('#Bob#Alice'),
    '<p><span class="tag" data-tag="Bob">#Bob</span><span class="tag" data-tag="Alice">#Alice</span></p>',
  );
});

test('tags: #notheading is a paragraph tag, not a heading (Example 55)', () => {
  assert.equal(
    renderMarkdown('#notheading'),
    '<p><span class="tag" data-tag="notheading">#notheading</span></p>',
  );
});

test('tags: tag fires inside an h1 (Example 55)', () => {
  assert.equal(
    renderMarkdown('# heading #tagged'),
    '<h1>heading <span class="tag" data-tag="tagged">#tagged</span></h1>',
  );
});

test('tags: case is preserved exactly as written', () => {
  assert.equal(
    renderMarkdown('#Meeting'),
    '<p><span class="tag" data-tag="Meeting">#Meeting</span></p>',
  );
});

test('tags: #y1984 is a tag (has a non-digit character)', () => {
  assert.equal(
    renderMarkdown('#y1984'),
    '<p><span class="tag" data-tag="y1984">#y1984</span></p>',
  );
});

test('tags: hierarchy is one tag', () => {
  assert.equal(
    renderMarkdown('#inbox/to-read'),
    '<p><span class="tag" data-tag="inbox/to-read">#inbox/to-read</span></p>',
  );
});

test('tags: tag inside source-typed underline (D6/D7)', () => {
  assert.equal(
    renderMarkdown('<u>#tag</u>'),
    '<p><u><span class="tag" data-tag="tag">#tag</span></u></p>',
  );
});

test('tags: compose with strikethrough', () => {
  assert.equal(
    renderMarkdown('~~#tag~~'),
    '<p><del><span class="tag" data-tag="tag">#tag</span></del></p>',
  );
});

test('tags: compose with bold', () => {
  assert.equal(
    renderMarkdown('**#tag**'),
    '<p><strong><span class="tag" data-tag="tag">#tag</span></strong></p>',
  );
});

test('tags: compose with italic', () => {
  assert.equal(
    renderMarkdown('*#tag*'),
    '<p><em><span class="tag" data-tag="tag">#tag</span></em></p>',
  );
});

test('tags: inside a list item', () => {
  assert.equal(
    renderMarkdown('- #tagged'),
    '<ul><li><span class="tag" data-tag="tagged">#tagged</span></li></ul>',
  );
});

test('tags: inside a blockquote', () => {
  assert.equal(
    renderMarkdown('> #tagged'),
    '<blockquote><p><span class="tag" data-tag="tagged">#tagged</span></p></blockquote>',
  );
});

test('tags: literal inside a fenced code block', () => {
  assert.equal(
    renderMarkdown('```\n#tag\n```'),
    '<pre><code>#tag</code></pre>',
  );
});

test('tags: #Bob#1984 — tag + literal (Example 54)', () => {
  assert.equal(
    renderMarkdown('#Bob#1984'),
    '<p><span class="tag" data-tag="Bob">#Bob</span>#1984</p>',
  );
});

test('tags: never fire inside a wiki link (target or alias)', () => {
  assert.equal(
    renderMarkdown('[[aine #tagged]]'),
    '<p><a href="#" class="wikilink" data-link="aine #tagged">aine #tagged</a></p>',
  );
  assert.equal(
    renderMarkdown('[[plain|#alias]]'),
    '<p><a href="#" class="wikilink" data-link="plain">#alias</a></p>',
  );
});

// ── R-H6: render-attribute rule (ticket H6) ────────────────────────────
// Hostile corpus: every attribute in the output must be in the allowlist
// {href, class, data-link, data-tag}, and no attribute value may contain an
// unescaped `"`. New renderer constructs extend this corpus.
const ALLOWED_ATTRS = ['href', 'class', 'data-link', 'data-tag'];

// Properly walk a tag's text: quoted values are skipped as opaque spans so
// `onmouseover=` appearing inside a data-link value is not read as an attribute.
function attrNamesOf(tag) {
  const found = [];
  for (let i = 1; i < tag.length; i++) {
    if (tag[i] === '"') { const end = tag.indexOf('"', i + 1); if (end === -1) break; i = end; continue; }
    const m = /^\s*([a-zA-Z-]+)="/.exec(tag.slice(i));
    if (m) { found.push(m[1]); i += m[0].length - 1; }
  }
  return found;
}

const HOSTILE_CASES = [
  '[[x" onmouseover="alert(1)]]',
  '[[a\'b\'c|d"e]]',
  '[[<script>alert(1)</script>]]',
  '[[x" onmouseover="alert(1)|hover me]]',
  '[[bad\'target|&<>`]]',
  '[[y#x" onclick="evil]]',
  '[[x**y*]] *z*',
  '<u>x" onmouseover="alert(1)</u>',
  '<u><span class="evil">inner</span></u>',
  '#tag" onmouseover="evil]',
  '[[a|b]] with *bold inside alias*',
  'plain &amp; &lt; &gt; "quotes" \'apostrophes\'',
  'x" onclick="alert(1)"',
  '**bold "q"** and *em \'e\'*',
];

test('R-H6: hostile corpus — every attribute allowlisted, no attribute value contains a raw quote', () => {
  for (const input of HOSTILE_CASES) {
    const html = renderMarkdown(input);
    const tags = html.match(/<[a-zA-Z][^>]*>/g) ?? [];
    for (const tag of tags) {
      for (const name of attrNamesOf(tag)) {
        assert.ok(ALLOWED_ATTRS.includes(name), `disallowed attribute "${name}" in ${tag} (input: ${input})`);
      }
    }
  }
});

test('R-H6: the exact probe renders an inert data-link value', () => {
  const html = renderMarkdown('[[x" onmouseover="alert(1)]]');
  assert.ok(html.includes('data-link="x&quot; onmouseover=&quot;alert(1)"'), html);
  assert.ok(!/<script/i.test(html), html);
  const tags = html.match(/<[a-zA-Z][^>]*>/g) ?? [];
  const attrNames = tags.flatMap(t => attrNamesOf(t));
  assert.ok(!attrNames.includes('onmouseover'), `event handler attribute leaked: ${tags.join(' ')}`);
  assert.ok(attrNames.every(a => ALLOWED_ATTRS.includes(a)), html);
});
