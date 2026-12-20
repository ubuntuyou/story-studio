/**
 * dictionary.js — the per-project dictionary sidecar module.
 *
 * One module owns the whole concept: where the sidecar lives, its format,
 * its validation, and its write contract. All fs placement goes through
 * vault.js — this module never imports fs. The sidecar is a studio-owned
 * annotation layer over the project: it records { typed, spelling } pairs
 * for the autocorrect engine. It never contains scene bodies or paths.
 *
 * File format (version 1):
 *   { "version": 1, "entries": [ { typed, spelling } ] }
 *
 * Write semantics: whole-file atomic replace (temp + fsync + rename via
 * writeTextAtomic) after an exact-match mtime guard; no-op → changed:false.
 * The read path repairs (drops invalid entries, first per folded trigger
 * wins); the write path refuses (bad-entries) so a save never silently
 * discards an entry. Validation reuses the pure fold/normalizeEntry from
 * web/dictionary.js — one definition of what a valid entry is.
 */
import path from 'node:path';
import { readDictionaryRaw, statDictionaryMtime, writeDictionaryFile, STUDIO_DIR } from './vault.js';
import { fold, normalizeEntry } from '../web/dictionary.js';

export const DICTIONARY_DIR = STUDIO_DIR;
export const DICTIONARY_FILE = 'dictionary.json';
export const VERSION = 1;

export function dictionaryPath(dir) {
  return path.join(dir, DICTIONARY_DIR, DICTIONARY_FILE);
}

/** Normalize + dedupe a raw entries array. First entry per folded trigger wins. */
function repairEntries(rawEntries) {
  const out = [];
  const seen = new Set();
  for (const rawEntry of rawEntries) {
    const r = normalizeEntry(rawEntry);
    if (!r.ok) continue;
    const trigger = fold(r.entry.typed);
    if (!trigger || seen.has(trigger)) continue;
    seen.add(trigger);
    out.push(r.entry);
  }
  return out;
}

export function parseDictionary(raw) {
  if (raw === null) return { ok: true, entries: [] };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { ok: false, reason: 'invalid-file', message: `dictionary file is not valid JSON: ${err.message}` };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: 'invalid-file', message: 'dictionary file must be a JSON object.' };
  }
  if (parsed.version !== VERSION) {
    return { ok: false, reason: 'version-unsupported', message: `dictionary file version ${String(parsed.version)} is unsupported (expected ${VERSION}).` };
  }
  if (!Array.isArray(parsed.entries)) {
    return { ok: false, reason: 'invalid-file', message: 'dictionary file has no entries array.' };
  }
  return { ok: true, entries: repairEntries(parsed.entries) };
}

/**
 * Validate entries for a write. Returns { ok: true, entries } with normalized
 * entries, or { ok: false, reason: 'bad-entries', message }.
 */
export function validateEntries(entries) {
  if (!Array.isArray(entries)) {
    return { ok: false, reason: 'bad-entries', message: 'entries must be an array.' };
  }
  const out = [];
  const seen = new Set();
  for (let i = 0; i < entries.length; i++) {
    const r = normalizeEntry(entries[i]);
    if (!r.ok) {
      return { ok: false, reason: 'bad-entries', message: `entries[${i}]: ${r.detail}` };
    }
    const trigger = fold(r.entry.typed);
    if (!trigger) {
      return { ok: false, reason: 'bad-entries', message: `entries[${i}]: typed folds to an empty trigger.` };
    }
    if (seen.has(trigger)) {
      return { ok: false, reason: 'bad-entries', message: `entries[${i}]: duplicate trigger for "${r.entry.typed}".` };
    }
    seen.add(trigger);
    out.push(r.entry);
  }
  return { ok: true, entries: out };
}

export function serializeDictionary(entries) {
  return `${JSON.stringify({ version: VERSION, entries }, null, 2)}\n`;
}

export async function getDictionary(dir) {
  const abs = dictionaryPath(dir);
  const parsed = parseDictionary(readDictionaryRaw(abs));
  if (!parsed.ok) return parsed;
  return { ok: true, entries: parsed.entries, mtimeMs: statDictionaryMtime(abs) };
}

export async function putDictionary(dir, { entries, expectedMtimeMs = null } = {}) {
  const validated = validateEntries(entries);
  if (!validated.ok) return validated;
  const abs = dictionaryPath(dir);
  const stat = statDictionaryMtime(abs);
  if (stat !== null && (expectedMtimeMs === undefined || expectedMtimeMs === null || typeof expectedMtimeMs !== 'number')) {
    return { ok: false, reason: 'expected-mtime-required', message: 'expectedMtimeMs (number) is required when the dictionary file exists.' };
  }
  const content = serializeDictionary(validated.entries);
  const result = writeDictionaryFile(abs, content, expectedMtimeMs);
  if (!result.ok) return { ok: false, reason: 'stale-mtime', message: 'The dictionary changed since it was read. Reload before saving.' };
  return { ok: true, changed: result.changed, entries: validated.entries, mtimeMs: result.changed ? result.mtimeMs : stat };
}
