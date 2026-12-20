/**
 * reasons.js — the reason-to-HTTP-status table for domain results.
 *
 * Pure module: no imports, no I/O. `server/index.js` sends every domain
 * result through `sendResult`, which asks `statusForReason` for the status
 * of a failed result's `reason`. A per-route `overrides` map covers the one
 * deliberate exception: `not-found` is 404 everywhere except on
 * POST `/api/scene-ensure`, where today's behavior (400) is kept.
 * Unknown or missing reasons map to 500.
 */

/** Frozen { reason: HTTP status } table (M1 behaviors 1–3). */
export const REASON_STATUS = Object.freeze({
  // 409 — conflict with current on-disk state
  'stale-mtime': 409,
  'conflict': 409,
  'collision': 409,
  'manifest-append-failed': 409,
  'missing-scene': 409,
  'missing-scenes': 409,
  // 400 — caller-supplied input the server refuses
  'invalid-title': 400,
  'bad-path': 400,
  'unknown-item': 400,
  'expected-mtime-required': 400,
  'bad-kind': 400,
  'bad-order': 400,
  'bad-items': 400,
  'bad-acts': 400,
  'bad-entries': 400,
  'bad-request': 400,
  'bad-target': 400,
  'bad-note': 400,
  'bad-scope': 400,
  'bad-payload': 400,
  'invalid-location': 400,
  'invalid-preset': 400,
  'bad-mode': 400,
  'unknown-snapshot': 400,
  'no-previous': 400,
  // 403 — request guard (S4)
  'forbidden-host': 403,
  'forbidden-origin': 403,
  // 415 — request guard (S4)
  'unsupported-media-type': 415,
  // 404
  'not-found': 404,
});

/** HTTP status for a failed domain result. `overrides` wins over the table. */
export function statusForReason(reason, overrides = {}) {
  if (Object.prototype.hasOwnProperty.call(overrides, reason)) return overrides[reason];
  return REASON_STATUS[reason] ?? 500;
}
