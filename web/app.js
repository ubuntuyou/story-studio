/**
 * app.js — UI state and rendering for the Story Studio.
 *
 * Views: corkboard (default), editor (kind-aware per section), compile, note
 * (read-only, opened from wikilinks). The binder sidebar is always visible:
 * per-section add affordances, right-click remove menu, empty states.
 * Nothing here talks to the filesystem; everything goes through api.js.
 */
import { getProject, getNote, saveNote, getManuscript, createItem, deleteItem, setSceneCharacters, reorderScenes, setWordTarget } from './api.js';
import { normalizeEntry, seedEntries, fold } from './dictionary.js';
import { renderMarkdown } from './markdown.js';
import { isWrapped } from './format.js';

const state = {
  project: null,
  view: 'corkboard',
  scenePath: null,   // path of the section open in the editor (any kind)
  notePath: null,
  editor: null,
  dirty: false,
  addPrompt: null,   // 'scene' | 'character' — the section with the inline prompt open
  addError: null,    // { section, message }
  removing: null,    // path of the item whose remove is in flight
  reordering: false,  // true while a scene-order commit is in flight
  reorderNotice: null, // { text } — the stale-mtime notice shown above the corkboard
  autocorrectEnabled: true,  // session-scoped toolbar toggle (D10) — not persisted
  dictionary: [],    // entries [{ typed, spelling }] — persisted to localStorage (T3)
  dictAddOpen: false,        // is the + Add prompt open?
  dictError: null,           // inline error message in the dictionary section
  panelPickerOpen: false,    // is the panel's inline picker open?
  panelBusy: false,          // true while an add/remove write is in flight
  panelStatus: null,         // { kind: 'info' | 'error', text, reload? }
  targetEditing: false,      // is the word-target inline input open?
  targetDraft: null,         // draft value of the word-target input
  targetBusy: false,         // true while a word-target write is in flight
  targetNotice: null,        // { text } — stale-mtime notice under the pill
  targetError: null,         // inline error message under the pill input
};

const DICT_STORAGE_KEY = 'story-studio.dictionary';

const SECTION_LABEL = { scene: 'Scene', plot: 'Plot', character: 'Character' };
const ADD_STATIC_LABEL = { scene: '+ Add scene', plot: '+ Add plot note', character: '+ Add character' };

const $ = (sel) => document.querySelector(sel);

function setStatus(text) { $('#status-bar').textContent = text; }

function fmtWords(n) {
  if (!n) return '0 words';
  return `${n.toLocaleString('en-US')} words`;
}

async function refreshProject() {
  state.project = await getProject();
  renderBinder();
  renderCorkboard();
  renderPanel();
  renderWordTarget();
}

function kindFromPath(path) {
  if (!state.project || !path) return null;
  if (state.project.plot && state.project.plot.path === path) return 'plot';
  if (state.project && state.project.scenes.some((s) => s.path === path)) return 'scene';
  if (state.project && state.project.characters.some((c) => c.path === path)) return 'character';
  const first = path.split('/')[0];
  if (first === 'Plot') return 'plot';
  if (first === 'Characters') return 'character';
  return 'scene';
}


// ---------- Right panel rendering ----------

/** The scene whose characters show in the panel: the editor's scene path,
 *  else the note view's scene path (corkboard tracks the binder's active
 *  path). Compile view never shows a scene. */
function activeScene() {
  if (state.view === 'compile') return null;
  const path = state.view === 'note' ? state.notePath : state.scenePath;
  if (!path || !state.project) return null;
  return state.project.scenes.find((sc) => sc.path === path) ?? null;
}

function renderPanel() {
  const root = document.getElementById('panel-sections');
  if (!root) return;
  root.innerHTML = '';

  const section = document.createElement('section');
  section.className = 'panel-section';
  const heading = document.createElement('h2');
  heading.className = 'panel-heading';
  heading.textContent = 'Characters in scene';
  section.append(heading);

  const scene = activeScene();
  if (!scene) {
    const empty = document.createElement('p');
    empty.className = 'panel-empty';
    empty.textContent = 'Open a scene to see who is in it.';
    section.append(empty);
    root.append(section);
    return;
  }

  const title = document.createElement('h3');
  title.className = 'panel-scene-title';
  title.textContent = scene.title;
  section.append(title);

  // Missing scene: the file is gone — both add and remove are unavailable.
  if (scene.missing) {
    const missing = document.createElement('p');
    missing.className = 'panel-empty';
    missing.textContent = 'This scene is missing on disk. Its characters are not reachable.';
    section.append(missing);
    root.append(section);
    return;
  }

  const garbled = scene.charactersBlock === 'garbled';

  // Garbled block: rows still render (read-only) but no affordance exists.
  const entries = garbled ? [] : (scene.characters ?? []);
  const list = document.createElement('div');
  list.className = 'panel-list';
  if (garbled) {
    const note = document.createElement('p');
    note.className = 'panel-empty';
    note.textContent = 'The characters: block in this scene cannot be edited as-is. Fix it in Obsidian to add or remove characters.';
    section.append(note);
  } else if (entries.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'panel-empty';
    empty.textContent = 'No characters recorded for this scene yet.';
    section.append(empty);
  } else {
    for (const ch of entries) {
      const row = document.createElement('div');
      row.className = 'panel-row';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'panel-row-title';
      if (ch.missing) {
        btn.disabled = true;
        btn.append(document.createTextNode(ch.title));
        const tag = document.createElement('span');
        tag.className = 'panel-missing-tag';
        tag.textContent = 'missing';
        btn.append(tag);
      } else {
        btn.textContent = ch.title;
        btn.addEventListener('click', () => openNote(ch.path));
      }

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'panel-remove';
      remove.textContent = '×';
      remove.title = `Remove ${ch.title} from this scene`;
      remove.setAttribute('aria-label', remove.title);
      remove.disabled = state.panelBusy;
      remove.addEventListener('click', (e) => {
        e.stopPropagation();
        removeCharacterFromScene(scene, ch);
      });

      row.append(btn, remove);
      list.append(row);
    }
  }
  if (entries.length > 0) section.append(list);

  // Footer: add affordance / inline picker, then the status notice.
  if (!garbled) {
    const footer = document.createElement('div');
    footer.className = 'panel-footer';

    if (state.panelPickerOpen && !state.panelBusy) {
      footer.append(buildPanelPicker(scene, entries));
    } else {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'add-btn';
      add.textContent = '+ Add character';
      add.disabled = state.panelBusy;
      add.addEventListener('click', () => {
        state.panelPickerOpen = true;
        state.panelStatus = null;
        renderPanel();
        requestAnimationFrame(() => {
          document.querySelector('.panel-picker-item')?.focus();
        });
      });
      footer.append(add);
    }

    if (state.panelStatus) {
      const notice = document.createElement('div');
      notice.className = `panel-notice ${state.panelStatus.kind}`;
      notice.setAttribute('role', 'status');
      notice.append(document.createTextNode(state.panelStatus.text));
      if (state.panelStatus.reload) {
        const reload = document.createElement('button');
        reload.type = 'button';
        reload.className = 'btn small';
        reload.textContent = 'Reload from disk';
        reload.addEventListener('click', async () => {
          state.panelStatus = null;
          await refreshProject();
        });
        notice.append(reload);
      }
      footer.append(notice);
    }

    section.append(footer);
  }

  root.append(section);
}

/** The inline picker: existing character notes not yet in the scene, wired
 *  to an add write. Never creates a note. */
function buildPanelPicker(scene, entries) {
  const picker = document.createElement('div');
  picker.className = 'panel-picker';

  const inScene = new Set((entries ?? []).map((e) => e.title.trim().toLowerCase().replace(/\.md$/i, '')));
  const candidates = (state.project?.characters ?? []).filter(
    (c) => !inScene.has(c.title.trim().toLowerCase()),
  );

  const hint = document.createElement('p');
  hint.className = 'panel-picker-hint';
  hint.textContent = 'Add a character to this scene:';
  picker.append(hint);

  if (candidates.length === 0) {
    const nothing = document.createElement('p');
    nothing.className = 'panel-empty';
    nothing.textContent = (entries ?? []).length > 0
      ? 'Every character in the vault is already in this scene.'
      : 'No character notes exist yet — create them on the Characters rail first.';
    picker.append(nothing);
  } else {
    for (const c of candidates) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'panel-picker-item';
      item.textContent = c.title;
      item.addEventListener('click', () => addCharacterToScene(scene, c.title));
      picker.append(item);
    }
  }

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'panel-picker-cancel';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', () => {
    state.panelPickerOpen = false;
    renderPanel();
  });
  picker.append(cancel);

  return picker;
}

async function addCharacterToScene(scene, name) {
  if (state.panelBusy) return;
  state.panelBusy = true;
  state.panelStatus = null;
  renderPanel();
  const result = await setSceneCharacters(scene.path, { add: name }, scene.mtimeMs);
  state.panelBusy = false;
  state.panelPickerOpen = false;
  if (!result.ok) {
    state.panelStatus = result.reason === 'stale-mtime'
      ? { kind: 'error', text: 'This scene changed on disk since it was read.', reload: true }
      : { kind: 'error', text: result.message || 'Could not add the character.' };
    renderPanel();
    return;
  }
  state.panelStatus = { kind: 'info', text: `Added ${name} to ${scene.title}.` };
  await refreshProject();
}

async function removeCharacterFromScene(scene, entry) {
  if (state.panelBusy) return;
  const name = entry.title;
  state.panelBusy = true;
  state.panelStatus = null;
  renderPanel();
  const result = await setSceneCharacters(scene.path, { remove: name }, scene.mtimeMs);
  state.panelBusy = false;
  if (!result.ok) {
    state.panelStatus = result.reason === 'stale-mtime'
      ? { kind: 'error', text: 'This scene changed on disk since it was read.', reload: true }
      : { kind: 'error', text: result.message || 'Could not remove the character.' };
    renderPanel();
    return;
  }
  state.panelStatus = { kind: 'info', text: `Removed ${name} from ${scene.title}.` };
  await refreshProject();
}

// ---------- Word target pill (topbar) ----------

function fmtTargetPill(total, target) {
  if (target === null || target === undefined) return fmtWords(total);
  return `${total.toLocaleString('en-US')} / ${target.toLocaleString('en-US')} words`;
}

function renderWordTarget() {
  const zone = document.getElementById('word-target');
  if (!zone) return;
  zone.innerHTML = '';

  if (state.targetNotice) {
    const notice = document.createElement('div');
    notice.className = 'pill-notice';
    notice.setAttribute('role', 'status');
    notice.append(document.createTextNode(state.targetNotice.text));
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'btn small';
    reload.textContent = 'Reload from disk';
    reload.addEventListener('click', async () => {
      state.targetNotice = null;
      await refreshProject();
    });
    notice.append(reload);
    zone.append(notice);
  }

  const proj = state.project;
  if (!proj) {
    const loading = document.createElement('span');
    loading.className = 'word-pill is-loading';
    loading.textContent = '…';
    zone.append(loading);
    return;
  }

  const total = proj.totalWords ?? 0;
  const target = proj.wordTarget ?? null;
  const hasTarget = target !== null && target !== undefined && target > 0;

  // One column: the pill (or its input) on top, the progress bar under it.
  const col = document.createElement('div');
  col.className = 'pill-col';

  if (state.targetEditing) {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.max = '1000000';
    input.step = '1';
    input.className = 'word-pill-input';
    input.setAttribute('aria-label', 'Book word target');
    input.placeholder = 'Target';
    input.value = state.targetDraft ?? '';
    input.disabled = state.targetBusy;
    input.addEventListener('input', () => { state.targetDraft = input.value; });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); commitWordTarget(input.value); }
      else if (e.key === 'Escape') { e.stopPropagation(); cancelWordTarget(); }
    });
    col.append(input);
    requestAnimationFrame(() => { input.focus(); input.select(); });
  } else {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'word-pill' + (hasTarget ? '' : ' is-unset');
    pill.textContent = fmtTargetPill(total, target);
    pill.title = hasTarget ? 'Edit the book word target' : 'Set the book word target';
    pill.setAttribute('aria-label', pill.title);
    pill.disabled = state.targetBusy;
    pill.addEventListener('click', openWordTargetEditor);
    col.append(pill);
  }

  if (hasTarget) {
    const pct = Math.min(100, Math.round((total / target) * 100));
    const bar = document.createElement('div');
    bar.className = 'progress';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Book word target progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(target));
    bar.setAttribute('aria-valuenow', String(Math.min(total, target)));
    bar.setAttribute('aria-valuetext', `${pct}% — ${total.toLocaleString('en-US')} of ${target.toLocaleString('en-US')} words`);
    bar.title = `${pct}% of the ${target.toLocaleString('en-US')}-word target`;
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${pct}%`;
    bar.append(fill);
    col.append(bar);
  }

  zone.append(col);

  if (state.targetError) {
    const err = document.createElement('div');
    err.className = 'pill-error';
    err.setAttribute('role', 'alert');
    err.textContent = state.targetError;
    zone.append(err);
  }
}

function openWordTargetEditor() {
  if (state.targetBusy) return;
  state.targetEditing = true;
  state.targetDraft = state.project?.wordTarget != null ? String(state.project.wordTarget) : '';
  state.targetError = null;
  state.targetNotice = null;
  renderWordTarget();
}

function cancelWordTarget() {
  state.targetEditing = false;
  state.targetDraft = null;
  state.targetError = null;
  renderWordTarget();
}

async function commitWordTarget(rawValue) {
  if (state.targetBusy) return;
  const trimmed = String(rawValue ?? '').trim();
  let target;
  if (trimmed === '' || trimmed === '0') {
    target = null;
  } else if (!/^\d+$/.test(trimmed)) {
    state.targetError = 'Enter a whole number of words.';
    renderWordTarget();
    return;
  } else {
    const n = Number(trimmed);
    if (n < 1 || n > 1_000_000) {
      state.targetError = 'Enter a whole number between 1 and 1,000,000.';
      renderWordTarget();
      return;
    }
    target = n;
  }

  state.targetBusy = true;
  state.targetNotice = null;
  state.targetError = null;
  renderWordTarget();
  try {
    const result = await setWordTarget(target, state.project?.manifestMtimeMs);
    if (!result.ok) {
      if (result.reason === 'stale-mtime') {
        // Pre-write pill content is kept; the notice offers a reload.
        state.targetEditing = false;
        state.targetDraft = null;
        state.targetNotice = { text: result.message || 'The manifest changed on disk since it was read.' };
        setStatus(state.targetNotice.text);
      } else {
        state.targetError = result.message || 'Could not update the word target.';
      }
      return;
    }
    state.targetEditing = false;
    state.targetDraft = null;
    await refreshProject();
    if (result.changed === false) setStatus('Word target unchanged.');
    else setStatus(target === null ? 'Word target cleared.' : `Word target set — ${fmtWords(target)}.`);
  } catch (err) {
    state.targetError = err.message || 'Could not update the word target.';
  } finally {
    state.targetBusy = false;
    renderWordTarget();
  }
}

// ---------- Binder rendering ----------

function emptyLi(text) {
  const li = document.createElement('li');
  li.className = 'binder-empty';
  li.textContent = text;
  return li;
}

function railRow({ path, title, kind, missing, active }) {
  const li = document.createElement('li');
  li.className = 'binder-item';

  const btn = document.createElement('button');
  btn.type = 'button';
  const cls = kind === 'scene' ? 'binder-scene' : kind === 'character' ? 'binder-character' : 'binder-plot-item';
  btn.className = cls + (active ? ' is-active' : '') + (missing ? ' is-missing' : '');
  btn.title = missing ? `${title} (missing file)` : title;
  btn.textContent = title;
  if (missing) btn.style.opacity = '0.55';
  btn.addEventListener('click', () => openItem(path));

  // Delete is a right-click action on the row (no × in the rail) — the menu
  // opens the same confirmRemove flow the × did, byte-for-byte.
  li.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openItemMenu(e, {
      label: `Remove ${SECTION_LABEL[kind]} — ${title}`,
      disabled: state.removing === path,
      onRemove: () => confirmRemove(kind, path, title),
    });
  });

  li.append(btn);
  return li;
}

function renderAddSlot(section) {
  const slot = document.getElementById(`add-${section}`);
  if (!slot) return;
  slot.innerHTML = '';
  if (section === 'plot' && state.project.plot) return; // + Add only in the empty state

  if (section === 'scene' || section === 'character') {
    if (state.addPrompt === section) {
      slot.append(buildAddPrompt(section));
    } else {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'add-btn';
      btn.textContent = ADD_STATIC_LABEL[section];
      btn.addEventListener('click', () => {
        state.addPrompt = section;
        state.addError = null;
        renderAddSlot(section);
      });
      slot.append(btn);
    }
  } else { // plot — no prompt, the button applies immediately
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'add-btn';
    btn.textContent = ADD_STATIC_LABEL.plot;
    btn.addEventListener('click', () => submitPlotAdd());
    slot.append(btn);
  }

  const error = state.addError && state.addError.section === section ? state.addError.message : null;
  if (error) {
    const notice = document.createElement('div');
    notice.className = 'binder-error';
    notice.textContent = error;
    slot.append(notice);
  }
}

function renderBinder() {
  const scenes = $('#binder-scenes');
  scenes.innerHTML = '';
  if (state.project.scenes.length === 0) {
    scenes.append(emptyLi('No scenes yet.'));
  } else {
    for (const scene of state.project.scenes) {
      scenes.append(railRow({ path: scene.path, title: scene.title, kind: 'scene', missing: scene.missing, active: scene.path === state.scenePath }));
    }
  }

  const plot = $('#binder-plot');
  plot.innerHTML = '';
  if (state.project.plot) {
    plot.append(railRow({ path: state.project.plot.path, title: state.project.plot.title, kind: 'plot', active: state.project.plot.path === state.scenePath }));
  } else {
    plot.append(emptyLi('No plot note.'));
  }

  const chars = $('#binder-characters');
  chars.innerHTML = '';
  if (state.project.characters.length === 0) {
    chars.append(emptyLi('No characters yet.'));
  } else {
    for (const ch of state.project.characters) {
      chars.append(railRow({ path: ch.path, title: ch.title, kind: 'character', active: ch.path === state.scenePath }));
    }
  }

  renderAddSlot('scene');
  renderAddSlot('plot');
  renderAddSlot('character')
  renderDictionary()
}

// ---------- Corkboard ----------


// One dragged card at a time; the title is the identity (the manifest list
// is titles, and the order list the server validates is titles).
let dragTitle = null;

function clearDragState() {
  dragTitle = null;
  for (const c of document.querySelectorAll('.card.is-dragging, .card.drop-before, .card.drop-after')) {
    c.classList.remove('is-dragging', 'drop-before', 'drop-after');
  }
}

function setDropIndicator(card, half) {
  for (const c of document.querySelectorAll('.card.drop-before, .card.drop-after')) {
    c.classList.remove('drop-before', 'drop-after');
  }
  card.classList.add(half === 'before' ? 'drop-before' : 'drop-after');
}

function halfOf(e, card) {
  const rect = card.getBoundingClientRect();
  return (e.clientY - rect.top) < rect.height / 2 ? 'before' : 'after';
}

function setGripsDisabled(disabled) {
  for (const g of document.querySelectorAll('.card-grip')) {
    g.draggable = !disabled;
    g.classList.toggle('is-disabled', disabled);
  }
}

function renderCorkboard() {
  const el = $('#view-corkboard');
  el.innerHTML = '';

  if (state.reorderNotice) {
    const notice = document.createElement('div');
    notice.className = 'notice error corkboard-notice';
    notice.setAttribute('role', 'status');
    notice.append(document.createTextNode(state.reorderNotice.text));
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'btn small';
    reload.textContent = 'Reload from disk';
    reload.addEventListener('click', async () => {
      state.reorderNotice = null;
      await refreshProject();
    });
    notice.append(reload);
    el.append(notice);
  }

  if (!state.project || state.project.scenes.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No scenes found in the manifest.';
    el.append(empty);
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'corkboard-grid';

  for (const scene of state.project.scenes) {
    const card = document.createElement('article');
    card.className = 'card';

    const grip = document.createElement('button');
    grip.type = 'button';
    grip.className = 'card-grip';
    grip.textContent = '\u283F';
    grip.draggable = !state.reordering;
    grip.setAttribute('aria-label', `Drag to reorder ${scene.title}`);
    grip.title = `Drag to reorder "${scene.title}"`;
    grip.addEventListener('dragstart', (e) => {
      if (state.reordering) { e.preventDefault(); return; }
      dragTitle = scene.title;
      e.dataTransfer.setData('text/plain', scene.title);
      e.dataTransfer.effectAllowed = 'move';
      card.classList.add('is-dragging');
    });
    grip.addEventListener('dragend', clearDragState);
    card.addEventListener('dragover', (e) => {
      if (!dragTitle) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDropIndicator(card, halfOf(e, card));
    });
    card.addEventListener('dragleave', (e) => {
      if (!card.contains(e.relatedTarget)) {
        card.classList.remove('drop-before', 'drop-after');
      }
    });
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      if (!dragTitle || dragTitle === scene.title) { clearDragState(); return; }
      const draggedTitle = dragTitle;
      const half = halfOf(e, card);
      clearDragState();
      commitReorder(draggedTitle, scene.title, half);
    });

    const title = document.createElement('h2');
    title.textContent = scene.title;

    const status = document.createElement('span');
    status.className = 'card-status';
    const statusRaw = scene.status || 'unmarked';
    status.textContent = statusRaw;
    const low = String(statusRaw).toLowerCase();
    if (low === 'done' || low === 'complete' || low === 'final') status.classList.add('is-done');
    else if (low === 'wip') status.classList.add('in-progress');

    const body = document.createElement('p');
    body.className = 'card-body';
    body.textContent = scene.synopsis || scene.excerpt || 'No synopsis or excerpt yet.';

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    const words = document.createElement('span');
    words.textContent = fmtWords(scene.wordCount);
    const mtime = document.createElement('span');
    mtime.textContent = scene.missing ? 'missing' : '';
    if (scene.missing) mtime.style.color = 'var(--danger)';
    meta.append(words);
    meta.append(mtime);

    const open = document.createElement('button');
    open.className = 'card-open';
    open.type = 'button';
    open.textContent = 'Open in editor';
    open.addEventListener('click', () => openItem(scene.path));

    card.append(grip, title, status, body, meta, open);

    grid.append(card);
  }

  el.append(grid);
}

async function commitReorder(draggedTitle, targetTitle, half) {
  if (state.reordering) return;
  const current = (state.project?.scenes ?? []).map((s) => s.title);
  const from = current.indexOf(draggedTitle);
  if (from === -1) return;
  const rest = current.filter((_, i) => i !== from);
  const to = rest.indexOf(targetTitle);
  if (to === -1) return;
  // before = lands before the target; after = lands after it.
  const insertAt = half === 'before' ? to : to + 1;
  const newOrder = [...rest.slice(0, insertAt), draggedTitle, ...rest.slice(insertAt)];
  if (newOrder.length === current.length && newOrder.every((t, i) => t === current[i])) return;

  state.reordering = true;
  setGripsDisabled(true);
  setStatus('Updating scene order…');
  try {
    const result = await reorderScenes(newOrder, state.project.manifestMtimeMs);
    if (!result.ok) {
      if (result.reason === 'stale-mtime') {
        state.reorderNotice = { text: result.message || 'The manifest changed on disk since it was read.' };
        setStatus(state.reorderNotice.text);
        renderCorkboard(); // keep the pre-write order on screen; show the notice
      } else {
        setStatus(result.message || 'Could not update the scene order.');
      }
      return;
    }
    state.reorderNotice = null;
    await refreshProject();
    setStatus('Scene order updated.');
  } catch (err) {
    setStatus(`Could not update the scene order: ${err.message}`);
  } finally {
    state.reordering = false;
    setGripsDisabled(false);
  }
}

// ---------- Views ----------

function showView(view) {
  // Prompt and error state don't survive a view switch; the active rail
  // highlight must sync with the path now open.
  state.addPrompt = null;
  state.addError = null;
  state.panelPickerOpen = false;
  state.panelStatus = null;
  closeMenu();
  state.view = view;
  for (const btn of document.querySelectorAll('[data-view]')) {
    btn.classList.toggle('is-active', btn.dataset.view === view);
  }
  $('#view-corkboard').hidden = view !== 'corkboard';
  $('#view-editor').hidden = view !== 'editor';
  $('#view-compile').hidden = view !== 'compile';
  document.getElementById('view-note').hidden = view !== 'note';
  if (view !== 'editor') destroyEditor();
  renderBinder(); // keep the rail highlight in sync (the editor is untouched)
  if (view === 'compile') renderCompile();
  renderPanel();
}

let editorRenderToken = 0;

function confirmDiscardIfDirty() {
  if (!state.dirty) return true;
  const ok = window.confirm('You have unsaved changes in the editor. Discard them and leave?');
  if (ok) {
    state.dirty = false;
    setStatus('Ready.');
  }
  return ok;
}

function openItem(path) {
  if (path === state.scenePath && state.view === 'editor' && state.editor) {
    state.editor.focus();
    return;
  }
  if (!confirmDiscardIfDirty()) return;
  state.scenePath = path;
  state.notePath = null;
  showView('editor');
  renderEditor(path);
}

function openNote(path) {
  if (!confirmDiscardIfDirty()) return;
  state.notePath = path;
  state.scenePath = null;
  showView('note');
  renderNote(path);
}

function destroyEditor() {
  if (state.editor) {
    try { state.editor.destroy(); } catch {}
    state.editor = null;
  }
}

async function renderEditor(path) {
  const token = ++editorRenderToken;
  destroyEditor();
  state.dirty = false;
  const el = $('#view-editor');
  el.innerHTML = '';

  let note;
  try {
    note = await getNote(path);
  } catch (err) {
    el.innerHTML = `<div class="empty-state">${escapeHtml(String(err))}</div>`;
    return;
  }
  if (token !== editorRenderToken) return; // superseded by a newer render

  const kind = kindFromPath(path) || 'scene';
  const label = SECTION_LABEL[kind] || 'Note';
  setStatus(`${label}: ${note.title} — ${fmtWords(note.wordCount)}`);

  const shell = document.createElement('div');
  shell.className = 'editor-shell';

  const title = document.createElement('h2');
  title.className = 'editor-title';
  title.textContent = note.title;
  shell.append(title);

  let syn = null;
  let statusInput = null;
  if (kind === 'scene') {
    const fieldRow = document.createElement('div');
    fieldRow.className = 'field-row';

    const labelSyn = document.createElement('label');
    labelSyn.className = 'field-label';
    labelSyn.textContent = 'Synopsis';
    syn = document.createElement('textarea');
    syn.className = 'field-textarea';
    syn.rows = 3;
    syn.value = note.frontmatter.synopsis ?? '';

    const labelStatus = document.createElement('label');
    labelStatus.className = 'field-label';
    labelStatus.textContent = 'Status';
    statusInput = document.createElement('input');
    statusInput.className = 'field-input';
    statusInput.type = 'text';
    statusInput.placeholder = 'draft';
    statusInput.value = note.frontmatter.status ?? '';

    fieldRow.append(labelSyn, syn, labelStatus, statusInput);
    shell.append(fieldRow);
  }

  const frame = document.createElement('div');
  frame.className = 'editor-frame';

  const toolbarEl = document.createElement('div');
  toolbarEl.className = 'toolbar';

  const saveBtn = document.createElement('button');
  saveBtn.className = 'btn primary';
  saveBtn.type = 'button';
  saveBtn.textContent = 'Save';

  const staleBtn = document.createElement('button');
  staleBtn.className = 'btn';
  staleBtn.type = 'button';
  staleBtn.textContent = 'Reload from disk';
  staleBtn.hidden = true;

  const toggleLabel = document.createElement('label');
  toggleLabel.className = 'autocorrect-toggle';
  const toggleInput = document.createElement('input');
  toggleInput.type = 'checkbox';
  toggleInput.checked = state.autocorrectEnabled;
  toggleInput.addEventListener('change', () => {
    state.autocorrectEnabled = toggleInput.checked;
    setStatus(`Autocorrect ${toggleInput.checked ? 'on' : 'off'}.`);
  });
  toggleLabel.append(toggleInput, document.createTextNode(' Autocorrect'));
  toggleLabel.title = 'Autocorrect typed names → proper spelling';

  const wc = document.createElement('span');
  wc.className = 'wordcount';

  toolbarEl.append(saveBtn, toggleLabel, staleBtn, wc);
  shell.append(frame, toolbarEl);
  el.append(shell);

  const wcEl = wc;
  function updateWordCount(text) { wcEl.textContent = fmtWords(countWords(text)); }

  let editorControls;
  try {
    const { initEditor } = await import('./bundle.js');
    editorControls = initEditor(frame, {
      initialBody: note.body,
      onChange: (text) => {
        state.dirty = true;
        updateWordCount(text);
        setStatus(`${label}: ${note.title} — ${fmtWords(countWords(text))} — unsaved changes`);
      },
      getDictionary: () => state.dictionary,
      isEnabled: () => state.autocorrectEnabled,
    });
    state.editor = editorControls; // after the editor is up
    // The right-click menu lives on the editor surface only (SPEC D1):
    // anywhere else keeps the browser menu.
    frame.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openMenu(e, editorControls);
    });
    updateWordCount(note.body);
  } catch (err) {
    frame.innerHTML = `<div class="empty-state">Editor failed to load: ${escapeHtml(String(err))}. Run <code>npm run build</code>.</div>`;
    return;
  }
  if (token !== editorRenderToken) { try { editorControls.destroy(); } catch {} return; }

  let saving = false;
  async function doSave() {
    if (saving) return;
    saving = true;
    saveBtn.disabled = true;
    const body = editorControls.getValue();
    const payload = { body, mtime: note.mtimeMs };
    if (kind === 'scene') {
      payload.synopsis = syn.value.trim() || null;
      payload.status = statusInput.value.trim() || null;
    }

    try {
      const result = await saveNote(path, payload);
      if (!result.ok && result.reason === 'stale-mtime') {
        showNotice('The file changed on disk since it was opened. Your edits are not saved.', 'error');
        setStatus('Save refused — the file changed on disk.');
        staleBtn.hidden = false;
        saving = false;
        return;
      }
      if (result.changed === false) {
        setStatus('No changes to save.');
      } else {
        setStatus(`Saved — ${fmtWords(result.wordCount)}`);
        if (result.mtimeMs !== undefined) note.mtimeMs = result.mtimeMs;
      }
      state.dirty = false;
      staleBtn.hidden = true;
      // Refresh the project model so the corkboard stays in sync.
      const fresh = await getProject().catch(() => null);
      if (fresh) state.project = fresh;
      renderBinder();
      renderCorkboard();
    } catch (err) {
      showNotice(`Save failed: ${err.message}`, 'error');
      setStatus('Save failed.');
    } finally {
      saveBtn.disabled = false;
      saving = false;
    }
  }

  saveBtn.addEventListener('click', doSave);

  staleBtn.addEventListener('click', async () => {
    const fresh = await getNote(path).catch(() => null);
    if (!fresh) { showNotice('Could not reload the note.', 'error'); return; }
    note = fresh;
    editorControls.setValue(fresh.body);
    if (kind === 'scene' && syn && statusInput) {
      syn.value = fresh.frontmatter.synopsis ?? '';
      statusInput.value = fresh.frontmatter.status ?? '';
    }
    wcEl.textContent = fmtWords(fresh.wordCount);
    state.dirty = false;
    showNotice('Reloaded from disk. Unsaved edits were replaced.', 'info');
    staleBtn.hidden = true;
  });

  function showNotice(text, kind_) {
    const existing = shell.querySelector('.notice');
    if (existing) existing.remove();
    const notice = document.createElement('div');
    notice.className = `notice ${kind_}`;
    notice.textContent = text;
    shell.insertBefore(notice, shell.firstChild);
  }
}

async function renderNote(path) {
  const el = document.getElementById('view-note');
  el.innerHTML = '<div class="empty-state">Loading…</div>';
  let note;
  try {
    note = await getNote(path);
  } catch (err) {
    el.innerHTML = '';
    el.append(emptyState(`Could not load note: ${err.message}`));
    return;
  }
  el.innerHTML = '';
  const title = document.createElement('h2');
  title.className = 'editor-title';
  title.textContent = note.title;
  el.append(title);
  const body = document.createElement('div');
  body.innerHTML = renderMarkdown(note.body);
  el.append(body);
}

// ---------- Compile ----------

async function renderCompile() {
  const el = $('#view-compile');
  el.innerHTML = '<div class="empty-state">Compiling…</div>';
  try {
    const { markdown } = await getManuscript();
    el.innerHTML = renderMarkdown(markdown);
  } catch (err) {
    el.innerHTML = '';
    el.append(emptyState(`Could not compile: ${err.message}`));
  }
}

function showEditorPlaceholder() {
  showView('editor');
  const el = $('#view-editor');
  el.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'empty-state';
  div.textContent = 'Open a scene, plot note, or character from the binder to start writing.';
  el.append(div);
}

// ---------- Add / remove items ----------

function buildAddPrompt(section) {
  const wrap = document.createElement('div');
  wrap.className = 'add-prompt';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'add-input';
  input.placeholder = section === 'scene' ? 'Scene title' : 'Character title';
  input.maxLength = 80;
  input.setAttribute('aria-label', section === 'scene' ? 'New scene title' : 'New character title');
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn small';
  addBtn.textContent = 'Add';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn clean small';
  cancelBtn.textContent = 'Cancel';

  const submit = () => submitAdd(section, input.value);
  addBtn.addEventListener('click', submit);
  cancelBtn.addEventListener("click", function () { cancelAdd(section); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') { e.stopPropagation(); cancelAdd(section); }
  });

  wrap.append(input, addBtn, cancelBtn);
  requestAnimationFrame(() => input.focus());
  return wrap;
}

function cancelAdd(section) {
  state.addPrompt = null;
  state.addError = null;
  renderAddSlot(section);
}

async function submitAdd(section, value) {
  const text = (value ?? '').trim();
  if (!text) return cancelAdd(section);
  try {
    const result = await createItem(section, text);
    if (result.ok) {
      state.addError = null;
      state.addPrompt = null;
      await refreshProject();
      setStatus(`${SECTION_LABEL[section]} added — ${result.data.title}.`);
      if (section === 'scene') openItem(result.data.path);
      return;
    }
    const message = result.data && result.data.message ? result.data.message : 'Could not add the item.';
    state.addError = { section, message };
    state.addPrompt = section;
    renderAddSlot(section);
    setStatus(message);
  } catch (err) {
    state.addError = {
      section,
      message: err && err.message ? err.message : 'Could not add the item.',
    };
    state.addPrompt = section;
    renderAddSlot(section);
  }
}

async function submitPlotAdd() {
  try {
    const result = await createItem('plot');
    if (result.ok) {
      state.addError = null;
      await refreshProject();
      setStatus('Plot note created.');
      return;
    }
    const message = result.data && result.data.message ? result.data.message : 'Could not add the plot note.';
    state.addError = { section: 'plot', message };
    renderAddSlot('plot');
    setStatus(message);
  } catch (err) {
    state.addError = {
      section: 'plot',
      message: err && err.message ? err.message : 'Could not add the plot note.',
    };
    renderAddSlot('plot');
  }
}

function consequenceLine(kind, path, title) {
  if (kind === 'scene') return `The file ${path} will be deleted and the scene will be removed from the manifest.`;
  if (kind === 'character') return `${path} will be deleted.`;
  return `${path} will be deleted; the rail will show an empty state until the note is recreated.`;
}

async function confirmRemove(kind, path, title) {
  if (state.removing) return;
  const openItem_ = state.scenePath === path || state.notePath === path;
  const dirtyNote = openItem_ && state.dirty ? '\n\nYour unsaved changes in the editor will be discarded.' : '';
  const ok = window.confirm(`Remove ${SECTION_LABEL[kind].toLowerCase()} "${title}"?\n\n${consequenceLine(kind, path, title)}${dirtyNote}`);
  if (!ok) return;
  state.removing = path;

  try {
    const isScene = kind === 'scene';
    // Refresh the model first so the mtime guard uses the current manifest
    // mtime — a stale one (e.g. Obsidian rewrote the manifest) would otherwise
    // refuse the delete and leave the item "deleted" in the user's mind.
    const fresh = await getProject().catch(() => null);
    if (fresh) state.project = fresh;
    let result = await deleteItem(path, isScene ? state.project.manifestMtimeMs : undefined);
    // The manifest can still change in the window between the refresh and the
    // delete — refresh once and retry before giving up.
    if (!result.ok && isScene && result.data && result.data.reason === 'stale-mtime') {
      const fresher = await getProject().catch(() => null);
      if (fresher) state.project = fresher;
      result = await deleteItem(path, state.project.manifestMtimeMs);
    }

    if (!result.ok) {
      const message = result.data && result.data.message ? result.data.message : 'Could not remove the item.';
      setStatus(message);
      state.removing = null;
      renderBinder(); // recover the disabled button
      return;
    }

    const data = result.data;
    await refreshProject();
    if (openItem_) {
      // The user confirmed the discard; the editor is destroyed below and the
      // text is gone, so the flag may be cleared here — not before the
      // delete attempt. (Different open item: keep the editor and dirty flag.)
      state.scenePath = null;
      state.notePath = null;
      state.dirty = false;
      showView('corkboard');
    }
    state.removing = null;
    renderBinder();

    if (data.warning) {
      setStatus(data.warning);
    } else if (kind === 'plot') {
      setStatus('Plot note removed.');
    } else {
      setStatus(`${SECTION_LABEL[kind]} removed — ${title}.`);
    }
  } catch (err) {
    setStatus(`Could not remove: ${err.message}`);
    state.removing = null;
    renderBinder();
  }
}

// ---------- Dictionary rail (T3) ----------

function loadDictionary() {
  try {
    const raw = localStorage.getItem(DICT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out = [];
    const seen = new Set();
    for (const rawEntry of parsed) {
      const r = normalizeEntry(rawEntry);
      if (!r.ok) continue;
      const trigger = fold(r.entry.typed);
      if (seen.has(trigger)) continue;
      seen.add(trigger);
      out.push(r.entry);
    }
    return out;
  } catch {
    return []; // unreadable/corrupt storage — start from an empty list
  }
}

function saveDictionary() {
  try {
    localStorage.setItem(DICT_STORAGE_KEY, JSON.stringify(state.dictionary));
  } catch {
    // private mode / storage full — entries live in memory for this session
  }
}

function dictRow(entry) {
  const li = document.createElement('li');
  li.className = 'binder-item dict-row';

  const text = document.createElement('span');
  text.className = 'dict-entry';
  const typed = document.createElement('span'); typed.className = 'dict-typed';
  typed.textContent = entry.typed;
  const arrow = document.createElement('em'); arrow.className = 'dict-arrow';
  arrow.textContent = '→';
  const spelling = document.createElement('span');
  spelling.className = 'dict-spelling';
  spelling.textContent = entry.spelling;
  text.append(typed, arrow, spelling);

  li.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openItemMenu(e, {
      label: `Remove entry — ${entry.typed} → ${entry.spelling}`,
      onRemove: () => confirmRemoveEntry(entry),
    });
  });

  li.append(text);
  return li;
}

function renderDictionary() {
  const ul = $('#binder-dictionary');
  if (!ul) return;
  ul.innerHTML = '';
  if (state.dictionary.length === 0) {
    ul.append(emptyLi('No dictionary entries.'));
  } else {
    for (const entry of state.dictionary) ul.append(dictRow(entry));
  }
  renderDictAddSlot();
}

function renderDictAddSlot() {
  const slot = $('#add-dictionary');
  if (!slot) return;
  slot.innerHTML = '';

  if (state.dictAddOpen) {
    slot.append(buildDictAddPrompt());
  } else {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'add-btn';
    btn.textContent = '+ Add entry';
    btn.addEventListener('click', () => {
      state.dictAddOpen = true;
      state.dictError = null;
      renderDictAddSlot();
    });
    slot.append(btn);
  }

  if (state.dictError) {
    const notice = document.createElement('div');
    notice.className = 'binder-error';
    notice.textContent = state.dictError;
    slot.append(notice);
  }
}

function buildDictAddPrompt() {
  const wrap = document.createElement('div');
  wrap.className = 'dict-prompt';
  const typed = document.createElement('input');
  typed.type = 'text';
  typed.className = 'add-input dict-input';
  typed.placeholder = 'Typed (e.g. aine)';
  typed.maxLength = 80;
  typed.setAttribute('aria-label', 'Typed text');
  const spelling = document.createElement('input');
  spelling.type = 'text';
  spelling.className = 'add-input dict-input';
  spelling.placeholder = 'Spelling (e.g. Áine)';
  spelling.maxLength = 80;
  spelling.setAttribute('aria-label', 'Spelling');

  const actions = document.createElement('div');
  actions.className = 'dict-prompt-actions';
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn small';
  addBtn.textContent = 'Add';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn clean small';
  cancelBtn.textContent = 'Cancel';

  const submit = () => submitDictAdd(typed.value, spelling.value);
  addBtn.addEventListener('click', submit);
  cancelBtn.addEventListener('click', cancelDictAdd);
  for (const input of [typed, spelling]) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.stopPropagation(); cancelDictAdd(); }
    });
  }

  actions.append(addBtn, cancelBtn);
  wrap.append(typed, spelling, actions);
  requestAnimationFrame(() => typed.focus());
  return wrap;
}

function cancelDictAdd() {
  state.dictAddOpen = false;
  state.dictError = null;
  renderDictAddSlot();
}

function submitDictAdd(rawTyped, rawSpelling) {
  const text = (rawTyped ?? '').trim();
  const spellingText = (rawSpelling ?? '').trim();

  // Blank + Escape = cancel (same pattern as the v0.2 add prompt).
  if (!text && !spellingText) return cancelDictAdd();

  const r = normalizeEntry({ typed: rawTyped, spelling: rawSpelling });
  if (!r.ok) {
    state.dictError = r.detail;
    state.dictAddOpen = true;
    renderDictAddSlot();
    return;
  }

  const trigger = fold(r.entry.typed);
  const duplicate = state.dictionary.find((e) => fold(e.typed) === trigger);
  if (duplicate) {
    state.dictError = `An entry for "${duplicate.typed}" already exists (→ ${duplicate.spelling}).`;
    state.dictAddOpen = true;
    renderDictAddSlot();
    return;
  }

  state.dictionary = [...state.dictionary, r.entry];
  saveDictionary();
  state.dictAddOpen = false;
  state.dictError = null;
  renderDictionary();
  setStatus(`Entry added — ${r.entry.typed} → ${r.entry.spelling}.`);
}

function confirmRemoveEntry(entry) {
  const ok = window.confirm(
    `Remove entry "${entry.typed}" (→ ${entry.spelling})?\n\nTyping "${entry.typed}" will no longer be autocorrected.`,
  );
  if (!ok) return;
  const i = state.dictionary.indexOf(entry);
  if (i === -1) return;
  state.dictionary = state.dictionary.filter((_, idx) => idx !== i);
  saveDictionary();
  state.dictAddOpen = false;
  state.dictError = null;
  renderDictionary();
  setStatus(`Entry removed — ${entry.typed}.`);
}

function importFromVault() {
  const titles = [];
  if (state.project) {
    for (const c of state.project.characters) titles.push(c.title);
    for (const s of state.project.scenes) titles.push(s.title);
    if (state.project.plot) titles.push(state.project.plot.title);
  }
  const { entries, added, skipped } = seedEntries(titles, state.dictionary);
  if (added > 0) {
    state.dictionary = [...state.dictionary, ...entries];
    saveDictionary();
  }
  state.dictAddOpen = false;
  state.dictError = null;
  renderDictionary();
  setStatus(`Dictionary imported — ${added} added, ${skipped} titles ignored.`);
}


// ---------- Right-click text menu (v0.4) ----------
// Shell chrome, not editor logic: the menu lives in app.js (SPEC D2) and
// operates on the editor's selection through getSelectionInfo() /
// wrapSelection(). Pure semantics live in format.js; the popover lives here.

const FORMAT_ITEMS = [
  { id: 'bold', label: 'Bold', open: '**', close: '**' },
  { id: 'italic', label: 'Italic', open: '*', close: '*' },
  { id: 'underline', label: 'Underline', open: '<u>', close: '</u>' },
  { id: 'strikethrough', label: 'Strikethrough', open: '~~', close: '~~' },
];

let menuEl = null;  // the open popover element, or null

function positionMenu(menu, x, y) {
  document.body.append(menu); // in the DOM so geometry is measurable
  const r = menu.getBoundingClientRect();
  const pad = 8;
  let left = x;
  let top = y;
  if (left + r.width > window.innerWidth - pad) left = window.innerWidth - r.width - pad;
  if (top + r.height > window.innerHeight - pad) top = window.innerHeight - r.height - pad;
  menu.style.left = `${Math.max(pad, left)}px`;
  menu.style.top = `${Math.max(pad, top)}px`;
}

function closeMenu() {
  if (!menuEl) return;
  window.removeEventListener('keydown', onMenuEscape, true);
  menuEl.remove();
  menuEl = null;
}

// Anything the menu did focuses the editor back (spec: both actions refocus
// the editor after the popover closes). Outside-click / scroll / resize and
// Escape do not force focus — Escape returns to the editor as the cancel.
function refocusEditor() {
  if (state.editor) state.editor.focus();
}

function onMenuEscape(e) {
  if (!menuEl || e.key !== 'Escape') return;
  e.stopImmediatePropagation();
  closeMenu();
  refocusEditor();
}

function findEntry(word) {
  const trigger = fold(word);
  return state.dictionary.find((e) => fold(e.typed) === trigger) ?? null;
}

function openMenu(event, editorControls) {
  closeMenu(); // one popover at a time
  const info = editorControls.getSelectionInfo();
  const hasSelection = info.text.trim().length > 0;
  const word = info.word;

  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');

  for (const item of FORMAT_ITEMS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-item';
    btn.setAttribute('role', 'menuitem');
    const alreadyApplied = hasSelection && isWrapped(info.text, item.open, item.close);
    btn.textContent = `${alreadyApplied ? '\u2713 ' : ''}${item.label}`;
    btn.disabled = !hasSelection;
    btn.addEventListener('click', () => {
      closeMenu();
      editorControls.wrapSelection(item.open, item.close);
      refocusEditor();
    });
    menu.append(btn);
  }

  const divider = document.createElement('div');
  divider.className = 'menu-divider';
  menu.append(divider);

  const duplicate = word ? findEntry(word) : null;

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'menu-item';
  addBtn.setAttribute('role', 'menuitem');
  addBtn.textContent = 'Add to dictionary';
  addBtn.disabled = !word;
  addBtn.addEventListener('click', () => onAddClick(word, editorControls, menu));
  menu.append(addBtn);

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'menu-item';
  removeBtn.setAttribute('role', 'menuitem');
  removeBtn.textContent = 'Remove from dictionary';
  removeBtn.disabled = !word || !duplicate;
  removeBtn.addEventListener('click', () => onRemoveClick(word, editorControls));
  menu.append(removeBtn);

  positionMenu(menu, event.clientX, event.clientY);
  window.addEventListener('keydown', onMenuEscape, true);
  refocusEditor();
  menuEl = menu;
}

function onAddClick(word, editorControls, menu) {
  // Duplicates: no popover prompt, just a status line (SPEC D7).
  const duplicate = findEntry(word);
  if (duplicate) {
    closeMenu();
    setStatus('Already in dictionary.');
    refocusEditor();
    return;
  }
  openAddPrompt(menu, word, editorControls);
}

// The Add item transforms the popover into an inline prompt: the target
// word is a read-only label (never editable — the owner cannot change the
// folded trigger), the spelling is required, Enter = Add, Cancel / blank
// spelling = close without adding (SPEC D7).
function openAddPrompt(menu, word, editorControls) {
  menu.innerHTML = '';
  menu.className = 'menu menu-prompt';

  const typed = document.createElement('div');
  typed.className = 'menu-typed';
  typed.textContent = word;
  typed.title = 'Target word (auto-detected)';

  const spelling = document.createElement('input');
  spelling.type = 'text';
  spelling.className = 'menu-input';
  spelling.placeholder = 'Spelling (e.g. \u00C1ine)';
  spelling.maxLength = 80;
  spelling.setAttribute('aria-label', 'Spelling');

  const error = document.createElement('div');
  error.className = 'menu-error';
  error.hidden = true;

  const actions = document.createElement('div');
  actions.className = 'menu-actions';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn primary small';
  addBtn.textContent = 'Add';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn small';
  cancelBtn.textContent = 'Cancel';

  function showError(message) {
    error.textContent = message;
    error.hidden = false;
    spelling.focus();
  }

  function submit() {
    const spellingText = spelling.value.trim();
    if (!spellingText) { showError('Spelling is required.'); return; }
    const r = normalizeEntry({ typed: word, spelling: spellingText });
    if (!r.ok) { showError(r.detail); return; }

    state.dictionary = [...state.dictionary, r.entry];
    saveDictionary();
    renderDictionary();
    closeMenu();
    setStatus(`Entry added — ${r.entry.typed} → ${r.entry.spelling}.`);
    refocusEditor();
  }

  addBtn.addEventListener('click', submit);
  cancelBtn.addEventListener('click', () => {
    closeMenu();
    refocusEditor(); // cancel does not touch the editor beyond closing
  });
  spelling.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
    // Escape is handled by the menu-level capture handler (stopImmediatePropagation)
    // — it cancels and closes the popover.
  });

  actions.append(addBtn, cancelBtn);
  menu.append(typed, spelling, error, actions);
  requestAnimationFrame(() => spelling.focus());
}

function onRemoveClick(word, editorControls) {
  const entry = findEntry(word);
  // Nothing to remove — leave the popover where it is (it's already disabled).
  if (!entry) return;
  closeMenu();
  const ok = window.confirm(
    `Remove entry "${entry.typed}" (→ ${entry.spelling})?\n\nTyping "${entry.typed}" will no longer be autocorrected.`,
  );
  if (!ok) { refocusEditor(); return; }
  const i = state.dictionary.indexOf(entry);
  if (i === -1) return;
  state.dictionary = state.dictionary.filter((_, idx) => idx !== i);
  saveDictionary();
  renderDictionary();
  setStatus(`Entry removed — ${entry.typed}.`);
  refocusEditor();
}

// Close the popover on any window scroll or resize (SPEC D10). Capture phase
// catches the editor scroller. Outside-click dismisses too, except clicks
// inside the menu (the buttons act inside it).
window.addEventListener('scroll', () => { if (menuEl) closeMenu(); }, true);
window.addEventListener('resize', () => { if (menuEl) closeMenu(); });
window.addEventListener(
  'pointerdown',
  (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); },
  true,
);

// ---------- Left-panel item menu ----------
// Sibling to the v0.4 editor menu: left-panel rows (scene/plot/character)
// and dictionary rows open a one-item Remove menu from a right-click. Same
// popover idiom (.menu/.menu-item classes, shared position-clamp helper,
// built per open, destroyed on close) but nothing editor-specific: no
// selection, no refocus. Pointer-only — no keyboard path, no shortcut.

let itemMenuEl = null;  // the open item menu element, or null

function closeItemMenu() {
  if (!itemMenuEl) return;
  window.removeEventListener('keydown', onItemMenuEscape, true);
  itemMenuEl.remove();
  itemMenuEl = null;
}

function onItemMenuEscape(e) {
  if (!itemMenuEl || e.key !== 'Escape') return;
  e.stopImmediatePropagation();
  closeItemMenu();
}

// One popover at a time: opening the item menu closes any v0.4 editor menu
// (and any open item menu). The window-level pointerdown listener catches
// anything the editor menu would have caught — it is separate so the
// editor's v0.4 handlers stay untouched.
function openItemMenu(event, { label, disabled, onRemove }) {
  closeMenu();
  closeItemMenu();

  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'menu-item';
  btn.setAttribute('role', 'menuitem');
  btn.textContent = label;
  btn.disabled = disabled === true;
  btn.addEventListener('click', () => {
    closeItemMenu();
    onRemove();
  });
  menu.append(btn);

  positionMenu(menu, event.clientX, event.clientY);
  window.addEventListener('keydown', onItemMenuEscape, true);
  itemMenuEl = menu;
}

window.addEventListener('scroll', () => { if (itemMenuEl) closeItemMenu(); }, true);
window.addEventListener('resize', () => { if (itemMenuEl ) closeItemMenu(); });
window.addEventListener(
  'pointerdown',
  (e) => { if (itemMenuEl && !itemMenuEl.contains(e.target)) closeItemMenu(); },
  true,
);

// ---------- Helpers ----------

function countWords(text) {
  if (!text) return 0;
  const s = String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replaceAll('[[', ' ').replaceAll(']]', ' ')
    .split(/\r?\n+/).map((line) => line.replace(/^\s*[-*+]\s+/, '').replace(/^\s*\d+\.\s+/, '')).join(' ')
    .replace(/<[^>]+>/g, ' ')
    .split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  return s.length;
}

function emptyState(text) {
  const div = document.createElement('div');
  div.className = 'empty-state';
  div.textContent = text;
  return div;
}

function escapeHtml(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll ('>', '&gt;');
}

function resolveWikiLinkName(name) {
  if (!state.project) return null;
  const key = String(name).trim().toLowerCase().replace(/\.md$/i, '');
  const hit = state.project.links[key];
  return hit ? hit.path : null;
}

// ---------- Init ----------

function goToView(view) {
  if (view === 'editor') {
    if (state.scenePath) openItem(state.scenePath);
    else showEditorPlaceholder();
    return;
  }
  if (state.view === 'editor' && !confirmDiscardIfDirty()) return;
  showView(view);
}

document.querySelectorAll('[data-view]').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    goToView(btn.dataset.view);
  });
});

document.addEventListener('click', async (e) => {
  const link = e.target.closest('a.wikilink');
  if (!link) return;
  e.preventDefault();
  const target = resolveWikiLinkName(link.dataset.link);
  if (target) openNote(target);
  else setStatus(`No note matches [[${link.dataset.link}]].`);
});

document.addEventListener('keydown', (e) => {
  // Alt+1/2/3 switch views; Escape returns to the corkboard. Escape is ignored
  // while focus is inside editable content (it belongs to the field/editor).
  const tag = document.activeElement && document.activeElement.tagName;
  const editable = tag === 'INPUT' || tag === 'TEXTAREA'
    || (document.activeElement && document.activeElement.closest && document.activeElement.closest('.cm-content'));
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.key === '1') { goToView('corkboard'); return; }
    if (e.key === '2') { goToView('editor'); return; }
    else if (e.key === '3') { goToView('compile'); return; }
  }
  if (e.key === 'Escape' && !editable) {
    if (state.panelPickerOpen) { state.panelPickerOpen = false; renderPanel(); return; }
    if (state.addPrompt) { cancelAdd(state.addPrompt); return; }
    if (state.view !== 'corkboard') goToView('corkboard');
  }
});

window.addEventListener('resize', () => { /* unsaved input survives; nothing to reset */ });

async function boot() {
  state.dictionary = loadDictionary();
  document.getElementById('import-dictionary')?.addEventListener('click', importFromVault);
  renderDictionary(); // dictionary rail does not depend on the project model
  try {
    state.project = await getProject();
    renderBinder();
    renderCorkboard();
    renderPanel();
    renderWordTarget();
    setStatus('Ready.');
  } catch (err) {
    setStatus(`Failed to load project: ${err.message}`);
  }
}

boot();
