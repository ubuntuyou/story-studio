# Gate: Manuscript export (print / PDF + Markdown download)

Companion to `TICKET-manuscript-export.md` (APPROVED 2026-12-13). The build
is done when every box is checked. The agent verifies
behavior with a browser pass against a temp fixture (never the real vault);
the owner marks the experience gates.

Scope: frontend only (`web/index.html` + `web/app.js` + `web/style.css`). No
dependency added, no server changes, no vault writes, no API routes.

## Behavior acceptance tests

- [ ] `.export-bar` renders above the manuscript in the compile view only,
      with "Print / PDF" and "Download Markdown" buttons using the existing
      button idiom. (Browser geometry/DOM check.)
- [ ] Print / PDF: clicking the button calls `window.print()` (spy/interceptor
      shows the call). Print media shows only the manuscript content — topbar,
      binder, panel, statusbar, export bar, and interactive chrome all hidden —
      with manuscript typography preserved, and each scene starts on a fresh
      page (`break-before: page` on each of its `<h2>` headings except the
      first). (Browser pass with print media emulation; `page.pdf()` output
      visually verified — no chrome, clean pages, break per scene, comfortable
      measure.)
- [ ] Download Markdown: the downloaded file's bytes equal the response of
      `GET /api/manuscript` (captured blob compared byte-wise in the browser);
      the file is valid UTF-8 Markdown and renders correctly if re-opened.
- [ ] Both actions work against a temp QA fixture (never the real vault).
- [ ] No dependency added; editor, binder, corkboard, panel, compile views
      otherwise unchanged. (`package.json` diff carries only metadata if any;
      browser pass confirms the other views still work.)
- [ ] Light + dark verified for the export bar in the browser.

## Owner review gates

- [ ] The owner reviews the export flow live — both buttons, the print output
      (or an example PDF page), and the Markdown download — against a temp
      fixture. **Owner sign-off required before this is declared done.**
- [x] Q1 — page breaks: **page-break-per-scene** (owner 2026-12-13): each
      scene starts on a fresh page; agent verifies `break-before: page`
      behavior in the print pass.
- [x] Q2 — DOCX/EPUB: **approved as a follow-up ticket** (owner 2026-12-13).
      Not part of this build; the follow-up needs its own TICKET/GATE before
      any work (see HANDOFF).

## Out of scope (verified NOT touched)

- DOCX / EPUB export.
- Page-number footers, cover page, front matter, metadata editing.
- Second compile path / server-side export route.
- Changes to the editor, binder, corkboard, panel, dictionary, or note views.
