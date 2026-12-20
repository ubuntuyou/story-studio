/**
 * timeline.js — the timeline sidecar module.
 *
 * One module owns the whole concept: where the sidecar lives, its format,
 * its validation, and its write contract. All fs placement goes through
 * vault.js — this module never imports fs. The sidecar is a studio-owned
 * annotation layer over the project's scenes: it records scene titles,
 * note text, positions along the line, and above/below sides. It never
 * contains scene bodies, paths, or vault references beyond the scene title.
 *
 * File format (version 2):
 *   { "version": 2, "items": [ { id, kind: 'scene'|'note', title?, text?, x, side, createdAt? } ],
 *     "acts": [2, 4] }
 * `acts` holds cumulative scene counts (scenes only, sorted by x):
 * [2, 4] = Act I: first 2 scenes, Act II: next 2, Act III: the rest.
 * [] = a single act. Version 1 files (no acts) migrate on read by
 * splitting scenes into even thirds; the next PUT writes v2.
 *
 * Write semantics: whole-file atomic replace (temp + fsync + rename via
 * writeTextAtomic) after an exact-match mtime guard; no-op → changed:false.
 * Whole-file rewrite is correct here: we own the format end to end, so no
 * byte-surgery is needed (contrast the manifest's region edits).
 */
import path from 'node:path';
import { statTimelineMtime, readTimelineRaw, writeTimelineFile, STUDIO_DIR } from './vault.js';
import { sanitizeTitle } from './projects.js';

export const TIMELINE_DIR = STUDIO_DIR;
export const TIMELINE_FILE = 'timeline.json';
export const VERSION = 2;

const SIDES = new Set(['above', 'below']);
const MAX_X = 1e6;

export function timelinePath(dir) {
  return path.join(dir, TIMELINE_DIR, TIMELINE_FILE);
}

export function emptyTimeline() {
  return { version: VERSION, items: [], acts: [] };
}

/**
 * Even-thirds act breaks for a scene count: cumulative counts
 * floor(n/3) and floor(2n/3), deduped and clamped to 1..n-1.
 * 0 or 1 scene → [], 2 → [1], 5 → [1, 3], 6 → [2, 4].
 */
export function evenThirdsActs(sceneCount) {
  const n = Number.isInteger(sceneCount) ? sceneCount : 0;
  if (n < 2) return [];
  const out = [];
  for (const v of [Math.floor(n / 3), Math.floor((2 * n) / 3)]) {
    if (v >= 1 && v <= n - 1 && !out.includes(v)) out.push(v);
  }
  return out.sort((a, b) => a - b);
}

/**
 * Validate acts against a scene count. Returns { ok: true, acts } or
 * { ok: false, reason }. Acts must be integers, strictly increasing,
 * each in 1..sceneCount-1; with 0 or 1 scenes acts must be [].
 */
export function validateTimelineActs(acts, sceneCount) {
  if (!Array.isArray(acts)) return { ok: false, reason: 'acts must be an array.' };
  const n = sceneCount;
  let prev = 0;
  for (let i = 0; i < acts.length; i++) {
    const v = acts[i];
    if (!Number.isInteger(v)) return { ok: false, reason: `acts[${i}] must be an integer.` };
    if (v <= prev) return { ok: false, reason: `acts must be strictly increasing (acts[${i}] = ${v} follows ${prev}).` };
    if (v < 1 || v > n - 1) return { ok: false, reason: `acts[${i}] = ${v} is outside 1..${n - 1} for ${n} scenes.` };
    prev = v;
  }
  return { ok: true, acts: [...acts] };
}

/**
 * Clamp a stored acts array in memory when the scene set changed
 * elsewhere: drop non-integers, then clamp each remaining break into
 * range in order (keeping strictly-increasing, non-empty acts).
 */
export function clampTimelineActs(acts, sceneCount) {
  if (!Array.isArray(acts) || !Number.isInteger(sceneCount) || sceneCount < 2) return [];
  const out = [];
  let prev = 0;
  for (const v of acts) {
    if (!Number.isInteger(v)) continue;
    const clamped = Math.min(sceneCount - 1, Math.max(prev + 1, v));
    if (clamped <= prev) continue;
    out.push(clamped);
    prev = clamped;
    if (prev >= sceneCount - 1) break;
  }
  return out;
}

function validateItem(item, index) {
  const where = `items[${index}]`;
  if (typeof item !== 'object' || item === null || Array.isArray(item)) {
    return `${where} must be an object.`;
  }
  if (typeof item.id !== 'string' || item.id.trim() === '' || item.id.length > 64) {
    return `${where}.id must be a non-empty string (max 64 chars).`;
  }
  if (item.kind !== 'scene' && item.kind !== 'note') {
    return `${where}.kind must be "scene" or "note".`;
  }
  if (typeof item.side !== 'string' || !SIDES.has(item.side)) {
    return `${where}.side must be "above" or "below".`;
  }
  if (typeof item.x !== 'number' || !Number.isFinite(item.x) || Math.abs(item.x) > MAX_X) {
    return `${where}.x must be a finite number within ±${MAX_X}.`;
  }
  if (item.kind === 'scene') {
    const t = sanitizeTitle(item.title);
    if (!t.ok) return `${where}.title: ${t.detail}`;
    item.title = t.title;
  } else {
    if (typeof item.text !== 'string' || item.text.trim() === '') {
      return `${where}.text must be a non-empty string.`;
    }
    if (item.text.length > 500) return `${where}.text must be at most 500 characters.`;
    item.text = item.text.trim();
  }
  if (item.createdAt !== undefined && item.createdAt !== null && typeof item.createdAt !== 'string') {
    return `${where}.createdAt must be a string or null.`;
  }
  return null;
}

/**
 * Validate (and normalize) an items array. Returns { ok: true, items } with
 * scenes' titles sanitized and notes' text trimmed, or { ok: false, reason }.
 */
export function validateTimelineItems(items) {
  if (!Array.isArray(items)) return { ok: false, reason: 'items must be an array.' };
  const out = [];
  const seenIds = new Set();
  const sceneTitles = new Map();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const err = validateItem(item, i);
    if (err) return { ok: false, reason: err };
    if (seenIds.has(item.id)) return { ok: false, reason: `items[${i}].id "${item.id}" is duplicated.` };
    seenIds.add(item.id);
    if (item.kind === 'scene') {
      const key = item.title.toLowerCase();
      if (sceneTitles.has(key)) {
        return { ok: false, reason: `duplicates scene "${item.title}" — only one timeline entry per scene.` };
      }
      sceneTitles.set(key, true);
    }
    const normalized = { id: item.id, kind: item.kind, x: item.x, side: item.side, createdAt: item.createdAt ?? null };
    if (item.kind === 'scene') normalized.title = item.title;
    else normalized.text = item.text;
    out.push(normalized);
  }
  return { ok: true, items: out };
}

export function parseTimeline(raw) {
  if (raw === null) return { ok: true, items: [], acts: [] };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { ok: false, reason: 'invalid-file', message: `timeline file is not valid JSON: ${err.message}` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'invalid-file', message: 'timeline file must be a JSON object.' };
  }
  if (parsed.version !== 1 && parsed.version !== VERSION) {
    return { ok: false, reason: 'version-unsupported', message: `timeline file version ${String(parsed.version)} is unsupported (expected ${VERSION}).` };
  }
  if (!Array.isArray(parsed.items)) {
    return { ok: false, reason: 'invalid-file', message: 'timeline file has no items array.' };
  }
  const result = validateTimelineItems(parsed.items);
  if (!result.ok) {
    return { ok: false, reason: 'invalid-file', message: result.reason };
  }
  const sceneCount = result.items.filter((i) => i.kind === 'scene').length;
  if (parsed.version === 1) {
    // v1 migration: no acts stored — derive even thirds; next PUT writes v2.
    return { ok: true, items: result.items, acts: evenThirdsActs(sceneCount) };
  }
  const actsCheck = validateTimelineActs(parsed.acts ?? [], sceneCount);
  if (!actsCheck.ok) {
    return { ok: false, reason: 'invalid-file', message: actsCheck.reason };
  }
  return { ok: true, items: result.items, acts: actsCheck.acts };
}

export function serializeTimeline(doc) {
  return `${JSON.stringify({ version: VERSION, items: doc.items, acts: doc.acts ?? [] }, null, 2)}\n`;
}

export async function getTimeline(dir) {
  const abs = timelinePath(dir);
  const raw = readTimelineRaw(abs);
  const parsed = parseTimeline(raw);
  if (!parsed.ok) return parsed;
  return { ok: true, items: parsed.items, acts: parsed.acts ?? [], mtimeMs: statTimelineMtime(abs) };
}

export async function putTimeline(dir, { items, acts = [], expectedMtimeMs = null } = {}) {
  if (!Array.isArray(items)) {
    return { ok: false, reason: 'bad-request', message: 'items must be an array.' };
  }
  const validated = validateTimelineItems(items);
  if (!validated.ok) {
    return { ok: false, reason: 'bad-items', message: validated.reason };
  }
  const sceneCount = validated.items.filter((i) => i.kind === 'scene').length;
  const actsCheck = validateTimelineActs(acts, sceneCount);
  if (!actsCheck.ok) {
    return { ok: false, reason: 'bad-acts', message: actsCheck.reason };
  }
  const abs = timelinePath(dir);
  const stat = statTimelineMtime(abs);
  if (stat !== null && (expectedMtimeMs === undefined || expectedMtimeMs === null || typeof expectedMtimeMs !== 'number')) {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs (number) is required when the timeline file exists.' };
  }
  const content = serializeTimeline({ version: VERSION, items: validated.items, acts: actsCheck.acts });
  const result = writeTimelineFile(abs, content, expectedMtimeMs);
  if (!result.ok) return { ok: false, reason: 'stale-mtime', message: 'The timeline file changed since it was read. Reload before saving.' };
  return { ok: true, changed: result.changed, items: validated.items, acts: actsCheck.acts, mtimeMs: result.changed ? result.mtimeMs : stat };
}
