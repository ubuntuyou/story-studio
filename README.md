# Story Studio

A local, Mac-only web studio for the *Winter's Fire* novel — a Scrivener-like
writing surface built on the owner's Obsidian vault. It reads and writes the
same Markdown files Obsidian uses; it keeps no separate database.

Mac only. Local only. Binds to `127.0.0.1`. No cloud, no runtime network call.

## Run it

```sh
npm install     # once
npm run build   # once, and whenever web/editor.js changes
npm start       # serves http://127.0.0.1:4599/
```

Environment variables:

- `VAULT` — starting location for the project picker (default: the user's home directory). The picker can browse anywhere from there.
- `PORT` — port to bind (default `4599`).

Open the URL in a current Chrome or Safari.

## Electron app

```sh
npm run app           # run the app from the repo (port 4600)
npm run app:build     # package dist/mac-arm64/Story Studio.app (macOS)
npm run app:build:win   # Windows NSIS installer (build on a Windows host)
npm run app:build:linux # Linux AppImage + deb (build on a Linux host)
```

Then open `dist/mac-arm64/Story Studio.app` and copy it to `/Applications`
if you want a Dock launch. The app starts the same server in-process and
uses fixed port 4600. Its storage is separate from the browser's, so the
first launch shows the default theme and no recent projects. The browser
workflow above keeps working unchanged.

## Quickstart — five minutes

You do not need any experience with this app. Here is the whole loop, start to finish:

1. **Run it** — `npm install` once, then `npm run build`, then `npm start`. Open the URL in
   Chrome or Safari.
2. **Create a project** — pick *Create a new project* and give it a name. Optionally pick a
   preset: **Novel** (~80,000 words), **Short story** (~12,000 words), or **Series**
   (~120,000 words). A preset only sets the word target; no prose, scenes, or synopsis is
   written.
3. **Write one scene** — open the project, click *+ Add scene* in the binder and give it a title,
   then start typing in the editor. Your words stay in your vault.
4. **Compile** — open the Compile tab to read everything together in a single manuscript.

That is the whole thing. Everything else — corkboard, timeline, snapshots — is optional.

## Layout

| Path | Contents |
| --- | --- |
| `server/vault.js` | Deep module. Surgical read/edit/write of notes, frontmatter, link resolver, compile. The only code that touches the filesystem. |
| `server/project.js` | Reads the Longform manifest; builds the project model (order, titles, synopses, statuses, word counts, excerpts). |
| `server/index.js` | Node HTTP server: static files from `web/` + JSON API. Enforces the path guard. Exports `startServer`. |
| `electron/main.js` | Electron main process: starts the server on port 4600 and opens one window on it. |
| `web/index.html` | Studio shell: binder, corkboard, editor, note view, compile view. |
| `web/app.js` | UI state and rendering. Wires the API to the DOM. |
| `web/api.js` | Fetch client for the server API. |
| `web/editor.js` | CodeMirror 6 setup. Bundled by esbuild into `web/bundle.js`. |
| `web/markdown.js` | Small dependency-free Markdown renderer. |
| `test/` | Node test runner tests. The vault module is tested against a temp copy of Winter's Fire. |

## What it does

- **Binder** — the seven scenes in `longform.scenes` manifest order, plus the
  plot note and character notes. Click an entry to open it.
- **Corkboard** — one card per scene: title, synopsis (or a prose excerpt when
  no synopsis exists), status, word count.
- **Editor** — one scene at a time. Manuscript typography, live word count,
  synopsis and status fields, non-destructive atomic save with an mtime
  check. Unsaved edits are guarded against accidental discard.
- **Notes** — character and plot notes, rendered from the same vault files,
  with clickable wiki links (`[[name]]`) that open the target note.
- **Compile** — all scene bodies joined in binder order into one readable
  manuscript.

## What it does not do

No scene reordering, no DOCX/EPUB export, no other projects, no snapshots, no
attachments, no AI coach, no multiplayer. The studio complements Obsidian —
it does not replace it, and it does not replace the Longform plugin.

## Tests

```sh
npm test
```

The tests build a temp copy of the Winter's Fire folder under `/tmp/` and run
the module-level and HTTP-level tests against it. **The tests never touch the
real vault.** The web/bundle.js and node_modules/ are gitignored.

## Spec and gates

See `ARCHITECTURE.md` for the durable decisions and module seams,
`GATE.md` for the v0.1 acceptance checklist, and `HANDOFF.md` for current
state. The archived original specs live in `archive/specs/` (historical
record). The owner signs off on the
non-destructive write proof (A5–A7) and the UX before the studio writes to
the real vault.
