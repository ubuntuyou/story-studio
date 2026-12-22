# TICKET: Reading path — one-scrollable manuscript view

Status: **done** — built, verified, and owner-signed off 2026-12-18 (`GATE_reading-path.md` all boxes checked). Empty-project case verified per owner 2026-12-19. Originally approved 2026-12-18 — owner confirmed all defaults except Q1: reading path renders as a **button inside the compile view** (not a new topbar view). Companion gate: `GATE_reading-path.md`
(created after owner approval). No vault writes.

Scope: frontend (new view, topbar entry + styles) and a server contract (reuses `GET /api/manuscript`).
No new dependency.

## Context

The compile view renders the compiled manuscript but is built for read-and-export, not for
bingeing. An aspiring author needs a quiet, error-free reading experience to review their
work — scene breaks, timeline markers, no editing chrome.

## Expected behavior

- New "Reading" toggle inside the compile view (Compilation | Reading), rendering the compiled manuscript with:
  - Scene breaks — each scene in the manifest order on a fresh page position (`break-before: page`
    as print does, but reading flow, not export).
  - Timeline markers — a small "beat strip" above each scene showing the timeline's scene-side
    notes positioned above it (matched by scene title from `.story-studio/timeline.json`).
    Missing/timeline-absent scene → only the beat strip is hidden, scene still renders.
  - One-line scene header: title, word count. No editor chrome, no buttons (the toggle back to Compilation).
- Reading path is display-only; clicks never navigate anywhere except the "Back to edit" affordance.

## Server contract (recommended, build-time)

- Reuse `GET /api/manuscript` for body content; use `getTimeline` for beat markers.
  Either: (a) frontend composes both (default), or (b) new `GET /api/reading` combining them.
- No new file format; no vault writes.

## Out of scope

- Reader commenting, highlighting, or progress saving (scroll position is view state only).
- Audio/e-reader formats. Any edit path.

## Acceptance criteria (for the future session)

- [x] Reading view renders compiled manuscript + scene headers (title, words) from live API data.
- [x] Beat strips render timeline notes matched by scene title; missing beat-matches degrade gracefully.
- [x] Empty project → honest empty state (no fake margin notes).
- [x] Reading toggle renders and toggles Compilation/Reading; the compile view otherwise unchanged; no shortcut added.
- [x] Browser QA (light + dark) on temp fixture; 0 console errors.

## Decisions record (owner, at sign-off)

- Q1 — **Render location** (amended 2026-12-18, owner): a **"Reading" toggle inside the compile view** — no new topbar tab, no Alt+5. The compile view toggles between Compilation and Reading; display-only. Shortcuts overlay unaffected.
- Q2 — **Beat markers semantics**: scene-only matches, notes positioned by `x` relative to their scene (recommended: per-scene strip of scene-side notes, sorted by `x`); scene-notes only (not global note-to-scene mapping — the timeline does not store one).
- Q3 — **Alt key** (amended 2026-12-18): n/a — compile-view toggle, no Alt key, no overlay change.

## Constraints

- Display-only — no writes, no state to disk.
- Scene title matching is case-insensitive (consistent with the rest of the app).

## Notes / gotchas

- The timeline does NOT store scene→note membership: notes are free-floating `items[]`. The beat strip
  matches by scene title only for scenes; free-floating notes appear in a "Notes" strip under the
  nearest scene by `x` proximity (or are shown in a trailing "Unlocated notes" section) — decide at build.
- Scene breaks use CSS `break-before`, same as print.
