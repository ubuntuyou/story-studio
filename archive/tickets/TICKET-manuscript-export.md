# TICKET: Manuscript export (print / PDF + Markdown download)

Status: **done** — built, verified, and owner-signed off 2026-12-15 (`GATE_manuscript-export.md` all boxes checked).
Companion gate: `GATE_manuscript-export.md` (live owner review of the built flow is a gate box here).

Scope: frontend (`web/index.html` + `web/app.js` + `web/style.css`) only. No new
dependency, no server changes, no vault writes, no API routes.

## Context

The compile view (`#view-compile`) renders the whole manuscript: every scene
body joined in binder order with `## <scene title>` headings
(`server/vault.js` `compile()` → `GET /api/manuscript` → `web/app.js`
`renderCompile()`). It is read-only and there is no way to take the manuscript
out of the studio: no print/PDF, no download, no deliverable for an editor or
age. This is F1 from the writer-facing gaps analysis (2026-12-13).

## Problem

A finished draft cannot be handed off. For an aspiring writer the end goal is
sending the book to a reader, editor, or agent — the current studio gives an
internal picture of the draft but nothing you can take with you.

## Expected behavior

- The compile view gains an `.export-bar` above the manuscript (Print/PDF and
  Download Markdown buttons, pointer-only, same `.btn` idiom as the rest of
  the app).
- **Print / PDF** — clicking "Print / PDF" calls `window.print()`. New
  `@media print` rules in `web/style.css`: hide `.topbar`, `.binder`,
  `.panel`, `.statusbar`, the export bar, and all other interactive chrome;
  show only the manuscript content; keep manuscript typography (serif,
  comfortable measure); **each scene starts on a fresh page**
  (`break-before: page` on each scene `<h2>` except the first — owner decision,
  2026-12-13).
- **Download Markdown** — clicking "Download Markdown" downloads a `.md` file
  whose bytes are exactly the Markdown returned by `GET /api/manuscript`
  (same call the view renders — no second compile path). Filename:
  `Winter's Fire — manuscript.md` (ASCII fallback if the title is not safe;
  same sanitize-title spirit, frontend-side only).
- Both actions work with zero server changes and zero new dependencies.

## Out of scope

- DOCX / EPUB export. These need either a new npm dependency or a hand-rolled
  OOXML writer — an owner decision, not something to invent inside this PR.
  **Approved as a follow-up ticket by the owner 2026-12-13** (not part of this
  build; it needs its own TICKET/GATE before any work).
- Page-number footer via `@page` CSS — browser support is inconsistent
  (Chrome print margins vary by version; Safari ignores most of it). Not
  gated; note honestly at review.
- Cover page / front matter / title page / page numbers / chapter numbering.
- Scene page-break-per-scene — resolved 2026-12-13: each scene starts on a
  fresh page (see Expected behavior).
- Editing metadata (author, year).

## Server contract

None. `GET /api/manuscript` is unchanged. No new routes, no new server files,
no vault writes, no manifest edits.

## Acceptance criteria (for the future session)

- [x] `.export-bar` renders above the manuscript in the compile view; buttons
      use the existing button idiom; hidden/inert outside the compile view.
- [x] Print / PDF: clicking the button calls `window.print()`; print media
      shows only the manuscript (chrome hidden) with manuscript typography;
      rendered page verified via `page.pdf()` against a temp fixture (never
      the real vault).
- [x] Download Markdown: the downloaded file's bytes equal the response of
      `GET /api/manuscript` (verified by intercepting/capturing the blob in a
      browser pass); the file is a valid UTF-8 Markdown manuscript.
- [x] Both actions work against a temp QA fixture (never the real vault).
- [x] No dependency added; no server, vault, or API changes; editor/binder/
      corkboard/panel views unchanged.
- [x] Light + dark verified in the browser where applicable (the export bar).

## Decisions (owner, 2026-12-13 — live review still pending)

- Q1 — **page-break-per-scene**: each scene starts on a fresh page
  (`break-before: page` on each scene `<h2>` except the first).
- Q2 — **DOCX/EPUB: approved as a follow-up ticket** (not in this build).

## Constraints / design notes for the future session

- The download action reuses the exact Markdown the view renders. Do not add
  a second compile or serialization path, and do not re-render through a
  different renderer's HTML.
- Print CSS lives in `web/style.css` inside an `@media print` block — one
  module for app styles, per the existing single-stylesheet pattern. No new
  stylesheet file.
- This is frontend-only; do not duplicate the export into the server or add
  a `/api/export` route.
- Verify against a throwaway fixture (`scripts/qa-server.js`,
  `scripts/fixtures/<name>.json`) — never the real vault.

## Notes / gotchas

- `GET /api/manuscript` returns `{ markdown }` (see `web/api.js`
  `getManuscript()`); reuse the same fetch, do not re-derive the text.
- Scene headings render as `<h2>` in `#view-compile` (from `## ` markers
  through `web/markdown.js`) — the print rule targets that element class.
- `window.print()` cannot be captured by a screenshot; verify by intercepting
  the call (route interception or a spy in the browser console) and by
  rendering the print CSS with `page.emulateMedia({ media: 'print' })` +
  `page.pdf()` in Playwright.
- Unsaved-changes guard is untouched (the export reads the server-compiled
  manuscript, which is always current as of the last refresh).
