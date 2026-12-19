# TICKET: Topbar tabs with icons, centered in the top bar

Status: approved (built 2026-12-15; `GATE_topbar-tabs.md` all boxes checked). Companion gate: `GATE_topbar-tabs.md`

Revision (owner, 2026-12-15): the three-tab group is CENTERED in the top bar
instead of right-aligned to the panel's left edge. The alignment change
supersedes the original right-edge-alignment spec.

Scope: `web/index.html` (nav markup) + `web/style.css` (`.topbar` / `.views` / new `.view-tab` styles (the old `.view-btn` was replaced)). No server changes, no new dependency, no JS
logic changes — view switching, `is-active` sync, `Alt+1/2/3`, the compile hash
link behavior and the picker-mode visibility all stay as-is.

## Problem

The three view switchers are text pill buttons (`Corkboard` / `Editor` /
`Compile`) sitting in the top bar. They become icon tabs; the owner wants the
three-tab group centered in the top bar (2026-12-15 revision — previously
right-aligned to the panel's left edge).

## Expected behavior

- **Tabs** — the three viewers become equal-sized tabs along the top bar: same
  width, same height, centered icon only (no words).
- **Icons** — from left to right, `Corkboard` = pin/pushpin, `Editor` = fountain
  pen, `Compile` = open book. Inline SVG (stroke-based, `currentColor`, no fill
  beyond stroke), sized ~20px. Inline SVG only — no icon library dependency.
- **Alignment** — the three-tab group is centered in the top bar. Concretely:
  `.topbar` becomes a three-column grid (`1fr auto 1fr`) with `.brand` pinned to
  the left cell and `.close-project-btn` pinned to the right cell. The nav never
  shifts close-project or brand, and the same centering holds below 900px.
- **Hover hint** — each tab carries a `title` attribute with its plain-English
  name ("Corkboard" / "Editor" / "Compile"); it also serves as `aria-label`.
  Native browser tooltip, no custom tooltip component. A focused tab shows a
  visible focus ring (`:focus-visible`).
- **Active state** — the active tab keeps an accent fill/border as today;
  the click/`is-active` tracking in `showView()` is untouched.
- **Responsive** — tabs are centered in the top bar at every width, including
  below the 900px breakpoint where the panel stacks below; no misalignment.
- **All three become `<button type="button">`** with the same `data-view`
  values — including Compile (drops the `<a href="#/compile">` pill in favour
  of the existing `data-view` click wiring, which already covers it).

## Not in scope

- Custom tooltip component (native `title` only), icons beyond the three
  views, changing active-state colors/borders, moving `close-project` out of
  its current position in the top bar.

## Acceptance criteria (gate)

- [x] Three equally sized tabs in the top bar; only icons, centered; no text.
- [x] Pushpin / fountain pen / open book from left to right.
- [x] The three-tab group is centered in the top bar (owner-approved revision);
      brand and close-project remain at the left/right edges.
- [x] Native hover tooltip + `aria-label` per tab ("Corkboard" / "Editor" /
      "Compile"); visible `:focus-visible` ring.
- [x] Active/hover styling, `is-active`, `Alt+1/2/3` switching, hash routing,
      and picker-mode hiding all behave exactly as before.
