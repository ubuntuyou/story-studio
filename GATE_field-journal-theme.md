# Gate: Field Journal theme

Companion to `TICKET_field-journal-theme.md` (APPROVED 2026-12-29).
Done when every box is checked. Agent verifies via tests and browser QA
on the throwaway QA fixture; owner marks the visual review.

## Acceptance

- [x] `THEME_STYLES` includes `journal`; bootstrap script in
      `web/index.html` accepts it; settings menu shows **Field Journal**.
- [x] Light and dark token blocks exist for `journal` in `web/style.css`
      using the Style 5 mock-up values; no `prefers-color-scheme` rules.
- [x] Center panel has no dot background; it shows a faint flowing
      texture in both light and dark modes.
- [x] Cards have no dot background; journal treatment (accent top rule,
      italic serif title/body, accent scene number, dashed status) is
      visible; missing-scene danger treatment still works.
- [x] Timeline in journal uses the flow texture, not dots, and reads
      legibly in light and dark.
- [x] Settings menu with five theme buttons does not overflow or clip at
      desktop width and narrow viewport.
- [x] Theme persists across reload; existing four themes unchanged;
      `npm run check` green.
- [x] `git diff --stat` shows only the scoped frontend/test/doc files.

## Owner review

- [ ] Owner reviews Field Journal light and dark live and signs off.

## Build notes (agent, 2026-12-29)

- Verified on QA fixture (port 4612, removed afterwards): Field Journal
  light/dark corkboard, timeline light, settings menu at 1280px and 380px
  (scrollWidth 346 = clientWidth 346), reload keeps `journal` + Light.
- `npm run check`: 474/474 pass.
- Missing scene checked on the reading-path fixture: `.card.is-missing`
  top border resolves to journal `--danger` `rgb(156, 61, 42)`.
