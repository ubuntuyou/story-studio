/**
 * session.js — the editor session: dirty flag, editor-instance token,
 * save-settle rule, and the leave guard, with no DOM.
 *
 * `web/app.js` holds one module-level session created with the single
 * `window.confirm` adapter; everything else here is pure state and
 * comparisons, so the rules run under `node --test`. An `open()` supersedes
 * every earlier instance: tickets and `markClean` calls bound to a stale
 * instance never touch the dirty flag.
 */

/** Strict field equality for the save-settle rule (body, synopsis, status). */
export function sameFields(a, b) {
  return a.body === b.body && a.synopsis === b.synopsis && a.status === b.status;
}

export function createEditorSession({ confirm }) {
  let generation = 0;
  let dirty = false;

  function makeInstance(gen) {
    return {
      isCurrent() { return gen === generation; },
      beginSave(sent) {
        const ticketGen = gen;
        return {
          isCurrent() { return ticketGen === generation; },
          settle(live) {
            if (ticketGen !== generation) return false; // stale: no effect
            if (sameFields(sent, live)) { dirty = false; return true; }
            return false; // newer edits are unsaved — flag stays
          },
        };
      },
      markClean() { if (gen === generation) dirty = false; },
    };
  }

  return {
    /** Start a new editor instance; supersedes the previous one and clears dirty. */
    open() {
      generation += 1;
      dirty = false;
      return makeInstance(generation);
    },
    /** End the instance: clears dirty and stales every pending ticket. */
    close() {
      generation += 1;
      dirty = false;
    },
    isDirty() { return dirty; },
    markDirty() { dirty = true; },
    /** Ask `confirm` only when dirty. OK clears dirty and returns true. */
    requestLeave(text) {
      if (!dirty) return true;
      const ok = confirm(text);
      if (ok) dirty = false;
      return ok;
    },
    /** Clear dirty only when `instance` is the current one. */
    discardIf(instance) {
      if (instance && instance.isCurrent()) dirty = false;
    },
  };
}
