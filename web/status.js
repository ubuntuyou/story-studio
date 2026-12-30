/**
 * status.js — how a scene's free-text `status:` value reads in the UI.
 *
 * Pure strings, no DOM. The stored value is never changed here: the editor's
 * status menu lists the canonical values and keeps any other value as its own
 * entry, so a body-only save never rewrites it.
 */

/** Values the status menu writes, in menu order. '' removes the field. */
export const STATUS_CHOICES = [
  { value: '', label: 'Unmarked' },
  { value: 'draft', label: 'Draft' },
  { value: 'wip', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

/** 'done' | 'wip' | 'other' for any raw status value. */
export function statusKind(raw) {
  const low = String(raw ?? '').trim().toLowerCase();
  if (low === 'done' || low === 'complete' || low === 'final') return 'done';
  if (low === 'wip') return 'wip';
  return 'other';
}

/** Display label: the known names, or the raw value with a capital first letter. */
export function statusLabel(raw) {
  const kind = statusKind(raw);
  if (kind === 'done') return 'Done';
  if (kind === 'wip') return 'In progress';
  const text = String(raw ?? '').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : 'Unmarked';
}

/** Menu entries for the current value; an unlisted value is kept verbatim. */
export function statusChoices(current) {
  const value = current ?? '';
  if (STATUS_CHOICES.some((c) => c.value === value)) return STATUS_CHOICES;
  return [...STATUS_CHOICES, { value, label: value }];
}
