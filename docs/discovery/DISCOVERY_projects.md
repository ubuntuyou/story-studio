# DISCOVERY — projects.js

Notes on the project-lifecycle module. Updated when the contract changes.

## Invariants

- **Every project route validates the `X-Project-Path` header per request.** The server
  never holds current-project pointers; the frontend owns the "open" state.
- **The manifest file name is never assumed.** A project is any root `*.md` with a parseable
  `longform:` block. `findManifest` refuses on zero or multiple matches (naming both) — never picks one.
- **Display title = manifest `longform.title` (unquoted, quotes stripped) else folder basename.** Never the file name.
- **Scaffold is exclusive by construction.** Folders + files are created with `wx`/`mkdirSync`
  collision refusal — never renamed, overwritten, or recycled.
- **Create refuses early on title validation.** `sanitizeTitle` contract: trim/collapse whitespace,
  1–80 chars, no `/\:*?"<>|` or control chars, no trailing dot.
- **Browse never leaves the tree by path arithmetic.** It only lists immediate children of the
  given absolute dir, realpath-resolves the target, refuses non-dirs and unreadable dirs.
- **Realpath pitfalls.** macOS temp dirs (`/tmp`) realpaths to `/private/tmp/...`; tests compare against
  `fs.realpathSync`, not the raw passed path. `resolveSnapshotRel` and friends use the same guard.

## Gotchas

- `longformRegion` recovers the block region unpadded by any fixture paranoia — the region regex tolerates
  CRLF by normalizing before matching.
- The create scaffold writes the manifest with `joinNote`-style content built directly in projects.js —
  do not route it through the surgical edit helpers (those are for existing manifests).
- The scaffold's optional `preset: { name, wordTarget }` (web form picker, Novel/Short story/Series) adds
  a single `  wordTarget: N` line at the tail of the `longform:` block — the same insertion position the
  target writer's surgical edit uses — and touches nothing else. No other keys, prose, scenes, or synopsis
  text are written. No-preset create is byte-identical to the no-preset seed.
- Preset validation happens before the folder exists: `name` non-empty string, `wordTarget` integer
  1..1,000,000. Stored presets never get re-validated on read (the manifest is the single source of truth).
- Plot seed is tag-only `---\ntags: [Plot]\n---` — intentionally minimal.
