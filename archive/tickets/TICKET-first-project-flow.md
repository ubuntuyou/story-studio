# TICKET: First-project flow — presets + onboarding

Status: **done** — built, verified, and owner-signed off 2026-12-18 (`GATE_first-project-flow.md` all boxes checked). Originally approved 2026-12-18 — owner confirmed all defaults as written (Novel 80k / Short story 12k / Series 120k, onboarding note under picker, README aspiring-author voice). Companion gate: `GATE_first-project-flow.md`
(created after owner approval). Writes only to newly scaffolded projects; existing projects unchanged.

Scope: server (`server/projects.js` + `server/index.js`), frontend (create-project form + `web/index.html`),
README quickstart. No new dependency.

## Context

`+ New project` creates a bare scaffold — a new aspiring author lands on an empty binder.
The app shows no presets and no "start here" path. This feature makes the first 5 minutes
one clear instruction.

## Expected behavior

- **Preset picker** on the New project form: **Novel** (wordTarget ~80,000), **Short story**
  (~12,000), **Series** (~120,000) — values provisional, owner picks at sign-off.
- Scaffolding a preset sets the manifest `wordTarget` only — **no fabricated prose**. No scene
  files are invented; no synopsis text is invented. The form shows the chosen target as a hint.
- New-project dialog gains a 3-step onboarding note under it: "Name it → pick a preset → write" —
  one line each, status-visible, dismissible via localStorage only.
- README gains a 5-minute quickstart section (run → create a project → write one scene → compile).

## Server contract (recommended, build-time)

- `createProject` gains an optional `preset: { name, wordTarget }` argument: sets the manifest
  `wordTarget` key via the same surgical writer as the book-total target. Default = no preset, no target.
- No changes to existing scaffold behavior when `preset` is absent.
- Frontend: preset `<select>` in the create form; target hint under it; `wordTarget` carried into
  the first `GET /api/project` like any other manifest key.

## Out of scope

- Fabricated starter prose, scene files, or synopsis templates. Auto-generated structures.
- Editing presets after creation (a second-guess button) — the manifest remains the single source of truth.

## Acceptance criteria (for the future session)

- [x] Preset picker renders in the New project form; scaffolding with a preset writes `wordTarget` (byte-preserving).
- [x] Existing createProject behavior unchanged when no preset is selected (temp fixture byte-diff).
- [x] Onboarding note renders, dismissible, one line per step.
- [x] README 5-minute quickstart.
- [x] Tests: unit (preset scaffold → wordTarget in manifest; default unchanged), API round-trip, browser pass.
- [x] No prose fabricated.

## Decisions record (owner, at sign-off)

- Q1 — **Preset values**: novel 80k / short story 12k / series 120k (default, provisional) — owner confirms or adjusts.
- Q2 — **Onboarding note placement**: right under the preset picker (default) vs a separate first-run overlay (rejected, too much for v1).
- Q3 — **README quickstart audience**: "aspiring author" voice is fine (default); no developer jargon.

## Constraints

- Never invents plot, scenes, or synopsis text. The preset is a hint + manifest key.
- No new vault writes beyond the manifest when preset is used (and existing semantics).

## Notes / gotchas

- The scaffold file is `<Title> Manuscript.md`; the preset edits its `longform:` block in place — the same atomic guarantee class as every other manifest edit.
