/**
 * app.js — UI state and rendering for the Story Studio.
 *
 * Views: corkboard (default), editor (kind-aware per section), compile, note
 * (read-only, opened from wikilinks). The binder sidebar is always visible:
 * per-section add affordances, remove buttons, empty states.
 * Nothing here talks to the filesystem; everything goes through api.js.
 */
import { getProject, getNote, saveNote, getManuscript, createItem, deleteItem } from './api.js';
import { renderMarkdown } from './markdown.js';

const state = {
  project: null,
  view: 'corkboard',
  scenePath: null,   // path of the section open in the editor (any kind)
  notePath: null,
  editor: null,
  dirty: false,
  addPrompt: null,   // 'scene' | 'character' — the section with the inline prompt open
  addError: null,    // { section, message }
  removing: null,    // path of the item whose delete is in flight
};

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

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'remove-btn';
  remove.title = `Remove ${title}`;
  remove.setAttribute('aria-label', `Remove ${title}`);
  remove.textContent = '×';
  remove.disabled = state.removing === path;
  remove.addEventListener('click', () => confirmRemove(kind, path, title));

  li.append(btn, remove);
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
  renderAddSlot('character');
}

// ---------- Corkboard ----------

function renderCorkboard() {
  const el = $('#view-corkboard');
  el.innerHTML = '';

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

    card.append(title, status, body, meta, open);
    grid.append(card);
  }

  el.append(grid);
}

// ---------- Views ----------

function showView(view) {
  // Prompt and error state don't survive a view switch; the active rail
  // highlight must sync with the path now open.
  state.addPrompt = null;
  state.addError = null;
  renderBinder();
  state.view = view;
  for (const btn of document.querySelectorAll('[data-view]')) {
    btn.classList.toggle('is-active', btn.dataset.view === view);
  }
  $('#view-corkboard').hidden = view !== 'corkboard';
  $('#view-editor').hidden = view !== 'editor';
  $('#view-compile').hidden = view !== 'compile';
  document.getElementById('view-note').hidden = view !== 'note';
  if (view !== 'editor') destroyEditor();
  if (view === 'compile') renderCompile();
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

  const wc = document.createElement('span');
  wc.className = 'wordcount';

  toolbarEl.append(saveBtn, staleBtn, wc);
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
    });
    state.editor = editorControls;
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
    if (state.addPrompt) { cancelAdd(state.addPrompt); return; }
    if (state.view !== 'corkboard') goToView('corkboard');
  }
});

window.addEventListener('resize', () => { /* unsaved input survives; nothing to reset */ });

async function boot() {
  try {
    state.project = await getProject();
    renderBinder();
    renderCorkboard();
    setStatus('Ready.');
  } catch (err) {
    setStatus(`Failed to load project: ${err.message}`);
  }
}

boot();
