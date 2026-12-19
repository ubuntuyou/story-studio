/**
 * continuity.js — the global character continuity index.
 *
 * Pure module: no DOM, no fs, no network. Derives the index straight from the
 * GET /api/project payload (Option A — client-derived, no new route).
 *
 * Input shape (from buildProject / project.js):
 *   { characters: [{ path, title }],                       // existing notes, sorted by title
 *     scenes: [{ path, title, missing?, characters: [      // scenes in manifest order
 *       { path?, title, missing? }                          // resolved entries (missing: raw name)
 *     ] }] }
 *
 * Output — one row per character note, never dropped (zero-scene characters
 * included):
 *   { path, title, sceneCount, totalScenes,
 *     scenesUsed: [{ path, title, missing }] }              // manifest order, one entry per scene
 *
 * Matching is by character note path: a resolved scene entry carries the
 * note's path when it matches a note; missing entries carry no path, so they
 * can never claim a note. A scene lists a character at most once in the output
 * even if its frontmatter has duplicate entries.
 */

export function deriveContinuityIndex(project) {
  const characters = project?.characters ?? [];
  const scenes = project?.scenes ?? [];
  return characters.map((ch) => {
    const scenesUsed = [];
    for (const scene of scenes) {
      const listed = (scene.characters ?? []).some(
        (entry) => entry && entry.path === ch.path,
      );
      if (listed) {
        scenesUsed.push({ path: scene.path, title: scene.title, missing: !!scene.missing });
      }
    }
    return {
      path: ch.path,
      title: ch.title,
      scenesUsed,
      sceneCount: scenesUsed.length,
      totalScenes: scenes.length,
    };
  });
}
