# Gate: First-project flow — presets + onboarding

Companion to `TICKET-first-project-flow.md` (APPROVED 2026-12-18 — owner confirmed all defaults).
The build is done when every box is checked. The agent verifies behavior with tests and a
browser pass against a temp fixture (never the real vault); the owner marks the experience gates.

Scope: server (`server/projects.js` scaffold + optional preset), frontend (create-project form), README quickstart.
No dependency.

## Behavior acceptance tests

- [x] Preset picker renders in the New project form: Novel ~80,000 / Short story ~12,000 / Series ~120,000 words (provisional values as spec'd). Browser pass light + dark (screenshots in docs/evidence/).
- [x] Scaffolding with a preset writes `wordTarget` in the manifest (surgical, byte-preserving); default (no preset) unchanged. Unit + API round-trip + temp-fixture checks (same title created with/without preset — byte-identical apart from the wordTarget line).
- [x] No fabricated prose, scenes, or synopsis text. Empty projects verified on disk and in the UI.
- [x] Onboarding note renders under the picker (3 one-line steps, dismissible via localStorage only). Browser pass: renders light + dark, dismisses, persists across reload (key: story-studio.onboarding-dismissed).
- [x] README 5-minute quickstart section (aspiring-author voice).

## Tests / QA

- [x] Unit tests: preset scaffold → wordTarget in manifest; no-preset scaffold unchanged byte-wise. (test/projects.test.js)
- [x] API round-trip. (test/projects.test.js — preset create 201 + manifest write; invalid preset → 400)
- [x] Browser pass light + dark on temp fixture. (QA: docs/evidence/first-project-form-light.png + -dark.png; project creation + onboarding dismiss)

## Owner review

- [x] Owner: preset values + form layout acceptable. Owner signed off 2026-12-18.
