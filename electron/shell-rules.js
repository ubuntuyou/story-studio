/**
 * shell-rules.js — pure navigation rules for the Electron shell.
 *
 * No Electron import, no fs. `electron/main.js` supplies the Electron
 * calls; this module only decides what a URL is.
 */

export const APP_PORT = 4600;

/** The app's own URL for a port. */
export function appUrl(port = APP_PORT) {
  return `http://127.0.0.1:${port}/`;
}

/** True only for http://127.0.0.1:<port>/... — the app's own origin. */
export function isAppUrl(url, port = APP_PORT) {
  if (typeof url !== 'string' || url === '') return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1' && parsed.port === String(port);
}

/** 'allow' for the app origin, 'external' for other http/https URLs, 'deny' for everything else. */
export function navigationAction(url, port = APP_PORT) {
  if (isAppUrl(url, port)) return 'allow';
  if (typeof url !== 'string' || url === '') return 'deny';
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return 'external';
  } catch {
    // Malformed input falls through to deny.
  }
  return 'deny';
}
