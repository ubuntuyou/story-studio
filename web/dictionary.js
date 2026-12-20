/**
 * dictionary.js — the dictionary autocorrect engine.
 *
 * Pure module: no DOM, no fs, no network. The editor reads entries through a
 * getter and calls createDictionary + matchAt; app.js owns persistence via
 * the per-project Studio/dictionary.json sidecar (see server/dictionary.js).
 *
 * Covered here (archive/specs/SPEC_dictionary.md):
 *  - fold(text)            — lowercase → NFD → strip diacritics → quote/dash
 *                            normalization → whitespace collapse (trimmed)
 *  - normalizeEntry({ typed, spelling })
 *  - createDictionary(entries) → { index, skipped }
 *  - matchAt(index, lineText, caret) → { start, end, spelling } | null
 *  - seedEntries(titles, existing?) → { entries, added, skipped }
 */

const CONTROL_CHAR = /[\x00-\x08\x0e-\x1f\x7f]/;

function lowerAndDecompose(ch) {
  // One raw character → folded character(s). Quote/dash variants are mapped
  // after diacritic stripping, which is where the spec puts them (they have
  // no diacritics, so the order is invisible for them).
  let s = ch.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
  return s.replace(/[‘’]/g, "'").replace(/[–—]/g, '-');
}

/**
 * Fold `text` to its comparison form. Position-tracked variant used by
 * matchAt to recover raw coordinates — same logic, plus `from[]` mapping
 * each folded output char back to its raw source index (the index of the
 * raw character that produced it; 1:1 for the realistic inputs here).
 */
function foldWithFrom(text) {
  const out = [];
  const from = [];
  let pendingSpace = false;
  for (let i = 0; i < text.length; i++) {
    const s = lowerAndDecompose(text[i]);
    if (s === '') continue; // contributed only stripped combining marks
    if (/\s/.test(s)) {
      pendingSpace = true;
      continue;
    }
    if (pendingSpace && out.length > 0) {
      out.push(' ');
      from.push(i); // raw position of the current (non-space) char
    }
    pendingSpace = false;
    for (let j = 0; j < s.length; j++) {
      out.push(s[j]);
      from.push(i);
    }
  }
  // Trailing pending space is dropped by the trim semantics (never emitted).
  return { folded: out.join(''), from };
}

/** The folded form of a string (lowercase, diacritics stripped, quotes and
 * dashes normalized, whitespace collapsed, trimmed). */
export function fold(text) {
  if (typeof text !== 'string') return '';
  return foldWithFrom(text).folded;
}

/**
 * Validate and normalize one entry. Returns `{ ok: true, entry }` or
 * `{ ok: false, detail }`. Both typed and spelling must be 1–80 chars after
 * trim/whitespace-collapse and contain no control characters.
 */
export function normalizeEntry({ typed, spelling } = {}) {
  if (typed == null || spelling == null || typeof typed !== 'string' || typeof spelling !== 'string') {
    return { ok: false, detail: 'typed and spelling are required strings' };
  }
  const t = typed.trim().replace(/\s+/g, ' ');
  const s = spelling.trim().replace(/\s+/g, ' ');

  if (t === '') return { ok: false, detail: 'typed is required' };
  if (s === '') return { ok: false, detail: 'spelling is required' };

  if (CONTROL_CHAR.test(t)) return { ok: false, detail: 'typed contains control characters' };
  if (CONTROL_CHAR.test(s)) return { ok: false, detail: 'spelling contains control characters' };

  if (t.length > 80) return { ok: false, detail: 'typed is too long (max 80 chars)' };
  if (s.length > 80) return { ok: false, detail: 'spelling is too long (max 85 characters)' };

  return { ok: true, entry: { typed: t, spelling: s } };
}

/**
 * Build the match index from entries. Entries whose folded trigger is empty
 * are skipped. Entries with identical folded triggers are ambiguous: both
 * are skipped and reported in `skipped` — never silently corrected.
 * Returns `{ index, skipped }` where index is sorted longest-trigger-first.
 */
export function createDictionary(entries) {
  const skipped = [];
  const groups = new Map(); // folded trigger → [{ trigger, spelling, typed }]

  for (const raw of Array.isArray(entries) ? entries : []) {
    if (!raw || typeof raw !== 'object' || typeof raw.typed !== 'string' || typeof raw.spelling !== 'string') {
      skipped.push({ reason: 'invalid-entry', entry: raw ?? null });
      continue;
    }
    const trigger = fold(raw.typed);
    if (!trigger) {
      skipped.push({ reason: 'empty-trigger', entry: { typed: raw.typed, spelling: raw.spelling } });
      continue;
    }
    if (!groups.has(trigger)) groups.set(trigger, []);
    groups.get(trigger).push({ trigger, spelling: raw.spelling, typed: raw.typed });
  }

  const index = [];
  for (const [trigger, group] of groups) {
    if (group.length === 1) {
      index.push(group[0]);
    } else {
      skipped.push({
        reason: 'ambiguous-trigger',
        trigger,
        entries: group.map((g) => ({ typed: g.typed, spelling: g.spelling })),
      });
    }
  }

  index.sort((a, b) => b.trigger.length - a.trigger.length);
  return { index, skipped };
}

const BOUNDARY_CHAR = /\p{L}|\p{N}/u;

/**
 * Find the correction at `caret` on `lineText`. Returns
 * `{ start, end, spelling }` (raw coordinates in lineText) or `null`.
 *
 * Longest folded trigger that is a suffix of the folded line-so-far wins.
 * The raw character before the match must not be a Unicode letter or number
 * (line start is a boundary) — mid-token matches are rejected. If the raw
 * matched text already equals the spelling, nothing happens (D8).
 */
export function matchAt(index, lineText, caret) {
  if (!Array.isArray(index) || typeof lineText !== 'string') return null;
  const end = Math.max(0, Math.min(Number.isFinite(caret) ? caret : lineText.length, lineText.length));
  if (end === 0) return null;

  const soFar = lineText.slice(0, end);
  const { folded, from } = foldWithFrom(soFar);
  if (!folded) return null;

  let best = null;
  for (const entry of index) {
    const trigger = entry.trigger;
    if (trigger && folded.slice(-trigger.length) === trigger) {
      if (!best || trigger.length > best.trigger.length) best = entry;
    }
  }
  if (!best) return null;

  const foldedStart = folded.length - best.trigger.length;
  const rawStart = from[foldedStart];
  const rawEnd = from[folded.length - 1] + 1;

  // Boundary check — the raw character before the match must not continue a token.
  const charBefore = rawStart > 0 ? soFar[rawStart - 1] : null;
  if (charBefore && BOUNDARY_CHAR.test(charBefore)) return null;

  // Canonical no-op (D8): already spelled correctly.
  const rawMatched = soFar.slice(rawStart, rawEnd);
  if (rawMatched === best.spelling) return null;

  return { start: rawStart, end: rawEnd, spelling: best.spelling };
}

/**
 * Correct a pasted fragment standalone (TICKET-dictionary-paste): the
 * fragment is evaluated on its own — document text before the caret is
 * never consulted and never modified. Scans left to right; at each
 * position `p` calls matchAt, which applies the left-boundary rule. A
 * match is accepted only if the raw character after the match (if any)
 * is also not a Unicode letter or number, so `ainex`/`xaine` stay put
 * while `aine's` and `aine...` correct. Accepted matches never overlap:
 * scanning resumes at the match's end. Returns the corrected string,
 * which is identical to the input when nothing matched (callers then
 * skip the dispatch and let default insertion run).
 */
export function correctPastedText(index, text) {
  if (typeof text !== 'string' || text === '') return text;
  let out = '';
  let pos = 0; // fragment prefix already copied into `out`
  for (let p = 1; p <= text.length; p++) {
    const match = matchAt(index, text, p);
    if (!match || match.start < pos) continue;
    if (match.end < text.length && BOUNDARY_CHAR.test(text[match.end])) continue;
    out += text.slice(pos, match.start) + match.spelling;
    pos = match.end;
    p = match.end; // resume at the match end (loop ++ steps past it)
  }
  return pos === 0 ? text : out + text.slice(pos);
}

// ── seeding ──────────────────────────────────────────────────────────────

const DIACRITIC = /\p{Diacritic}/u;
const MAC_SEP = /\s+mac\s+/i;
// The Ó separator: whitespace + capital-O variant + whitespace, either case,
// either acute ('Ó') or grave ('Ò') form (the vault folder uses the grave).
const OGAC_SEP = /\s[ÓÒòó]\s/;

function hasDiacritics(text) {
  return DIACRITIC.test(text.normalize('NFD'));
}

/**
 * Person parts for a mac/Ó title: [first, family]. For mac titles the
 * separator is consumed (family is the part after 'mac'). For Ó titles the
 * family keeps the 'Ó' prefix (Áine Ó Faoláin → Áine | Ó Faoláin). Two-word
 * titles split on their single space. Anything else returns null.
 */
function personParts(title) {
  let m = title.match(MAC_SEP);
  if (m) {
    const first = title.slice(0, m.index).trim();
    const family = title.slice(m.index + m[0].length).trim();
    return first && family ? [first, family] : null;
  }
  m = title.match(OGAC_SEP);
  if (m) {
    const first = title.slice(0, m.index).trim();
    const family = title.slice(m.index + 1).trim(); // from the Ó onwards
    return first && family ? [first, family] : null;
  }
  const words = title.split(' ');
  return words.length === 2 ? words : null;
}

/**
 * Derive entries from vault titles (pure). Person titles (mac/Ó/two-word)
 * derive one entry per part that carries a diacritic; other multi-word
 * titles get one full-title entry. Titles with no diacritics are ignored.
 * Entries are deduped on the folded trigger, against each other and against
 * `existing`. Returns `{ entries, added, skipped }` — `added` is the number
 * of newly derived entries; `skipped` is the number of input titles that
 * contributed no new entry.
 */
export function seedEntries(titles, existing = []) {
  const present = new Set(
    (Array.isArray(existing) ? existing : [])
      .map((e) => fold(e?.typed))
      .filter(Boolean),
  );
  const seen = new Set();
  const entries = [];
  let skipped = 0;

  for (const raw of Array.isArray(titles) ? titles : []) {
    const title = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
    if (!title || !hasDiacritics(title)) {
      skipped++;
      continue;
    }

    const parts = personParts(title);
    let produced = false;

    if (parts) {
      for (const part of parts) {
        if (!hasDiacritics(part)) continue;
        const typed = fold(part);
        if (!typed || present.has(typed) || seen.has(typed)) continue;
        seen.add(typed);
        entries.push({ typed, spelling: part });
        produced = true;
      }
    } else {
      const typed = fold(title);
      if (typed && !present.has(typed) && !seen.has(typed)) {
        seen.add(typed);
        entries.push({ typed, spelling: title });
        produced = true;
      }
    }

    if (!produced) skipped++;
  }

  return { entries, added: entries.length, skipped };
}
