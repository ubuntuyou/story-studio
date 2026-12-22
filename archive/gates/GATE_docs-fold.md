# Gate: Fold specs into architecture + archive history

Companion to the spec-fold decision (2026-12-13). The work is done when
every box is checked. This is a docs-only change — no code, no vault access,
no rebuild.

## Acceptance boxes

- [x] Design decisions from every `SPEC_*.md` live in `ARCHITECTURE.md`
      (decision log + right-panel section). No decision survives only in an
      archived spec.
- [x] All six `SPEC_*.md` files moved to `archive/specs/` with a one-line
      historical-record header, and no live doc points at a moved path.
- [x] `GATE_*.md`, `TICKET-*.md`, `README.md`, `CLAUDE.md`, `HANDOFF.md`
      updated to the new paths.
- [x] Right-hand panel (v0.6) appears in `ARCHITECTURE.md` (it was absent).
- [x] `CHANGELOG.md` records the fold.
- [x] `npm run check` green; no code changed.
- [x] Only docs and code comments changed — no behavior, no vault access,
      no rebuild, no tests touched.
