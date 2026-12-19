# TICKET: Open, close, and create writing projects

Status: built + QA'd 2026-12-14 — owner signed off 2026-12-15 (`GATE_projects.md` all boxes checked).
Companion gate: `GATE_projects.md` (to be written after approval).

Scope: server (`server/projects.js` + signature change from `vaultPath` to an
absolute project directory across `project.js` / `snapshots.js` / `vault.js` /
`index.js`; client `web/api.js` + picker view in `web/app.js` /
`web/index.html` / `web/style.css`). No new dependency. Open/close/create only —
delete is out of scope (per owner, 2026-12-14).

## Context

Story Studio is hardwired to one project: `PROJECT_REL = "Winter's Fire"`
(`server/vault.js:11`) inside the single configured vault (`VAULT` env var,
default `~/Obsidian/My Vault`). The writer wants to open existing projects,
close the current one back to a picker, and create new projects anywhere on
disk — still one project open at a time, server stateless about which is
open.

## Problem

One hardcoded project means no way to switch between novels/books, no way to
start a new one from the studio, and no honest "nothing open" state.

## Expected behavior

- **Current project** — a single folder on disk (anywhere) holding a
  manifest (a root `*.md` whose frontmatter has a `longform:` block),
  `Plot/`, `Characters/`, and the scene folder from the manifest. The folder
  name is not the title; the display title comes from the manifest's
  `longform.title`, else the folder basename.
- **Open** — an existing folder is accepted if it contains exactly one root
  `*.md` with a parseable `longform:` block. Zero matches → refuse ("not a
  project"); more than one → refuse naming the files. No scan of subfolders.
- **Create** — new folder scaffold: manifest (`<Title> Manuscript.md`, empty
  `scenes: []`, `title: <Title>`, `sceneFolder: Beats`), `Plot/<Title>.md`,
  `Characters/`, `Beats/`. Exclusive create (`wx`); never overwrites. Title
  required, 1–80 chars, no `/\:*?"<>|` or control chars, no trailing dot
  (same `sanitizeTitle` contract as the existing item creation). Location
  is any absolute directory on disk — user-chosen via the folder navigator;
  default = the configured vault root.
- **Close** — drops the current project; the UI goes back to the picker
  screen. Server never holds a current-project pointer: every API call
  carries the project path, so closing is entirely client-side.
- **Picker** — full-screen view replacing all project views when no project
  is open: recent projects (client-side localStorage list), Open (folder
  navigator), Create (title + folder navigator for the location). Hash
  routing is suspended on the picker. Closed UI shows no binder/corkboard/
  panel/editor.
- **Editor guard** — an unsaved editor confirms before close/switch/create
  (same dirty-guard contract as the existing in-app leaves, `confirmDiscardIfDirty`).
- **Manifest naming** — the studio stops assuming the manifest file name.
  Any root `*.md` with a `longform:` block is the manifest; the file name is
  preserved as-is on every byte-surgical write (no renames).
- **Read/write contract** — every existing read/write route operates on the
  project passed per-request (see Server). No new write paths beyond
  create-project scaffolding; all existing write paths (note, manifest
  edits, snapshots) keep their exact mtime/preflight contracts unchanged.

## Server design (chosen)

Per-request project path carried in the `X-Project-Path` request header.
The server stays stateless; the frontend is the only place the current
project lives (memory + localStorage). The header is validated per request:
existing directory, exactly one root `*.md` with a `longform:` block → the
resolved absolute path is used everywhere else in the call. Not a project →
400 with an honest reason.

- New `server/projects.js` (deep module): `resolveProject(path)` →
  `{ ok, dir?, error? }` (validate + realpath guard); `createProject({ title,
  location })` → scaffold with exclusive create, honest 409/400/500;
  `listManifests(dir)` → the single-manifest check.
- `vault.js` / `project.js` / `snapshots.js` drop the hardcoded
  `PROJECT_REL` and `MANIFEST_NAME`; function signatures take the absolute
  project directory. Callers pass the resolved path from the header instead
  of the old `VAULT` constant. `resolveSafePath` resolves against the given
  project dir (same escape guards).
- New routes: `GET /api/projects/open?path=<abs>` (validate + return title),
  `POST /api/projects` (create), `GET /api/projects/browse?path=<abs>`
  (immediate directory children, alphabetical, plus `..`; no files, no
  depth-walking, never leaves the chosen tree without the user picking it).
  No close route — closing is client-side.
- Default create location = configured vault root, exposed via
  `GET /api/config` `{ defaultLocation }` so the UI never hardcodes a path.

## Frontend design (chosen)

- `web/api.js`: every existing call gains the project path (from app state);
  new `openProject(path)` / `createProject(title, location)` /
  `getConfig()` / `browseDir(path)`.
- `web/app.js`: `state.projectPath` + `state.projectTitle`; boot tries the
  localStorage-saved project → `openProject` → on success boot the app, on
  failure show the picker; current-project menu in the topbar (Switch /
  Create new / Close); picker view (full-screen, same chrome family as
  corkboard/compile) with recent list + folder navigator for Open (pick an
  existing project folder) + inline Create form (title + folder navigator
  for the location); no dirty guard is needed on picker entry from boot
  (nothing open), required for user-initiated close/switch.
- `web/index.html`: new picker view section; topbar gets a project-switch
  control (title + dropdown). Existing corkboard/compile/note/editor views
  unchanged in structure.
- Hash routing and `beforeunload` guard suspended while on the picker.

## Out of scope (explicit)

- Delete project (owner: out for this ticket).
- Multi-project simultaneous open.
- No OS file-dialog sandboxing — the navigator is in-app and only shows
  immediate child directories of the chosen path.
- Any cross-vault project tracking, or a server-side project registry.

## Open questions

- Manifest naming convention (`Manuscript.md` suffix): none required —
  "any root `*.md` with a `longform:` block" is the only rule. Confirmed OK?
- Display title from the manifest's `longform.title` when present, else the
  folder basename — OK?
