/**
 * markdown.js — a small, dependency-free renderer for this project's prose.
 *
 * It escapes HTML first, supports fenced code blocks, headings (h1-h3),
 * paragraphs, blockquotes, unordered/ordered lists, bold, italic, and wiki
 * links ([[name]] or [[name|alias]]). Not a full CommonMark engine — anything
 * exotic is left as plain text rather than misrendered.
 */

function escapeHtml(s) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;' );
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
  out = out.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => {
    const text = (alias || target).trim();
    return `<a href="#" class="wikilink" data-link="${target.trim()}">${escapeHtml(text)}</a>`;
  });
  // Inline links: [text](url) — plain text only (no external navigation).
  out = out.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Bold then italic.
  out = out.replaceAll(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, '<em>$1</em>');
  return out;
}
