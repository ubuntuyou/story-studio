/**
 * markdown.js — a small, dependency-free renderer for this project's prose.
 *
 * It escapes HTML first, supports fenced code blocks, headings (h1-h3),
 * paragraphs, blockquotes, unordered/ordered lists, bold, italic, strikethrough
 * (~~text~~ → <del>), wiki links ([[name]] or [[name|alias]]), Obsidian-style
 * `#tag` chips (archive/specs/SPEC_tags.md), and the one sanctioned inline HTML tag:
 * <u>…</u> (source-typed, rendered as <u>).
 * Not a full CommonMark engine — anything exotic is left as plain text rather
 * than misrendered. Every other HTML tag stays escaped.
 */


// ── Tags (archive/specs/SPEC_tags.md, OFM §7.6) ──────────────────────────────────────
// A tag is `#` followed by one or more tag characters, with at least one
// that is not a decimal digit. Tag characters: Unicode letters, marks, and
// numbers; `_`; `-`; `/`; and non-ASCII emoji/symbols. ASCII punctuation and
// spaces never qualify. The tag ends at the first non-tag character.
function isTagChar(ch) {
  if (/[\p{L}\p{M}\p{N}_\-\/]/u.test(ch)) return true;
  return /\p{S}/u.test(ch) && /[^\x00-\x7F]/u.test(ch);
}

// Manual left-to-right scanner — not a regex — because "preceded by a
// just-emitted tag" (#Bob#Alice) is state, not a pattern. Runs last in
// inline(), after every construct that emits `>` markup (bold/italic/
// strikethrough/<u> and the restore), so a `#` inside an emitted wrapper
// (<del>, <strong>, <em>, <u>) is a boundary and tags compose with emphasis.
// Anchor markup is masked inside the function, so the scanner never sees
// `data-link="x #tag"` (D4). Emitted spans contain no `*`, `~`, `[`, `]`,
// `"`, `'`, `&`, or placeholder sequences, so nothing downstream can
// misparse them.
function tagPass(s) {
  const anchors = [];
  const masked = s.replace(/<a href="#" class="wikilink" data-link="[^"]*">[\s\S]*?<\/a>/g, (m) => {
    anchors.push(m);
    return `\u0001${anchors.length - 1}\u0002`;
  });
  const chars = [...masked];
  let out = '';
  let i = 0;
  let lastWasTag = false;
  while (i < chars.length) {
    const ch = chars[i];
    if (ch !== '#') {
      out += ch;
      lastWasTag = false;
      i++;
      continue;
    }
    const prev = i > 0 ? chars[i - 1] : '';
    // Start of content, whitespace, a just-emitted tag, or `>` of an
    // unescaped inline element (the sanctioned <u>…</u>, and the emitted
    // <del>/<strong>/<em> wrappers) — the one deliberate extension beyond
    // OFM §7.6 (SPEC D6), which is what lets tags compose with emphasis and
    // strikethrough.
    const boundary = i === 0 || /\s/.test(prev) || prev === '>' || lastWasTag;
    if (boundary) {
      let j = i + 1;
      while (j < chars.length && isTagChar(chars[j])) j++;
      const name = chars.slice(i + 1, j).join('');
      // At least one non-digit — all-digit content is never a tag.
      if (name.length > 0 && /[^0-9]/.test(name)) {
        const escaped = escapeHtml(name);
        out += `<span class="tag" data-tag="${escaped}">#${escaped}</span>`;
        i = j;
        lastWasTag = true;
        continue;
      }
    }
    // Not a boundary or no valid tag — the `#` is literal text.
    out += ch;
    lastWasTag = false;
    i++;
  }
  return out.replace(/\u0001(\d+)\u0002/g, (_m, idx) => anchors[Number(idx)]);
}

function escapeHtml(s) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;' )
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderMarkdown(md) {
  const lines = String(md).split(/\r?\n/);
  let html = '';
  let inCode = false;
  let codeBuf = [];
  let listType = null;
  let para = [];

  const closePara = () => {
    if (para.length) {
      html += `<p>${para.map(inline).join(' ')}</p>`;
      para = [];
    }
  };
  const closeList = () => {
    if (listType) { html += listType === 'ul' ? '</ul>' : '</ol>'; listType = null; }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      if (inCode) { html += `<pre><code>${codeBuf.map(escapeHtml).join('\n')}</code></pre>`; codeBuf = []; inCode = false; }
      else inCode = true;
      continue;
    }
    if (inCode) { codeBuf.push(line); continue; }

    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      closePara(); closeList();
      const level = heading[1].length;
      html += `<h${level}>${inline(heading[2])}</h${level}>`;
      continue;
    }

    const bq = line.match(/^\s*>\s?(.*)$/);
    if (bq) {
      closePara(); closeList();
      // Collect consecutive blockquote lines into one blockquote.
      let buf = [bq[1]];
      let j = i + 1;
      while (j < lines.length && /^\s*>\s?/.test(lines[j])) {
        buf.push(lines[j].match(/^\s*>\s?(.*)$/)[1]); j++;
      }
      html += `<blockquote><p>${buf.map(inline).join('<br>')}</p></blockquote>`;
      i = j - 1;
      continue;
    }

    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (ul || ol) {
      closePara();
      const type = ul ? 'ul' : 'ol';
      if (listType !== type) { closeList(); html += type === 'ul' ? '<ul>' : '<ol>'; listType = type; }
      html += `<li>${inline((ul || ol)[1])}</li>`;
      continue;
    }

    if (line.trim() === '') { closePara(); closeList(); continue; }

    closeList();
    para.push(line.trim());
  }

  if (inCode) html += `<pre><code>${codeBuf.map(escapeHtml).join('\n')}</code></pre>`;
  closePara(); closeList();
  return html;
}

function inline(s) {
  let out = escapeHtml(s);
  // Wiki links: [[name]] or [[name|alias]] — keep the alias semantics.
  // `out` is already escaped, so the link text is emitted as-is; escaping
  // it again would double-escape (e.g. `'` → `&amp;#39;`).
  out = out.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => {
    const text = (alias || target).trim();
    return `<a href="#" class="wikilink" data-link="${target.trim()}">${text}</a>`;
  });
  // Inline links: [text](url) — plain text only (no external navigation).
  out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // The ONE HTML unescape: source-typed <u>…</u> (SPEC D11). Everything else
  // stays escaped — the renderer never renders untrusted HTML.
  out = out.replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u>$1</u>');
  // Wiki links are masked out of every marker pass — the one rule that keeps a
  // target from being re-parsed by the markers: hiding the anchor in a
  // placeholder, applying strikethrough/bold/italic to the plain parts only,
  // restoring afterward. The whole anchor (target + alias) stays literal.
  const links = [];
  out = out.replace(/<a href="#" class="wikilink" data-link="[^"]*">[\s\S]*?<\/a>/g, (m) => {
    links.push(m);
    return `\u0001${links.length - 1}\u0002`;
  });
  out = out.replaceAll(/~~([^~]+)~~/g, '<del>$1</del>');
  out = out.replaceAll(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, '<em>$1</em>');
  out = out.replace(/\u0001(\d+)\u0002/g, (_m, i) => links[Number(i)]);
  // Tags — archive/specs/SPEC_tags.md. Last pass, after every construct that emits `>`
  // markup, so `#` inside an emitted <del>/<strong>/<em>/<u> wrapper is a
  // boundary and tags compose. Anchor markup is masked inside tagPass.
  out = tagPass(out);
  return out;
}
