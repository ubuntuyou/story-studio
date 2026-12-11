# Gate: Story Studio v0.1.0

The work is done when every box is checked. Test IDs refer to
`SPEC_story-studio.md`, Part 3. The owner is the named reviewer where the spec
marks owner review. The boxes checked below were verified by the agent on
2026-12-10; the owner-review boxes remain unchecked until the owner signs off.

## Acceptance tests

- [x] A1. `npm start` launches the studio on localhost with no console error in
      a current Chrome or Safari. *Verified via Playwright (Chromium),
      2026-12-10.*
- [x] A2. The binder lists all seven scenes in exact manifest order: Birth of a
      Flame, Imbolc, Portent, The Hunt, Into the Storm, Confrontation,
      Tír na nÓg. *Verified in the browser, 2026-12-10.*
- [x] A3. The corkboard shows one card per scene. Birth of a Flame shows its
      synopsis. A scene with no synopsis shows a prose excerpt. *Verified in
      the browser, 2026-12-10.*
- [x] A4. Opening a scene loads the prose with manuscript typography and a
      correct live word count. *Verified in the browser, 2026-12-10
      (Birth of a Flame: 2,382 words; live counter).*
- [ ] A5. Saving an edited body writes to the vault file. Reopening shows the
      saved text. Untouched regions stay byte-identical. **Owner review.**
- [ ] A6. Saving a synopsis or status change alters only that frontmatter line.
      All other bytes are preserved. **Owner review.**
- [ ] A7. A no-op save leaves the file byte-identical. This proves the
      non-destructive guarantee. **Owner review.**
- [x] A8. A wiki link resolves and opens the right note on click. *Verified in
      the browser, 2026-12-10 (Áine Ó Faoláin → Lonán Ó Faoláin).*
- [x] A9. The compile view joins scene bodies in binder order into one
      manuscript. *Verified in the browser, 2026-12-10.*
- [x] A10. The studio rejects any path outside `Winter's Fire/` (400) and a
      stale-mtime write (409). *Verified via test/api.test.js and the browser
      flow (stale-mtime: notice + Reload button), 2026-12-10.*

## Spec gates

- [x] The owner reviews the spec and the MVP feature list before the build
      closed. **Owner review.** *Approved 2026-12-10 (owner, recorded in
      HANDOFF.md).*
- [ ] The owner reviews the non-destructive write proof (A5 to A7) before
      writing to the real vault. **Owner review.**
- [ ] The owner reviews the binder, corkboard, and editor experience before the
      studio is declared done. **Owner review.**

## Intended behavior, build phases

### Phase 1: Scaffold and doc kit

- [x] The server starts on localhost and serves the shell with no error.
- [x] The required docs exist: README, CLAUDE, ARCHITECTURE, CHANGELOG,
      HANDOFF, DISCOVERY.

### Phase 2: Vault module

- [x] A surgical save changes only the target region of a note.
- [x] Writes are atomic via temp file and rename.
- [x] The link resolver maps a wiki name to the right note path.
- [x] Compile joins scene bodies in binder order.
- [x] Unit tests pass against a fixture copy of Winter's Fire. *18/18.*

### Phase 3: Project model

- [x] Binder order matches `longform.scenes` in the manifest.
- [x] The scene list carries title, synopsis, status, word count, and excerpt.

### Phase 4: UI shell

- [x] The binder renders every scene, the plot note, and the characters.
- [x] The corkboard renders one card per scene with synopsis or excerpt.

### Phase 5: Editor

- [x] Opening a scene loads its prose and word count.
- [x] Saving writes the body and the synopsis or status without damage.
- [x] A stale-mtime write is rejected.

### Phase 6: Links and compile

- [x] Wiki links resolve and open the target note.
- [x] The compile view shows the manuscript in binder order.

### Phase 7: Verify

- [ ] An end-to-end run against the real vault passes A1 to A10.
      **Phase 7 checkboxes stay open: the owner decides when the studio is
      allowed to write to the real vault. Do not check these without owner
      sign-off.**
- [ ] A no-op save on a real note is byte-identical.

## Close

- [x] The full acceptance test suite passes under the agent's own hands —
      except A5, A6, A7, which wait for owner review.
- [ ] Every box is checked except the boxes that wait for owner review.
      (A5, A6, A7; spec gates on write proof and UX; Phase 7.)
