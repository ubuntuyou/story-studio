/**
 * request-guard.js — local-only request guard (S4).
 *
 * Pure module: no imports, no I/O. `server/index.js` calls `checkRequest`
 * first for every request, static and API. It refuses a request that did not
 * come from a page served by this server on this port:
 *   1. `Host` must be `127.0.0.1:<port>` or `localhost:<port>`
 *      (blocks DNS rebinding).                      → 403 forbidden-host
 *   2. `Origin`, when present, must be `http://127.0.0.1:<port>` or
 *      `http://localhost:<port>` (blocks cross-site writes). → 403 forbidden-origin
 *   3. A non-GET, non-HEAD request with a body must have
 *      `Content-Type: application/json`, parameters allowed (blocks the
 *      "simple request" `text/plain` form post).    → 415 unsupported-media-type
 * This is not authentication. It adds no token and no body size cap.
 */

const OK = Object.freeze({ ok: true });

function refuse(status, reason, message) {
  return { ok: false, status, reason, message };
}

/** @returns {{ok:true}|{ok:false,status:number,reason:string,message:string}} */
export function checkRequest({ method, host, origin, contentType, hasBody, port }) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (typeof host !== 'string' || !hosts.includes(host.toLowerCase())) {
    return refuse(403, 'forbidden-host', 'This server answers only to localhost.');
  }
  if (origin !== undefined && origin !== null) {
    const origins = hosts.map(h => `http://${h}`);
    if (typeof origin !== 'string' || !origins.includes(origin.toLowerCase())) {
      return refuse(403, 'forbidden-origin', 'Cross-site requests are not allowed.');
    }
  }
  const m = String(method || 'GET').toUpperCase();
  if (m !== 'GET' && m !== 'HEAD' && hasBody) {
    const type = typeof contentType === 'string' ? contentType.split(';')[0].trim().toLowerCase() : '';
    if (type !== 'application/json') {
      return refuse(415, 'unsupported-media-type', 'Request bodies must be application/json.');
    }
  }
  return OK;
}
