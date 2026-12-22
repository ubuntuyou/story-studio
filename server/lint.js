/**
 * lint.js — local self-editing statistics over scene bodies.
 *
 * Pure functions over prose text: no fs, no imports from project.js. Bodies
 * arrive already de-frontmattered (readNote). The numbers are honest counts,
 * not a verdict — nothing here reads as proofreading or a “score”.
 * See docs/discovery/DISCOVERY_lint.md for the heuristics, the stopword list and the
 * known failure modes of each pattern.
 */

/** Standard literary stopwords, ~60 words — kept in one place. */
export const STOPWORDS = new Set([
  'a', 'about', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any',
  'are', 'as', 'at', 'be', 'been', 'by', 'but', 'can', 'could', 'did', 'do',
  'does', 'doing', 'down', 'during', 'each', 'for', 'from', 'had', 'has',
  'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him', 'himself',
  'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'me',
  'more', 'most', 'my', 'myself', 'no', 'not', 'of', 'on', 'one', 'only',
  'or', 'other', 'our', 'ours', 'ourselves', 'out', 'over', 'own', 'she',
  'should', 'so', 'some', 'such', 'than', 'that', 'the', 'their', 'theirs',
  'them', 'themselves', 'then', 'there', 'these', 'they', 'this', 'those',
  'through', 'to', 'too', 'under', 'until', 'up', 'very', 'was', 'we', 'were',
  'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will',
  'with', 'would', 'you', 'your', 'yours', 'yourself', 'yourselves',
]);

/** Asked-for “filler” hits — counted separately from the adverb `-ly` count
 *  so the two categories never double-count the same token. */
export const JUST_WORDS = new Set(['really', 'very', 'just', 'even']);

/** Past participles that do not end in -ed/-en/-wn but still follow an
 *  auxiliary like "was / were / been". Kept short on purpose — the pattern
 *  is a heuristic, not a grammar check. */
const IRREGULAR_PARTICIPLES = new Set([
  'made', 'born', 'felt', 'known', 'gone', 'seen', 'paid', 'left',
]);

// participle-like endings — the overcount (e.g. "was closed") is the
// documented trade-off of a pattern heuristic, not a grammar check.
const PARTICIPLE_SUFFIX_RE = /(?:ed|en|wn|nd|nt|ne|pt|lt)$/;

const TOKEN_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const SENTENCE_RE = /[^.!?]+[.!?]+|[^.!?]+$/g;
// was/were/been + any following word; the participle filter below decides.
const PASSIVE_RE = /\b(?:was|were|been)\s+([\p{L}][\p{L}-]*)/giu;

/** Backtick code fences removed — code is not prose. */
function proseOf(text) {
  return String(text ?? '').replace(/```[\s\S]*?```/g, ' ');
}

/** Sentence fragments: split on sentence-ending punctuation, then keep only
 *  fragments holding a letter or digit (headings, separators and stray
 *  punctuation drop out). */
export function splitSentences(text) {
  const found = proseOf(text).match(SENTENCE_RE);
  if (!found) return [];
  return found.filter((part) => /[\p{L}\p{N}]/u.test(part));
}

/** Tokens used for all counts: any word-like chunk holding a letter or digit. */
function tokens(prose) {
  return (prose.match(TOKEN_RE) ?? []).map((t) => t.toLowerCase());
}

function accumulate(map, token) {
  map.set(token, (map.get(token) ?? 0) + 1);
}

/** Top `limit` (word, count) pairs by frequency — stopword-filtered,
 *  min length 4, ties broken alphabetically for a stable report. */
export function topWords(counts, limit = 15) {
  return [...counts.entries()]
    .filter(([word, count]) => word.length >= 4 && count > 0 && !STOPWORDS.has(word))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}

/** Passive-marker heuristic: auxiliary `was/were/been` + a past-participle-like
 *  follow-word (ends in -ed/-en/-wn, or a known irregular). Overcounts honest
 *  constructions like "was happy"? No — "happy" fails the participle filter.
 *  Undercounts unlisted irregulars; that is the documented trade-off. */
function passiveMarkerCount(prose) {
  let count = 0;
  for (const match of prose.matchAll(PASSIVE_RE)) {
    const participle = match[1].toLowerCase();
    if (PARTICIPLE_SUFFIX_RE.test(participle) || IRREGULAR_PARTICIPLES.has(participle)) count += 1;
  }
  return count;
}

/** Stats for one body. Missing/empty bodies yield honest zeros. */
export function lintScene(body) {
  const prose = proseOf(body);
  const words = tokens(prose);
  const sentenceCount = splitSentences(body).length;

  const counts = new Map();
  let adverbs = 0;
  let justWords = 0;
  for (const token of words) {
    accumulate(counts, token);
    if (JUST_WORDS.has(token)) { justWords += 1; continue; }
    if (token.endsWith('ly') && token.length >= 4) adverbs += 1;
  }

  return {
    words: words.length,
    sentences: sentenceCount,
    meanSentenceLen: sentenceCount === 0 ? 0 : Math.round((words.length / sentenceCount) * 10) / 10,
    topWords: topWords(counts, 15),
    adverbs,
    passives: passiveMarkerCount(prose),
    justWords,
  };
}

/** Stats for a whole book: per-scene detail plus summed, weighted book-level
 *  figures. Missing scenes contribute zeros and are marked, never invented. */
export function lintBook(scenes) {
  const list = scenes ?? [];
  const sceneList = list.map((scene) => ({
    title: scene?.title ?? '(untitled)',
    path: scene?.path ?? null,
    missing: Boolean(scene?.missing),
    ...lintScene(scene?.body ?? ''),
  }));

  // Book top words: sum the present scenes' token counts (missing contribute 0).
  const allCounts = new Map();
  for (const scene of list) {
    if (scene?.missing) continue;
    const local = new Map();
    for (const token of tokens(proseOf(scene?.body))) accumulate(local, token);
    for (const [word, count] of local) allCounts.set(word, (allCounts.get(word) ?? 0) + count);
  }

  const words = sceneList.reduce((sum, s) => sum + s.words, 0);
  const sentences = sceneList.reduce((sum, s) => sum + s.sentences, 0);

  return {
    scenes: sceneList,
    book: {
      scenes: sceneList.length,
      present: sceneList.filter((s) => !s.missing).length,
      missing: sceneList.filter((s) => s.missing).length,
      words,
      sentences,
      meanSentenceLen: sentences === 0 ? 0 : Math.round((words / sentences) * 10) / 10,
      topWords: topWords(allCounts, 15),
      adverbs: sceneList.reduce((sum, s) => sum + s.adverbs, 0),
      passives: sceneList.reduce((sum, s) => sum + s.passives, 0),
      justWords: sceneList.reduce((sum, s) => sum + s.justWords, 0),
    },
  };
}
