# CLAUDE.md — Story Studio

Project-specific instructions and living memory for agents working in this repo.

## What this is

Local, Mac-only web app for the Winter's Fire novel (see `SPEC_story-studio.md`).
Node server on localhost + vanilla ES-module frontend. Reads and writes the
Obsidian vault at `~/Obsidian/My Vault` — never copies it.

## Ground rules

- **Nothing outside `vault.js` imports `fs`.** All filesystem access lives in
  `server/vault.js`. Everything else calls its exported functions.
- **Surgical writes only.** A save edits only the target region. Never
  re-serialize frontmatter. Keep unknown fields and their order byte-for-byte.
- **The real vault is the owner's source of truth.** Never clobber bytes. Never
  write outside `Winter's Fire/`.
- **Tests never touch the real vault.** The vault module and API tests run
  against a temp copy under `/tmp/`. Never author test prose into the repo —
  Winter's Fire text stays out of git (`.gitignore` covers `node_modules/` and
  `web/bundle.js`; the vault is outside the repo).
- **Owner-review gates stay open.** The spec review, the non-destructive write
  proof (A5–A7), and the MVP UX review are the owner's to sign off. Do not
  check those boxes, and do not declare the studio done without them.
- **Only rebuild `web/bundle.js` when `web/editor.js` changes** — it is
  gitignored and buildable with `npm run build`.

## Commands

```sh
npm install
npm run build   # esbuild bundle of web/editor.js → web/bundle.js
npm start       # node server/index.js (env: VAULT, PORT)
npm test        # node --test "test/*.test.js"
```

## v0.2 rail editing

- Rail click opens kind-aware edit mode for scenes, plot note, and
  characters — not the read-only note view. Corkboard "Open in editor" stays
  scene-only; wikilink clicks stay read-only.
- Per-section add affordances (inline prompts, no modals): scenes and
  characters prompt for a title; the plot note recreates `Plot/Winter's Fire.md`
  immediately. Every item removal requires a confirmation showing the exact
  consequence.
- Scene add order: manifest append **first**, then file. Scene remove order:
  file first, then manifest entry (owner-confirmed). Scene deletion is
  mtime-guarded and refuses BEFORE any deletion on a stale manifest mtime.
- Titles are sanitized (1–80 chars, no `/\:*?"<>|` or control chars, no
  trailing dot, whitespace collapsed). Duplicate titles are rejected per
  section before any file is touched.
- `GET /api/project` carries `manifestMtimeMs`; DELETE sends it back.
- Tests live in `test/items.test.js` (title rules, scenes-list surgery,
  create/delete incl. honest-missing + stale-mtime refusal, API round-trip).

## Cautions

- The manifest (`Winter's Fire Manuscript.md`) is Longform 2.0+/2.1.0.
  `longform.scenes` is the authoritative scene order — never derive order from
  filenames or the plot note's `related:` list.
- Only Birth of a Flame has a `synopsis:` in frontmatter. No scene has
  `status:` yet. The corkboard falls back to a prose excerpt when synopsis
  is absent.
- Scene bodies use `cssclasses: [indent]` typography and wiki-link day title
  markers (`[[Winter's Fire]]`). These are structural, not prose — strip them
  from excerpts and word counts; keep them in the editor and on disk.
- Obsidian CLI and Remotely Save sync are owner-run (`obsidian command id=remotely-save:start-sync`)
  after a batch of writes — they need Obsidian running. Do not trigger them
  from the app.

## Keeping docs alive

Update `ARCHITECTURE.md` when a seam or decision changes. Update `HANDOFF.md`
after every change. Update `CHANGELOG.md` per the Keep a Changelog convention.
Update `DISCOVERY_vault.md` when a gotcha appears.
