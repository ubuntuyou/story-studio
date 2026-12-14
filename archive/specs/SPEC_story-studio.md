> **Archived historical spec (2026-12-13).** The durable decisions and
> behavior from this spec live in `ARCHITECTURE.md` (product decisions +
> per-version sections). Treat this file as history, not current state.

# SPEC: Story Studio v0.1.0

Status: draft, awaits owner review. This spec is a living doc until the plan
gate closes.

Source: owner request. Joe wants a Scrivener-like web studio for the
Winter's Fire novel. It reads and writes his Obsidian vault. The owner
confirmed four decisions: Mac only and local; complementary to Obsidian;
scoped to Winter's Fire; no AI coach.

## Terms

Use these names exactly. Do not use synonyms.

- **Vault**: the Obsidian Markdown folder at `~/Obsidian/My Vault`.
  It is the source of truth. The studio never copies or moves it.
- **Project**: the `Winter's Fire/` folder inside the vault. One novel. The
  studio manages only this project.
- **Scene**: one Markdown note in `Beats/` that holds one prose segment. The
  owner calls scenes "beats." The manifest calls them "scenes." This spec uses
  "scene."
- **Manifest**: `Winter's Fire Manuscript.md`. A Longform file. Its frontmatter
  defines the binder. It holds no prose.
- **Binder**: the ordered list of scenes. The studio reads it from
  `longform.scenes` in the manifest. This list sets the reading order, not
  filenames and not the plot note.
- **Corkboard**: a grid with one card per scene. Each card shows the scene
  title, the synopsis, and the status.
- **Card**: one scene tile on the corkboard.
- **Note**: any Markdown file in the project.
- **Frontmatter**: the YAML block between two `---` lines at the top of a note.
- **Compile**: join the scene bodies in binder order into one manuscript.
- **Round-trip**: read a note, edit part of it, write it back. A round-trip
  must not change any byte outside the edited region.
- **Manuscript typography**: the indented prose style the owner sets with the
  `indent` CSS class.
- **Wiki link**: a double-bracket reference like `[[Winter's Fire]]`. It points
  to another note by name.

## Part 1: General

### Scope

Story Studio is a local web app for writing the Winter's Fire novel. A small
Node server runs on the owner's Mac. The server serves a browser UI and a JSON
file API. The API reads and writes Markdown notes in the `Winter's Fire/`
project folder. The studio is a writing surface. It complements Obsidian.
Obsidian stays the sync and index engine. The studio replaces neither Obsidian
nor the Longform plugin. The owner works through scenes in a binder and a
corkboard, writes prose in a focused editor, and reads a compiled manuscript.

### Constraints

- C1. Mac only and local only. The server binds to localhost. No cloud service
  and no runtime network call.
- C2. The vault is the source of truth. The studio reads and writes the same
  Markdown files Obsidian uses. The studio keeps no separate database.
- C3. Writes are non-destructive. The studio changes only the target region of
  a note. It keeps frontmatter and unknown fields byte for byte. It writes
  atomically with a temp file and a rename.
- C4. Scene order comes from `longform.scenes` in the manifest. The studio does
  not infer order from filenames or from the plot note `related:` list.
- C5. Scope is `Winter's Fire/` only. The studio does not browse, search, or
  edit the rest of the vault.
- C6. No AI coach. No plugin system. No multiplayer.
- C7. Minimal dependencies. A small Node server and a vanilla ES module
  frontend. One bundler step serves the editor only.
- C8. Wiki links resolve to vault note paths. Resolution matches by basename,
  case-insensitive, like Obsidian.
- C9. The studio never writes outside `Winter's Fire/`. It rejects any path
  that escapes the project folder.

### Non-goals

- N1. Replacing Obsidian: sync, graph, plugins, mobile, or the rest of the
  vault.
- N2. Managing story projects other than Winter's Fire in the MVP.
- N3. An AI writing coach.
- N4. Drag-and-drop scene reordering that rewrites the manifest. The MVP reads
  order. Reordering is deferred.
- N5. DOCX, EPUB, or PDF export. The MVP compiles to an on-screen manuscript.
  File export is deferred.
- N6. Version snapshots or undo history. Obsidian file recovery and the owner's
  backups cover this.
- N7. Image or attachment embedding in the editor.

## Part 2: Product

### What to build

The studio lets the owner open Winter's Fire, see every scene, write a scene,
and read the whole manuscript in order.

1. A local server serves the studio UI and a JSON file API scoped to
   `Winter's Fire/`.
2. A binder sidebar lists the scenes in manifest order. It also lists the plot
   note and the character notes. The owner clicks an entry to open it.
3. A corkboard shows one card per scene. A card shows the scene title, the
   synopsis, and the status. If a scene has no synopsis, the card shows a prose
   excerpt instead.
4. An editor opens one scene. It shows the prose with manuscript typography. It
   counts words live. The owner edits the body, the synopsis, and the status.
   The studio saves without damage.
5. Wiki links resolve. `[[Winter's Fire]]` and character names become
   clickable. A click opens the target note.
6. A compile view joins the scene bodies in binder order into one continuous
   manuscript for reading.
7. The studio detects outside changes. It never clobbers a note that Obsidian
   or the owner edited since the studio opened it.

### Where it lives

The project root is `~/story-studio/`. The server and the frontend
live in separate trees. The `vault` module is the only code that touches the
file system.

| Path | Contents |
| --- | --- |
| `server/vault.js` | Deep module. Surgical read, edit, and write of notes. Frontmatter parse and targeted field set. Wiki link resolver. Compile. Atomic write. |
| `server/project.js` | Reads the manifest and builds the project model: scene order, titles, synopses, statuses, word counts, excerpts. |
| `server/index.js` | Node HTTP server. Serves static files from `web/` and the JSON API. Enforces the path guard. |
| `web/index.html` | Studio shell: binder, corkboard, editor, compile view. |
| `web/app.js` | UI state and rendering. Holds the current scene. Wires the API to the DOM. |
| `web/editor.js` | CodeMirror 6 setup, manuscript typography, live word count. |
| `web/api.js` | Fetch client for the server API. |
| `package.json` | Scripts: `build` bundles the editor, `start` runs the server. |

### Interfaces

The server exposes a small JSON API on localhost. The frontend talks to it
through `api.js`.

- `GET /api/project`: binder metadata and the scene list. Each scene carries
  path, title, synopsis, status, word count, and excerpt.
- `GET /api/note?path=<rel>`: one note as frontmatter and raw body. It returns
  the file mtime for the concurrency check.
- `PUT /api/note`: save one note. The body carries path, the new body, the new
  synopsis, the new status, and the mtime the client read. The server rejects a
  stale mtime. It returns the new word count.
- `GET /api/manuscript`: the compiled manuscript as one Markdown string.

The `vault` module hides these behind one interface:

- `readProject(vaultPath, projectRel)`: the project model.
- `readNote(path)`: frontmatter and body.
- `writeNote(path, { body, synopsis, status }, expectedMtime)`: atomic surgical
  save.
- `resolveLink(name, index)`: the note path for a wiki link name.
- `compile(project)`: the manuscript string.

### Patterns to follow

- Surgical write. Split the note at the frontmatter delimiters. Replace only the
  target region. Keep every other byte unchanged. Write to a temp file, then
  rename.
- Never re-serialize frontmatter. Edit the `synopsis:` or `status:` line in
  place. Insert the line when it is absent. Leave all other fields and their
  order untouched.
- Optimistic concurrency. The client reads the mtime. The server checks the
  mtime before it writes. A mismatch means Obsidian or the owner changed the
  file. The server rejects the write and asks for a reload.
- One file-system seam. Only `vault.js` imports `fs`. Everything else calls its
  functions.
- Link index. Build a basename index per project read. Resolve
  case-insensitively. On an ambiguous name, pick the first match and flag it.
- Word count. Strip Markdown syntax and wiki link brackets. Count words. Update
  live on input.

## Part 3: Execution

### Build order

1. Scaffold and doc kit. Project root, `package.json`, server skeleton, static
   serving, and the required docs.
2. Vault module. Surgical read, edit, and write. Frontmatter. Link resolver.
   Compile. Test against a fixture copy of Winter's Fire.
3. Project model. Read the manifest binder. Map scenes to files. Build titles,
   synopses, statuses, word counts, and excerpts.
4. UI shell. Binder sidebar and corkboard grid, rendered from `/api/project`.
5. Editor. CodeMirror 6 Markdown. Open a scene. Live word count. Synopsis and
   status fields. Non-destructive save with an mtime check.
6. Links and compile. Resolve wiki links. Render the compiled manuscript.
7. Verify. End-to-end run against the real vault. Prove the round-trip
   guarantee. Full lifecycle check.
8. Document. Update ARCHITECTURE, CHANGELOG, HANDOFF, and DISCOVERY.

### Acceptance tests

- A1. `npm start` launches the studio on localhost with no console error in a
  current Chrome or Safari.
- A2. The binder lists all seven scenes in exact manifest order: Birth of a
  Flame, Imbolc, Portent, The Hunt, Into the Storm, Confrontation, Tír na nÓg.
- A3. The corkboard shows one card per scene. Birth of a Flame shows its
  synopsis. A scene with no synopsis shows a prose excerpt.
- A4. Opening a scene loads its prose with manuscript typography and a correct
  live word count.
- A5. Saving an edited body writes to the vault file. Reopening shows the saved
  text. Untouched regions stay byte-identical.
- A6. Saving a synopsis or status change alters only that frontmatter line. All
  other bytes are preserved.
- A7. A no-op save leaves the file byte-identical. This proves the
  non-destructive guarantee.
- A8. A wiki link resolves to the right note and opens on click.
- A9. The compile view joins scene bodies in binder order into one manuscript.
- A10. The studio rejects any path outside `Winter's Fire/`, and rejects a
  stale-mtime write.

### Gates

- The owner reviews the spec and the MVP feature list before the build closes.
  **Owner review.**
- The owner reviews the non-destructive write proof (A5 to A7) before the
  studio writes to the real vault. **Owner review.**
- The owner reviews the binder, corkboard, and editor experience before the
  studio is declared done. **Owner review.**

## Origin

The owner asked for a Scrivener-like web studio for his story material, scoped
to the Winter's Fire novel, reading and writing his Obsidian vault. The owner
confirmed: Mac only and local; complementary to Obsidian; Winter's Fire scope;
no AI coach. The build implements this spec at the owner's request, in order,
without stopping for questions.