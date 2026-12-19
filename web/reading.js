/**
 * reading.js — pure logic for the compile view's Reading mode.
 *
 * One module owns the whole concept: splitting the compiled manuscript back
 * into per-scene bodies (so each scene can carry its own header and beat
 * strip) and assigning free-floating timeline notes to their nearest scene
 * by x proximity. Pure string/number logic — no DOM, no fetch, no fs.
 *
 * Matching is case-insensitive everywhere (consistent with the rest of the
 * app). A scene whose heading can't be located in the manuscript renders
 * honestly with an empty body — never a fabricated one.
 */

/**
 * Split the compiled manuscript into per-scene bodies in manifest order.
 * The compile contract (compileManuscript) joins each scene as `## <title>`
 * followed by the body, so the manuscript is re-split on heading lines whose
 * text matches a not-yet-consumed manifest scene title. Mid-body heading
 * lines that match no remaining scene stay inside the current body. A scene
 * whose heading is absent keeps an empty body, and later lines are never
 * attributed to it.
 *
 * @param {string} markdown compiled manuscript (as returned by GET /api/manuscript)
 * @param {Array<{ title: string }>} scenes manifest-ordered scenes
 * @returns {string[]} bodies aligned to `scenes` ('' when unmatched)
 */
export function splitManuscriptByScenes(markdown, scenes) {
  const bodies = scenes.map(() => []);
  let idx = 0; // index of the next manifest scene being collected
  for (const line of String(markdown || '').split(/\r?\n/)) {
    const m = /^##\s+(.*?)\s*$/.exec(line);
    let consumed = false;
    if (m) {
      const sought = String(m[1]).trim().toLowerCase();
      for (let j = idx; j < scenes.length; j++) {
        if (String(scenes[j].title).trim().toLowerCase() === sought) {
          idx = j + 1;
          consumed = true;
          break;
        }
      }
    }
    if (consumed) continue;
    if (idx > 0 && idx <= scenes.length) bodies[idx - 1].push(line);
  }
  return bodies.map((b) => b.join('\n').trim());
}

/** Valid scene/note entries keep finite x and (for notes) non-empty trimmed text. */
function validItem(item, kind) {
  if (!item || item.kind !== kind) return false;
  if (!Number.isFinite(item.x)) return false;
  if (kind === 'scene') return typeof item.title === 'string' && item.title.trim() !== '';
  return typeof item.text === 'string' && item.text.trim() !== '';
}

/**
 * Assign free-floating timeline notes to their nearest scene-item by x
 * proximity. Scene items are matched to manifest scenes by title (only for
 * scenes; the timeline stores no scene→note membership). A scene with no
 * matching timeline item gets no strip — its beats are simply absent and the
 * scene still renders. Notes with no scene items at all are unlocated and
 * returned separately so the caller can render them honestly, never hidden.
 *
 * @param {Array<{ kind: string, title?: string, text?: string, x: number }>} items timeline items
 * @param {Array<{ title: string }>} scenes manifest-ordered scenes
 * @returns {{ perScene: Array<Array<{ text: string, x: number }>>, unlocated: Array<{ text: string, x: number }> }}
 *   perScene aligned to `scenes` ([] when no match); unlocated sorted by x
 */
export function assignBeats(items, scenes) {
  const list = Array.isArray(items) ? items : [];
  const sceneItems = list.filter((i) => validItem(i, 'scene'));
  const notes = list.filter((i) => validItem(i, 'note'));

  const perScene = scenes.map(() => []);
  const sceneByTitle = new Map();
  for (const item of sceneItems) sceneByTitle.set(item.title.trim().toLowerCase(), item);

  const anchors = scenes
    .map((scene, i) => {
      const item = sceneByTitle.get(String(scene.title).trim().toLowerCase());
      return item ? { sceneIndex: i, x: item.x } : null;
    })
    .filter(Boolean);

  if (anchors.length > 0) {
    for (const note of notes) {
      let best = null;
      for (const anchor of anchors) {
        const dist = Math.abs(anchor.x - note.x);
        if (best === null || dist < Math.abs(best.x - note.x)) best = anchor;
      }
      if (best) perScene[best.sceneIndex].push({ text: note.text, x: note.x });
    }
  }

  for (const arr of perScene) arr.sort((a, b) => a.x - b.x);
  if (anchors.length === 0) {
    const unlocated = notes.map((n) => ({ text: n.text, x: n.x }));
    unlocated.sort((a, b) => a.x - b.x);
    return { perScene, unlocated };
  }
  return { perScene, unlocated: [] };
}
