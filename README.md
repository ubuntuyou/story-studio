# Story Studio

Story Studio is a desktop writing app for long fiction. It works on a folder of
plain Markdown files, such as an Obsidian vault. It keeps no database: every
scene, character, and note stays a normal `.md` file that you own.

![Corkboard view](docs/evidence/readme-corkboard-light.png)

## Download

Get the latest build from the
[Releases page](https://github.com/ubuntuyou/story-studio/releases).

- **macOS (Apple silicon):** unzip `Story-Studio-<version>-mac-arm64.zip` and move
  `Story Studio.app` to `/Applications`. The app is not signed, so macOS blocks
  the first launch. Open **System Settings > Privacy & Security** and choose
  **Open Anyway**.
- **Windows:** run `Story-Studio-Setup-<version>.exe`. The installer is not signed.
  If SmartScreen warns you, choose **More info**, then **Run anyway**.
- **Linux (x86-64):** install `Story-Studio-<version>-amd64.deb`, or run
  `Story-Studio-<version>-amd64.AppImage`.

The app runs a small server on `127.0.0.1:4600`. It makes no network calls.

## Features

- **Projects:** open any folder that holds a project manifest, reopen a recent
  project, or create a new project with a preset word target (novel, short story, or series).
- **Binder:** scenes in manuscript order, the plot note, and character notes.
  Add and remove items in place.
- **Corkboard:** one card per scene with synopsis, status, and word count. Drag
  cards to reorder scenes.
- **Editor:** one scene at a time on a centered writing column. The title,
  status menu, autocorrect toggle, and Save button stay visible while you scroll. A
  save changes only the scene text, synopsis, and status. It never rewrites
  other frontmatter, and it refuses to overwrite a newer file.
- **Metrics panel:** live word counts, goals, snapshots, and the synopsis of the
  open scene. You edit the synopsis here.
- **Right-click menu:** cut, copy, and paste; toggle bold, italic, underline,
  and strikethrough; add or remove a dictionary entry.
- **Dictionary autocorrect:** a per-project list of names and spellings that the
  editor, synopsis, and note fields correct as you type or paste. You can import names from your character notes.
- **Snapshots:** save a copy of the whole manuscript, compare two snapshots
  side by side, and restore one.
- **Progress:** a word target, a daily goal, and a growth chart built from your
  snapshots.
- **Character continuity:** which scenes each character appears in.
- **Timeline:** scenes and notes on a timeline with draggable act markers.
- **Reading view and export:** read the whole manuscript as one page, print it
  to PDF, or download it as one Markdown file.
- **Prose report:** local statistics per scene and for the book: most-used
  words, mean sentence length, and passive-voice counts.
- **Tags:** `#tag` text shows as a tag chip in the note and reading views.
- **Themes:** Classic, Editorial, Ink & Ember, Corkboard, and Field Journal, each in light and
  dark mode.

![Editor, dark mode](docs/evidence/readme-editor-dark.png)

## Project format

A project is a folder with one manifest file at its root. The manifest uses the
`longform:` frontmatter block from the Obsidian Longform plugin. The plugin
itself is not required.

```text
My Novel/
  My Novel Manuscript.md   # manifest: title, scene order, word target
  Beats/                   # one note per scene
  Characters/              # one note per character
  Plot/My Novel.md         # plot note
  Studio/                  # app data: dictionary, snapshots, timeline
```

`longform.scenes` in the manifest sets the scene order. Scene notes can carry
`synopsis:`, `status:`, and `characters:` in their frontmatter.

## Build from source

You need Node.js 20 or later and the Rust toolchain (Cargo) for the
Tauri desktop shell. The build scripts fetch a pinned Node binary for
the sidecar automatically.

```sh
npm install
npm run app               # build the editor bundle and run the app (tauri dev)
npm run app:build         # macOS: src-tauri/target/release/bundle/macos/Story Studio.app
npm run app:build:win     # Windows installer (build on Windows)
npm run app:build:linux   # Linux AppImage and deb (build on Linux)
```

To use the app in a browser instead, run `npm run build`, then `npm start`, and
open `http://127.0.0.1:4599/`. Set `VAULT` to change the folder where the
project picker starts (default: your home directory). Set `PORT` to change the
port.

## Tests

```sh
npm run check   # unit and API tests, plus a syntax check
```

The tests use temporary folders only. They never read or write a real project.

## Documentation

- `ARCHITECTURE.md`: module seams, data flow, and design decisions.
- `CHANGELOG.md`: changes per release.
- `docs/discovery/`: gotchas found per module.
- `GATE_*.md`, `TICKET-*.md`, `SPEC_*.md` in the root: specs and acceptance
  checklists for active work.
- `archive/`: the same files for finished work.

## License

MIT. See `LICENSE`.
