/**
 * theme.js — pure theme model for the four app themes.
 *
 * No DOM, no localStorage, no fetch (the continuity.js / growth.js
 * precedent). web/app.js owns the storage and DOM wiring; the inline
 * bootstrap script in index.html carries a minimal copy of the id
 * lists + resolution rule for pre-paint application only.
 */

export const THEME_STYLES = ['corkboard', 'editorial', 'nocturne', 'classic', 'journal'];
export const THEME_MODES = ['light', 'dark', 'system'];

export const DEFAULT_THEME = { style: 'nocturne', mode: 'light' };

export function isValidTheme(theme) {
  return Boolean(theme) && typeof theme === 'object'
    && THEME_STYLES.includes(theme.style)
    && THEME_MODES.includes(theme.mode);
}

export function parseTheme(raw) {
  let parsed = null;
  if (typeof raw === 'string' && raw) {
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
  }
  if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_THEME };
  return {
    style: THEME_STYLES.includes(parsed.style) ? parsed.style : DEFAULT_THEME.style,
    mode: THEME_MODES.includes(parsed.mode) ? parsed.mode : DEFAULT_THEME.mode,
  };
}

export function serializeTheme(theme) {
  return JSON.stringify(isValidTheme(theme) ? theme : DEFAULT_THEME);
}

/** Resolve a theme against the OS preference. resolved is always light|dark. */
export function resolveTheme(theme, systemDark) {
  const valid = isValidTheme(theme) ? theme : DEFAULT_THEME;
  return {
    style: valid.style,
    mode: valid.mode,
    resolved: valid.mode === 'system' ? (systemDark ? 'dark' : 'light') : valid.mode,
  };
}
