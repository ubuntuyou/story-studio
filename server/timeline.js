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
 * File format (version 1):
 *   { "version": 1, "items": [ { id, kind: 'scene'|'note', title?, text?, x, side, createdAt? } ] }
 *
 * Write semantics: whole-file atomic replace (temp + fsync + rename via
 * writeTextAtomic) after an exact-match mtime guard; no-op → changed:false.
 * Whole-file rewrite is correct here: we own the format end to end, so no
 * byte-surgery is needed (contrast the manifest's region edits).
 */
import path from 'node:path';
import { statTimelineMtime, readTimelineRaw, writeTimelineFile } from './vault.js';
import { sanitizeTitle } from './projects.js';

export const TIMELINE_DIR = '.story-studio';
export const TIMELINE_FILE = 'timeline.json';
export const VERSION = 1;

const SIDES = new Set(['above', 'below']);
const MAX_X = 1e6;

export function timelinePath(dir) {
  return path.join(dir, TIMELINE_DIR, TIMELINE_FILE);
}

export function emptyTimeline() {
  return { version: VERSION, items: [] };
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
  if (raw === null) return { ok: true, items: [] };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { ok: false, reason: 'invalid-file', message: `timeline file is not valid JSON: ${err.message}` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'invalid-file', message: 'timeline file must be a JSON object.' };
  }
  if (parsed.version !== VERSION) {
    return { ok: false, reason: 'version-unsupported', message: `timeline file version ${String(parsed.version)} is unsupported (expected ${VERSION}).` };
  }
  if (!Array.isArray(parsed.items)) {
    return { ok: false, reason: 'invalid-file', message: 'timeline file has no items array.' };
  }
  const result = validateTimelineItems(parsed.items);
  if (!result.ok) {
    return { ok: false, reason: 'invalid-file', message: result.reason };
  }
  return { ok: true, items: result.items };
}

export function serializeTimeline(doc) {
  return `${JSON.stringify({ version: VERSION, items: doc.items }, null, 2)}\n`;
}

export async function getTimeline(dir) {
  const abs = timelinePath(dir);
  const raw = readTimelineRaw(abs);
  const parsed = parseTimeline(raw);
  if (!parsed.ok) return parsed;
  return { ok: true, items: parsed.items, mtimeMs: statTimelineMtime(abs) };
}

export async function putTimeline(dir, { items, expectedMtimeMs = null } = {}) {
  if (!Array.isArray(items)) {
    return { ok: false, reason: 'bad-request', message: 'items must be an array.' };
  }
  const validated = validateTimelineItems(items);
  if (!validated.ok) {
    return { ok: false, reason: 'bad-items', message: validated.reason };
  }
  const abs = timelinePath(dir);
  const stat = statTimelineMtime(abs);
  if (stat !== null && (expectedMtimeMs === undefined || expectedMtimeMs === null || typeof expectedMtimeMs !== 'number')) {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs (number) is required when the timeline file exists.' };
  }
  const content = serializeTimeline({ version: VERSION, items: validated.items });
  const result = writeTimelineFile(abs, content, expectedMtimeMs);
  if (!result.ok) return { ok: false, reason: 'stale-mtime', message: 'The timeline file changed since it was read. Reload before saving.' };
  return { ok: true, changed: result.changed, items: validated.items, mtimeMs: result.changed ? result.mtimeMs : stat };
}
