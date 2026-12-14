> **Archived historical spec (2026-12-13).** The durable decisions and
> behavior from this spec live in `ARCHITECTURE.md` (product decisions +
> per-version sections). Treat this file as history, not current state.

# SPEC: Dictionary autocorrect (v0.3)

Status: draft — awaits owner review. No code exists yet.

Builds on v0.2 (rail editing). This spec adds an **editable dictionary of
typed → spelling pairs** that auto-replaces words in the editor. The owner
types character and location names without accents ("Aodhan", "Seain",
"tir na nog") and the editor replaces them with the proper spelling.

## Motivation

The owner types accented names by hand in Windows (miserable) and macOS
(marginally better). Real usage confirms the pain — prose in the vault's own
scenes contains unaccented spellings: "Aine" (11×), "Aodhan" (11×),
"Mathuna" (8×), "Tighernan" (5×). The app must not wait for the owner to
retype the names with accents; the editor should fix them as they are typed.

## Terms

- **Dictionary**: the studio-owned list of entries. It never lives in the
  vault — it is not novel content.
- **Entry**: `{ typed, spelling }`. `typed` is the exact text the owner
  types (any case, any punctuation); `spelling` is the proper spelling
  the autocorrect inserts. Multi-word capable ("tir na nog" →
  "Tír na nÓg").
- **Trigger**: the folded form of `typed`. See below.
- **Folded form**: lowercase → NFD normalize → strip combining diacritics →
  normalize quote/dash variants (`’`/`‘`→`'`, `–`/`—`→`-`) → collapse
  whitespace.
- **Word**: a run of Unicode letters (`\p{L}`) and numbers (`\p{N}`). Every
  other character — punctuation, brackets, quotes, emphasis marks,
  apostrophes, hyphens — is a **boundary character** and triggers a check.
- **Canonical**: the `spelling` of an entry.

## Design decisions

These are decided, not open. Change only by amending this spec.

- D1. **Studio-side storage (localStorage), not the vault.** Entries live in
  the browser's `localStorage` under one key (`story-studio.dictionary`),
  holding a JSON array of `{ typed, spelling }`. The studio never writes
  the vault for this. Known tradeoff — loss on browser data clear, not
  synced across machines — which is acceptable for a Mac/local, single-user
  app. Rejected alternatives: a `Dictionary.json` inside `Winter's Fire/`
  (rejected — the dictionary is not novel content) and a studio-side file
  on disk (rejected — server-side fs plumbing the feature does not need).
- D2. **The dictionary is hand-maintained, not derived at read time.**
  Removing an entry must work unconditionally, so there is no derived
  fallback — only what the studio wrote. The vault is used only for
  one-click seeding (an explicit user action), never at read time.
- D3. **Autocorrect lives in the editor body only.** Not in the synopsis /
  status fields, the note view, or the compile view (read-only rendering).
- D4. **Matching is exact, not fuzzy.** Fold both sides and require an
  exact suffix match of the trigger at the boundary. Typo tolerance and
  plural rules are out of scope.
- D5. **The replacement is always the canonical spelling** — never a
  case-preserved variant of the typed text. If the raw matched text already
  equals the spelling, nothing happens.
- D6. **Firing is on every boundary character.** Space, Enter, punctuation,
  brackets, quotes, asterisks, underscores, apostrophes — any character
  that is not a Unicode letter or number — plus Enter. When a match is
  found, the handler replaces `[start, caret)` with `spelling` and
  inserts the boundary character (a newline for Enter) — one transaction,
  so it is one undo step. Modifier keys, arrow keys, and non-character
  events are ignored.
- D7. **D6 makes possessives and emphasis automatic — no special rules.**
  "aine's" fires at the apostrophe (it is a boundary character) and leaves
  the trailing "s" alone; "*aine*" fires at the closing asterisk and
  leaves the emphasis marks around the corrected word; "[[aine o faolain"
  fires at the space inside the name and the match range excludes the
  brackets. Markdown tags are never stripped.
- D8. **No period-attempt logic.** If the raw matched text already equals
  the spelling, the handler returns `false` (default behavior). This is
  how "correct input" is detected.
- D9. **Entry removal asks for the exact consequence** before deleting
  anything, consistent with v0.2's removal pattern. Adding is immediate.
- D10. **Toggle.** The editor toolbar gets an **Autocorrect: on/off**
  switch. On by default, session-scoped (not persisted). When off — Space,
  Enter, and every other boundary character behave normally.

## Scope — tickets

### T1 — Dictionary engine (`web/dictionary.js`) — pure, node-testable

- `fold(text)` — the folded form (see Terms).
- `normalizeEntry({ typed, spelling })` — trims, collapses whitespace,
  validates (`typed`/`spelling` both 1–80 chars after trim, no control
  characters), returns `{ ok, entry }` or `{ ok: false, detail }`.
- `createDictionary(entries)` — builds the match index. Entries whose
  folded trigger is empty are skipped. Entries with identical folded
  triggers are ambiguous: both are skipped (never silently corrected) and
  reported in a `skipped` list. Returns `{ index, skipped }`.
- `matchAt(index, lineText, caret)` — returns `{ start, end, spelling }`
  or `null`:
  - Fold the line so far (`lineText.slice(0, caret)`).
  - Find the longest entry whose folded trigger is a suffix of it.
  - Require the character before the match (raw text) to not be a Unicode
    letter or number — otherwise the trigger is mid-token ("ulfx" must
    never match "ulf"). Line start is a boundary.
  - Skip if the raw matched text equals the spelling (D8).
- `seedEntries(titles)` — the vault seeding rule, pure:
  - Skip any title with no diacritics — nothing to correct.
  - **Person titles** (contain ` mac ` case-insensitively, ` Ó `/`Ò` (either
    case), or exactly two words): derive one entry per part with a
    diacritic — first part and family part split at the mac/Ó separator,
    or at the single space for two-word titles. Never derive the full
    title (it is redundant — typing the full name corrects part by part
    with identical final text).
  - **Place / multi-word titles without a person structure** (e.g.
    "Tír na nÓg"): derive one full-title entry.
  - Dedupe on the folded trigger; dedupe against already-present entries.
  - Returns `{ entries: [...], added, skipped }` where `added` is the new
    count and `skipped` the number of titles ignored.
- No imports beyond stdlib; no DOM; no `fs`; no network.
- Tests (`test/dictionary.test.js`): fold (diacritics, quotes, dashes,
  whitespace), suffix matching, longest match beats shorter, boundary rule,
  canonical no-op, possessive firing through boundary characters, multi-word
  trigger, empty trigger skipped, ambiguous trigger skipped, case-insensitive
  typed text, seed derivation (mac/Ó/2-word persons, place titles,
  no-diacritic skip, shared family entries, existing-entry skip).

### T2 — Editor wiring (`web/editor.js`)

- `initEditor(container, { initialBody, onChange, getDictionary, isEnabled })`.
  `getDictionary()` returns the current entries; `isEnabled()` reports the
  toolbar toggle. Both are live getters — no editor rebuild on change.
- Add a `keydown` handler (`view.domEventHandlers`). On a printable boundary
  character or Enter, when `isEnabled()`, compute the match against the
  doc at the caret; on a match, preventDefault, dispatch one transaction
  replacing `[start, caret)` with `spelling` + the boundary character
  (newline for Enter). Cursor lands after the inserted text. Return `false`
  otherwise — default behavior unchanged.
- Modifier-key, arrow, and non-text keys are ignored.
- The handler never touches frontmatter, the synopsis/status fields
  (handled by the shell, not the editor), or the note view.
- The editor's existing `onChange` flow handles dirty tracking, word count,
  and status bar — nothing else changes.
- Bundle rebuilt (`npm run build`) — required after `web/editor.js` changes.

### T3 — Rail UI (`web/index.html`, `web/app.js`, `web/style.css`)

- New **Dictionary** rail section below Characters (always open, matches the
  v0.2 rail pattern — no modals): heading, `<ul>` of entries, `+ Add` slot,
  **Import from vault** button, empty state.
- Each entry row: `typed → spelling` + remove `×` (labelled
  `Remove <spelling>`, always focusable). Remove asks for a confirmation
  showing the exact consequence before anything is deleted. Status bar
  reports the outcome ("Entry added — aine → Áine." / "Entry removed —
  aine." / "Dictionary imported — N added.").
- `+ Add` inline prompt: two inputs (typed, spelling) + Add/Cancel buttons.
  Enter = Add; Escape/blank = Cancel. Errors surface in the section (same
  pattern as v0.2). Duplicates rejected with a conflict message.
- **Import from vault** button: builds the seed list from the loaded project
  model (character titles, scene titles, plot title), appends only
  missing entries, writes localStorage, re-renders the rail. No
  confirmation — additive and reversible entry by entry. Status bar reports
  `added`/`skipped`.
- Empty state: "No dictionary entries."
- Toggle in the editor toolbar (session-scoped, no persistence).
- After any mutation, the rail re-renders; the editor's getter sees the
  refreshed entries.
- Persistence: localStorage write on every mutation; entries are reloaded
  from localStorage at startup. No server involvement.

### T4 — Browser QA + docs

- Browser QA pass against a temp fixture (never the real vault) running
  every item in the Verification section, plus the v0.1/v0.2 regression
  checks (unsaved-changes guard, Save, mtime refresh).
- Docs: `ARCHITECTURE.md` (new deep module + dictionary seam), `CLAUDE.md`
  (new v0.3 section), `HANDOFF.md`, `CHANGELOG.md` per the keep-alive rules.

## Seeding worked example (expected output of the Import button on the
current vault)

From the 12 character files with diacritics plus one scene:

| Source | Derived entries |
| --- | --- |
| Áine Ó Faoláin | aine→Áine, o faolain→Ó Faoláin |
| Aodhán Ó Faoláin | aodhan→Aodhán |
| Brothers Ó Faoláin | (o faolain already present) |
| Clan Ó Faoláin | (o faolain present) |
| Clan Mathúna | mathuna→Mathúna |
| Fachtna Mathúna | (mathuna present) |
| Lonán Ó Faoláin | lonan→Lonán |
| Muirgheal mac Seáin | seain→Seáin |
| Rian Mathúna | (mathuna present), rian has no diacritic |
| Tighernán Ó Cuilinn | tighernan→Tighernán, o cuilinn→Ó Cuilinn |
| Tír na nÓg (scene) | tir na nog→Tír na nÓg |

Final set: 9 entries — aine, aodhan, mathuna, lonan, seain, tighernan,
o faolain, o cuilinn, tir na nog.

## Verification

- Unit: T1 tests green (`npm test`).
- Browser QA on a temp fixture copy (never the real vault):
  1. Open a scene, type "aine" + Space → "Áine".
  2. Type "tir na nog" + Enter → "Tír na nÓg\n".
  3. Type "aodhan" mid-sentence + Space → "Aodhán".
  4. Type the full correct spelling + Space → no change (D8).
  5. Type "ulfx" + Space → no change (boundary rule).
  6. Wiki link: `[[aine o faolain]]` typed step by step → `[[Áine Ó Faoláin]]`.
  7. Emphasis: `*aine*` typed → `*Áine*`.
  8. Possessive: "aine's" typed → "Áine's".
  9. Non-trigger words ("stine") unchanged.
  10. Toggle off → boundary characters behave normally; toggle on → corrections resume.
  11. Add an entry via the rail (typed + spelling) → corrected in a scene
      immediately, persisted across reload.
  12. Remove an entry (confirm) → same word no longer corrects.
  13. Import from vault → rail lists 9 entries; import again → "0 added"
      (idempotent).
  14. Unsaved-changes guard, Save, mtime refresh flow unchanged.

## Out of scope (explicit)

- No autocorrect in Obsidian itself or system-wide expanders.
- No automatic derivation at read time — the import is an explicit,
  one-click action.
- No fuzzy matching, typo tolerance, plural rules, or case preservation.
  (See bottom — easy to add later if wanted.)
- No multi-word entries beyond what the matcher handles; no reordering of
  entries (remove + re-add covers changes).
- No mtime guard on the dictionary — studio-owned, browser-local storage;
  no concurrent-writer story.
- Paste does not trigger the autocorrect — pasted text carries no boundary
  key. Manual fix is acceptable for now; see TICKET-dictionary-paste.md
  for the future ticket.
- Entries are never auto-deleted.

## Known boundaries

- Entries stored in localStorage can be lost on browser data clear and are
  not synced across machines. A studio-side file would be needed for that;
  deliberate rejection (D1) for this feature.
- Entry removal is confirmed but the previous entry must be re-added by the
  owner if desired.

## Why this is easy to change later

The matcher is a pure module (`web/dictionary.js`), the editor only reads
entries through a getter, and the rail reads/writes localStorage through
`app.js`. Adding fuzzy matching (e.g. distance-1 on the folded trigger,
gated by a threshold parameter or a separate toggle) is a change to
`matchAt` plus tests — no editor, storage, or UI changes. The vault-side
storage variant (a `Dictionary.json` on disk) is replaceable in `app.js`
persistence code alone. Neither is specced here; both are documented as
deliberate non-goals for v0.3.

## Gates

- Owner reviews this spec and the tickets before the build closes.
- Owner confirms the acceptance boxes in `GATE_dictionary.md` before the
  feature is declared done (GATE created after spec approval).

## Docs touched by the build

- `ARCHITECTURE.md` — new deep modules (`web/dictionary.js`) and the
  dictionary seam.
- `CLAUDE.md` — new v0.3 section.
- `HANDOFF.md`, `CHANGELOG.md` — per the keep-alive rules.
