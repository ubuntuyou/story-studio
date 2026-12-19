# TICKET: Word-growth visual — total vs target over snapshots

Status: **done** — built, verified, and owner-signed off 2026-12-18 (`GATE_word-growth.md` all boxes checked). Originally approved 2026-12-18 — owner confirmed all defaults as written (topbar pill-zone popover, line chart, Option A client-derived). Companion gate: `GATE_word-growth.md`
(created after owner approval). Read-only; no vault writes.

Scope: server (new module or project-model derivation) and frontend (progress view). No new dependency.

## Context

Daily goal + book target exist as numbers. Nothing shows the arc of a book: words over time,
against the target — the single question an aspiring author answers with a glance. The only
time-stamped history available honestly is **snapshots** (`createdAt` + word count).

## Expected behavior

- A "Progress" panel (or section in the compile view):
  - Current total (solid line or headline number) vs target, with fill.
  - Sparkline / strip chart of total words across snapshots (left→right by createdAt),
    current point highlighted; a horizontal target line when a target is set.
- Honest history: "No snapshot yet" is a real state — say so, never invent a line.
  Studio-external writes (Obsidian) are invisible by design — documented.
- No fake daily history: no per-day word-count series beyond the single current day
  (daily goal's count is kept only for today; this feature must not claim a longer track).

## Server contract (recommended, build-time)

- Option A (default): client derives the chart from `GET /api/project` (current total
  + wordTarget) and `GET /api/snapshots` (createdAt + words) — no server change.
- Option B: new `GET /api/growth` joining the two — only if the client composition proves awkward.
- No new storage; no file format changes.

## Out of scope

- A writing-streak calendar. Daily target trajectory beyond today. Edits-since-snapshot history.

## Acceptance criteria (for the future session)

- [x] Chart renders current total, snapshot history, and target line from live API data.
- [x] Empty/missing states honest (no snapshot → "No snapshot yet", target unset → no line, no fake fill).
- [x] Chart refreshes on project/snapshot refresh; no client cache.
- [x] Tests: unit (chart data derivation), browser pass on temp fixture (with 2+ snapshots + target set).
- [x] No new dependency; no vault writes.

## Decisions record (owner, at sign-off)

- Q1 — **Render location**: topbar pill-zone popover (default) vs a compile-view section.
- Q2 — **Chart type**: simple line/strip chart with current-point highlight (default) vs bar per snapshot (rejected, noisier).
- Q3 — **Options**: Option A (client-derived, recommended) vs Option B (dedicated route).

## Constraints

- Snapshots may predate date granularity — plot by `createdAt`, no calendar bucketing.

## Notes / gotchas

- Snapshot list currently returns header info only; the chart needs `words` — confirm it's present
  at build; if not, add it to `listSnapshots` output (small server change, no format change).
