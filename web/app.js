/**
 * app.js — UI state and rendering for the Story Studio.
 *
 * Views: corkboard (default), editor (kind-aware per section), compile, note
 * (read-only, opened from wikilinks). The binder sidebar is always visible:
 * per-section add affordances, right-click remove menu, empty states.
 * Nothing here talks to the filesystem; everything goes through api.js.
 */
import { getProject, getNote, saveNote, getManuscript, createItem, deleteItem, setSceneCharacters, reorderScenes, setWordTarget, setDailyTarget, createSnapshot, listSnapshots, getSnapshot, restoreSnapshot, setProjectPath, getConfig, getVersion, openProject, browseDirectories, createProject, ensureSceneListed } from './api.js';
import { normalizeEntry, seedEntries, fold } from './dictionary.js';
import { renderMarkdown } from './markdown.js';
import { isWrapped } from './format.js';

const state = {
  // Session-level keys (not per-project): view, autocorrectEnabled, dictionary,
  // dictAddOpen, dictError, overlayOpen, pickerDir, pickerProjects, pickerError,
  // pickerLoading, createForm, pickerParent
  view: 'corkboard',
  autocorrectEnabled: true,  // session-scoped toolbar toggle (D10) — not persisted
  dictionary: [],    // entries [{ typed, spelling }] — persisted to localStorage (T3)
  dictAddOpen: false,        // is the + Add prompt open?
  dictError: null,           // inline error message in the dictionary section
  overlayOpen: false,       // is the shortcuts overlay open?
  pickerDir: null,          // directory currently browsed in the picker
  pickerProjects: [],       // [{ name, path, isProject }] of the browsed dir
  pickerError: null,        // { text } inline picker error (null = none)
  pickerLoading: false,
  createForm: { title: '', open: false, error: null, busy: false },  // new-project form
  pickerParent: null,      // parent dir of the browsed dir (from the server)
  // per-project keys — resetProjectState() must assign each of these:
  project: null,
  projectPath: null,        // absolute path of the open project (null = picker)
  projectTitle: null,       // project title as the server reported it
  scenePath: null,   // path of the section open in the editor (any kind)
  notePath: null,
  editor: null,
  openNote: null,          // the note object for the open editor (null = no editor)
  dirty: false,
  addPrompt: null,   // 'scene' | 'character' — the section with the inline prompt open
  addError: null,    // { section, message }
  removing: null,    // path of the item whose remove is in flight
  reordering: false,  // true while a scene-order commit is in flight
  reorderNotice: null, // { text } — the stale-mtime notice shown above the corkboard
  panelPickerOpen: false,    // is the panel's inline picker open?
  panelBusy: false,          // true while an add/remove write is in flight
  panelStatus: null,         // { kind: 'info' | 'error', text, reload? }
  targetEditing: false,      // is the word-target inline input open?
  targetDraft: null,         // draft value of the word-target input
  targetBusy: false,         // true while a word-target write is in flight
  targetNotice: null,        // { text } — stale-mtime notice under the pill
  targetError: null,         // inline error message under the pill input
  dailyEditing: false,       // is the daily-goal inline input open?
  dailyDraft: null,          // draft value of the daily-goal input
  dailyBusy: false,          // true while a daily-goal write is in flight
  dailyNotice: null,         // { text } — stale-mtime notice in the daily-goal section
  dailyError: null,          // inline error message in the daily-goal section
  liveBaseline: null,       // editor body text at the last successful save (null = no editor open)
  liveDelta: 0,             // words typed since the last save (live, unpersisted)
  saveFn: null,             // the current editor's doSave closure (null = no editor)
  openItem: null,           // { label, title } of the item being edited (null = no editor)
  liveWordCount: null,      // live word count of the open editor (null = no editor)
  sceneRenderTimer: null,   // debounce timer for the live scene-count render
  snapshotPath: null,       // rel path of the snapshot currently being browsed (null = none)
  snapshotOpen: false,      // is the inline create prompt open?
  snapshotCreateBusy: false,
  snapshotNotice: null,     // { kind: 'info' | 'error', text } — last snapshot action result
  snapshotList: null,       // cached list from the last fetch (null = not yet fetched)
  restoreBusy: false,       // true while a restore is in flight
};

const DICT_STORAGE_KEY = 'story-studio.dictionary';

const SECTION_LABEL = { scene: 'Scene', plot: 'Plot', character: 'Character' };
const ADD_STATIC_LABEL = { scene: '+ Add scene', plot: '+ Add plot note', character: '+ Add character' };

const $ = (sel) => document.querySelector(sel);

function setStatus(text) { const el = $('#status-text'); if (el) el.textContent = text; }

async function showBuildChip() {
  const chip = $('#build-chip');
  if (!chip) return;
  const b = await getVersion();
  if (!b) return;
  const label = [b.commit, b.dirty ? 'dirty' : 'clean'].filter(Boolean).join(' · ');
  chip.textContent = `v${b.version} · ${label}`;
  chip.title = b.startedAt ? `Server build — started ${new Date(b.startedAt).toLocaleString()}` : 'Server build';
}

function fmtWords(n) {
  if (!n) return '0 words';
  return `${n.toLocaleString('en-US')} words`;
}

async function refreshProject() {
  const requested = state.projectPath;
  if (!requested) return;
  const fresh = await getProject();
  if (requested !== state.projectPath) return;
  state.project = fresh;
  if (state.project?.name && state.project.name !== state.projectTitle) {
    state.projectTitle = state.project.name;
    document.title = `Story Studio — ${state.projectTitle}`;
  }
  renderBinder();
  renderCorkboard();
  renderPanel();
  renderWordTarget();
  renderDailyGoal();
  renderSnapshotsPanel();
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
  renderSceneCount();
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
  if (state.openNote && state.openNote.path === scene.path && result.mtimeMs !== undefined) {
    state.openNote.mtimeMs = result.mtimeMs; // editor must save against the new mtime
  }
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
  if (state.openNote && state.openNote.path === scene.path && result.mtimeMs !== undefined) {
    state.openNote.mtimeMs = result.mtimeMs; // editor must save against the new mtime
  }
  await refreshProject();
}

// ---------- Goal sections (right panel: book total above the daily goal) ------

// One shared renderer drives both goal sections — total words (book) and the
// daily goal — so they can never drift apart visually: line 1 label + target
// (or its inline input), line 2 count + progress bar (hidden when unset).
// The caller passes display strings; state transitions stay in the callers.
function renderGoalSection({
  containerId, label, editing, busy, draft, notice, error,
  hasTarget, target, countValue, countText, countTitle,
  barAriaLabel, barTitleSuffix, barAriaExtra, inputAriaLabel, btnTitleSet, btnTitleUnset,
  onOpen, onCancel, onCommit, onDraftInput, onNoticeReload,
}) {
  const root = document.getElementById(containerId);
  if (!root) return;
  root.innerHTML = '';

  const section = document.createElement('section');
  section.className = 'goal-section';

  // Line 1 — label left, target right (or its input).
  const line1 = document.createElement('div');
  line1.className = 'goal-label-row';
  const title = document.createElement('span');
  title.className = 'goal-title';
  title.textContent = label;
  line1.append(title);

  if (editing) {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.max = '1000000';
    input.step = '1';
    input.className = 'goal-input';
    input.setAttribute('aria-label', inputAriaLabel);
    input.placeholder = 'Target';
    input.value = draft ?? '';
    input.disabled = busy;
    input.addEventListener('input', () => { onDraftInput(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); onCommit(input.value); }
      else if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
    });
    line1.append(input);
    requestAnimationFrame(() => { input.focus(); input.select(); });
  } else {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'goal-target' + (hasTarget ? '' : ' is-unset') + (busy ? ' is-busy' : '');
    btn.textContent = hasTarget ? `${target.toLocaleString('en-US')} words` : 'Set target';
    btn.title = hasTarget ? btnTitleSet : btnTitleUnset;
    btn.setAttribute('aria-label', btn.title);
    btn.disabled = busy;
    btn.addEventListener('click', onOpen);
    line1.append(btn);
  }
  section.append(line1);

  // Line 2 — count left (fixed width), bar filling the rest of the line.
  const line2 = document.createElement('div');
  line2.className = 'goal-line2';
  const count = document.createElement('span');
  count.className = 'goal-count';
  count.textContent = countText;
  count.title = countTitle;
  line2.append(count);

  if (hasTarget) {
    const pct = Math.min(100, Math.round((countValue / target) * 100));
    const barWrap = document.createElement('div');
    barWrap.className = 'goal-bar-row';
    const bar = document.createElement('div');
    bar.className = 'progress';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', barAriaLabel);
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(target));
    const shown = Math.min(countValue, target);
    bar.setAttribute('aria-valuenow', String(shown));
    bar.setAttribute('aria-valuetext', `${pct}% — ${countValue.toLocaleString('en-US')} of ${target.toLocaleString('en-US')} words` + barAriaExtra);
    bar.title = `${pct}% of the ${target.toLocaleString('en-US')}-word${barTitleSuffix ? ' ' + barTitleSuffix : ''} target` + (barAriaExtra ? ' — including unsaved editor changes' : '');
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${pct}%`;
    bar.append(fill);
    barWrap.append(bar);
    line2.append(barWrap);
  }
  section.append(line2);

  if (notice) {
    const noticeEl = document.createElement('div');
    noticeEl.className = 'goal-notice';
    noticeEl.setAttribute('role', 'status');
    noticeEl.append(document.createTextNode(notice.text));
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'btn small';
    reload.textContent = 'Reload from disk';
    reload.addEventListener('click', onNoticeReload);
    noticeEl.append(reload);
    section.append(noticeEl);
  }

  if (error) {
    const err = document.createElement('div');
    err.className = 'goal-error';
    err.setAttribute('role', 'alert');
    err.textContent = error;
    section.append(err);
  }

  root.append(section);
}

// ---------- Scene word count (right panel, between total words and daily goal) ------

function currentSceneStat() {
  if (state.view === 'editor' && state.openItem) {
    return {
      label: state.openItem.label,
      title: state.openItem.title,
      count: state.liveWordCount ?? 0,
      unsaved: state.dirty,
    };
  }
  const scene = activeScene();
  if (scene) {
    return { label: 'Scene', title: scene.title, count: scene.wordCount ?? 0, unsaved: false };
  }
  return null;
}

// A read-only statistic, styled like the goal sections: label + count on line 1,
// the item title (+ unsaved marker) on line 2. No goal, no bar, no affordances.
function renderSceneCount() {
  const root = document.getElementById('panel-scene');
  if (!root) return;
  root.innerHTML = '';
  const section = document.createElement('section');
  section.className = 'goal-section scene-count';

  const stat = currentSceneStat();
  if (!stat) {
    const empty = document.createElement('p');
    empty.className = 'panel-empty';
    empty.textContent = 'Open a scene to see its word count.';
    section.append(empty);
    root.append(section);
    return;
  }

  const line1 = document.createElement('div');
  line1.className = 'goal-label-row';
  const label = document.createElement('span');
  label.className = 'goal-title';
  label.textContent = stat.label;
  line1.append(label);
  const value = document.createElement('span');
  value.className = 'scene-count-value';
  value.textContent = fmtWords(stat.count);
  line1.append(value);
  section.append(line1);

  const line2 = document.createElement('div');
  line2.className = 'scene-count-title';
  line2.textContent = stat.title + (stat.unsaved ? ' — unsaved' : '');
  section.append(line2);

  root.append(section);
}

// ---------- Total words (book) — right panel, above the daily goal -------------

function renderWordTarget() {
  const proj = state.project;
  const total = proj?.totalWords ?? 0;
  const target = proj?.wordTarget ?? null;
  const hasTarget = target !== null && target !== undefined && target > 0;
  renderGoalSection({
    containerId: 'panel-word-target',
    label: 'Total Words',
    editing: state.targetEditing,
    busy: state.targetBusy,
    draft: state.targetDraft,
    notice: state.targetNotice,
    error: state.targetError,
    hasTarget,
    target,
    countValue: total,
    countText: fmtWords(total),
    countTitle: 'Total words in the manuscript',
    barAriaLabel: 'Book word target progress',
    barTitleSuffix: '',
    barAriaExtra: '',
    inputAriaLabel: 'Book word target',
    btnTitleSet: 'Edit the book word target',
    btnTitleUnset: 'Set the book word target',
    onOpen: openWordTargetEditor,
    onCancel: cancelWordTarget,
    onCommit: commitWordTarget,
    onDraftInput: (v) => { state.targetDraft = v; },
    onNoticeReload: async () => { state.targetNotice = null; await refreshProject(); },
  });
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
        // Pre-write target state is kept; the notice offers a reload.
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

// ---------- Daily goal (right panel) -------------------------------------------

function renderDailyGoal() {
  const proj = state.project;
  const goal = proj?.dailyGoal ?? null;
  const target = goal && typeof goal.target === 'number' ? goal.target : null;
  const tracked = goal && Number.isInteger(goal.count) ? goal.count : 0;
  // Live preview: words typed in the open editor and not yet saved are shown
  // as an unsaved increment on top of the persisted count. Never persisted.
  const liveDelta = Number.isInteger(state.liveDelta) && state.liveDelta > 0 ? state.liveDelta : 0;
  const dayCount = tracked + liveDelta;
  const hasTarget = target !== null && target > 0;
  renderGoalSection({
    containerId: 'panel-daily-goal',
    label: 'Daily Goal',
    editing: state.dailyEditing,
    busy: state.dailyBusy,
    draft: state.dailyDraft,
    notice: state.dailyNotice,
    error: state.dailyError,
    hasTarget,
    target,
    countValue: dayCount,
    countText: liveDelta > 0
      ? `${tracked.toLocaleString('en-US')} + ${liveDelta.toLocaleString('en-US')} words`
      : fmtWords(dayCount),
    countTitle: liveDelta > 0
      ? `Words added today — ${liveDelta.toLocaleString('en-US')} unsaved in the editor`
      : 'Words added today',
    barAriaLabel: 'Daily word target progress',
    barTitleSuffix: 'daily',
    barAriaExtra: liveDelta > 0 ? ' (includes unsaved editor changes)' : '',
    inputAriaLabel: 'Daily word target',
    btnTitleSet: 'Edit the daily word target',
    btnTitleUnset: 'Set the daily word target',
    onOpen: openDailyGoalEditor,
    onCancel: cancelDailyGoal,
    onCommit: commitDailyGoal,
    onDraftInput: (v) => { state.dailyDraft = v; },
    onNoticeReload: async () => { state.dailyNotice = null; await refreshProject(); },
  });
}

function openDailyGoalEditor() {
  if (state.dailyBusy) return;
  state.dailyEditing = true;
  state.dailyDraft = state.project?.dailyGoal?.target != null ? String(state.project.dailyGoal.target) : '';
  state.dailyError = null;
  state.dailyNotice = null;
  renderDailyGoal();
}

function cancelDailyGoal() {
  state.dailyEditing = false;
  state.dailyDraft = null;
  state.dailyError = null;
  renderDailyGoal();
}

async function commitDailyGoal(rawValue) {
  if (state.dailyBusy) return;
  const trimmed = String(rawValue ?? '').trim();
  let target;
  if (trimmed === '' || trimmed === '0') {
    target = null;
  } else if (!/^\d+$/.test(trimmed)) {
    state.dailyError = 'Enter a whole number of words.';
    renderDailyGoal();
    return;
  } else {
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 1 || n > 1_000_000) {
      state.dailyError = 'Enter a whole number between 1 and 1,000,000.';
      renderDailyGoal();
      return;
    }
    target = n;
  }

  state.dailyBusy = true;
  state.dailyNotice = null;
  state.dailyError = null;
  renderDailyGoal();
  try {
    const result = await setDailyTarget(target, state.project?.manifestMtimeMs);
    if (!result.ok) {
      if (result.reason === 'stale-mtime') {
        state.dailyEditing = false;
        state.dailyDraft = null;
        state.dailyNotice = { text: result.message || 'The manifest changed on disk since it was read.' };
        setStatus(state.dailyNotice.text);
      } else {
        state.dailyError = result.message || 'Could not update the daily goal.';
      }
      return;
    }
    state.dailyEditing = false;
    state.dailyDraft = null;
    await refreshProject();
    if (result.changed === false) setStatus('Daily goal unchanged.');
    else setStatus(target === null ? 'Daily goal cleared.' : `Daily goal set — ${fmtWords(target)}.`);
  } catch (err) {
    state.dailyError = err.message || 'Could not update the daily goal.';
  } finally {
    state.dailyBusy = false;
    renderDailyGoal();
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
  const binderTitle = document.querySelector('.binder-title');
  if (binderTitle && state.projectTitle) binderTitle.textContent = state.projectTitle;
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

// ---------- Hash routing ----------
// The URL hash carries the route — '#/corkboard', '#/editor(/<encoded path>)?',
// '#/note/<encoded path>', '#/compile' — so a reload restores the current page.
// Transitions are pushed (back/forward works); restores never push.

let restoring = false;

function hashForState() {
  const v = state.view;
  if (v === 'projects') return '#/projects';
  if (v === 'editor') return state.scenePath ? `#/editor/${encodeURIComponent(state.scenePath)}` : '#/editor';
  if (v === 'note') return state.notePath ? `#/note/${encodeURIComponent(state.notePath)}` : '#/note';
  if (v === 'compile') return '#/compile';
  if (v === 'snapshot') return state.snapshotPath ? `#/snapshot/${encodeURIComponent(state.snapshotPath)}` : '#/corkboard';
  return '#/corkboard';
}

function parseHash() {
  const raw = String(location.hash || '').replace(/^#/, '');
  const m = raw.match(/^\/?([a-z]+)(?:\/(.*))?$/);
  if (!m) return { view: 'corkboard', path: null };
  const view = m[1];
  if (view !== 'corkboard' && view !== 'editor' && view !== 'note' && view !== 'compile' && view !== 'snapshot' && view !== 'projects') {
    return { view: 'projects', path: null };
  }
  let path = null;
  if (m[2]) {
    try { path = decodeURIComponent(m[2]); } catch { return { view: 'corkboard', path: null }; }
    if (typeof path !== 'string' || !path) path = null;
  }
  return { view, path };
}

function setRoute() {
  const hash = hashForState();
  if (location.hash === hash) return;
  if (restoring) history.replaceState(null, '', hash);
  else history.pushState(null, '', hash);
}

function restoreFromHash() {
  // Back/forward + initial-load entry point. Never re-enters transition
  // logic that would fight the URL; never pushes history.
  restoring = true;
  try {
    const route = parseHash();
    if (route.view !== 'projects' && !state.projectPath) {
      // No project open: never render a project view from a stale/pushed hash.
      history.replaceState(null, '', '#/projects');
      return;
    }
    // Leaving the editor fires the same discard guard as the nav buttons;
    // cancel → re-sync the URL to reality and stay put.
    if (state.view === 'editor' && route.view !== 'editor') {
      if (!confirmDiscardIfDirty()) { history.replaceState(null, '', hashForState()); return; }
    }
    if (route.view === 'editor') {
      if (route.path) openItem(route.path);
      else { state.scenePath = null; showEditorPlaceholder(); }
    } else if (route.view === 'note' && route.path) {
      openNote(route.path);
    } else if (route.view === 'snapshot' && route.path) {
      openSnapshot(route.path);
    } else if (route.view === 'projects') {
      showView('projects');
    } else {
      // corkboard, compile, note-without-path (meaningless) → render the target view.
      showView(route.view === 'note' ? 'corkboard' : route.view);
    }
  } finally {
    restoring = false;
  }
}

window.addEventListener('hashchange', restoreFromHash);

// ---------- Views ----------

function showView(view) {
  // Prompt and error state don't survive a view switch; the active rail
  // highlight must sync with the path now open.
  state.addPrompt = null;
  state.addError = null;
  state.panelPickerOpen = false;
  state.panelStatus = null;
  closeMenu();
  if (view === 'projects') {
    // Picker mode: everything project-scoped stays hidden.
    destroyEditor();
    state.view = 'projects';
    document.body.classList.add('picker-mode');
    for (const btn of document.querySelectorAll('[data-view]')) btn.hidden = true;
    const closeBtn = document.getElementById('close-project');
    if (closeBtn) closeBtn.hidden = !state.projectPath;
    for (const id of ['view-corkboard', 'view-editor', 'view-compile', 'view-note', 'view-snapshot']) {
      document.getElementById(id).hidden = true;
    }
    document.getElementById('view-projects').hidden = false;
    setRoute();
    refreshPicker();
    setStatus('Ready.');
    return;
  }
  document.body.classList.remove('picker-mode');
  for (const btn of document.querySelectorAll('[data-view]')) {
    btn.hidden = false;
    btn.classList.toggle('is-active', btn.dataset.view === view);
  }
  const closeBtn = document.getElementById('close-project');
  if (closeBtn) closeBtn.hidden = !state.projectPath;
  state.view = view;
  $('#view-corkboard').hidden = view !== 'corkboard';
  $('#view-editor').hidden = view !== 'editor';
  $('#view-compile').hidden = view !== 'compile';
  document.getElementById('view-note').hidden = view !== 'note';
  document.getElementById('view-snapshot').hidden = view !== 'snapshot';
  document.getElementById('view-projects').hidden = true;
  if (view !== 'editor') destroyEditor();
  renderBinder(); // keep the rail highlight in sync (the editor is untouched)
  if (view === 'compile') renderCompile();
  renderPanel();
  renderDailyGoal(); // a view switch may have killed an unsaved preview
  renderSnapshotsPanel();
  setRoute();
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
  state.saveFn = null;
  state.openNote = null;
  // Unsaved-edit preview dies with the editor.
  state.liveBaseline = null;
  state.liveDelta = 0;
  state.openItem = null;
  state.liveWordCount = null;
  clearTimeout(state.liveRenderTimer);
  clearTimeout(state.sceneRenderTimer);
}

// Reset every per-project key in state. Callers must make sure the editor is
// destroyed (or will be) before handing control to the next project. Session-
// level keys (view, dictionary, picker state, overlayOpen) are intentionally
// untouched.
function resetProjectState() {
  state.project = null;
  state.projectPath = null;
  state.projectTitle = null;
  state.scenePath = null;
  state.notePath = null;
  state.editor = null;
  state.openNote = null;
  state.dirty = false;
  state.addPrompt = null;
  state.addError = null;
  state.removing = null;
  state.reordering = false;
  state.reorderNotice = null;
  state.panelPickerOpen = false;
  state.panelBusy = false;
  state.panelStatus = null;
  state.targetEditing = false;
  state.targetDraft = null;
  state.targetBusy = false;
  state.targetNotice = null;
  state.targetError = null;
  state.dailyEditing = false;
  state.dailyDraft = null;
  state.dailyBusy = false;
  state.dailyNotice = null;
  state.dailyError = null;
  state.liveBaseline = null;
  state.liveDelta = 0;
  state.saveFn = null;
  state.openItem = null;
  state.liveWordCount = null;
  clearTimeout(state.sceneRenderTimer);
  state.sceneRenderTimer = null;
  state.snapshotPath = null;
  state.snapshotOpen = false;
  state.snapshotCreateBusy = false;
  state.snapshotNotice = null;
  state.snapshotList = null;
  state.restoreBusy = false;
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
  state.openItem = { label, title: note.title };
  state.openNote = note;
  state.liveWordCount = note.wordCount;
  setStatus(`${label}: ${note.title}`);
  renderSceneCount();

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

    const fieldNote = document.createElement('div');
    fieldNote.className = 'field-note';

    // A block/multi-line value cannot be edited through this single-line
    // field — show it read-only and point at Obsidian instead.
    const blockKeys = Array.isArray(note.blockKeys) ? note.blockKeys : [];
    const synBlocked = blockKeys.includes('synopsis');
    const statusBlocked = blockKeys.includes('status');
    if (synBlocked) {
      syn.value = '';
      syn.readOnly = true;
      fieldNote.textContent = 'Multi-line value — edit in Obsidian';
    }

    // Enter never inserts a line break into this single-line-style field;
    // a pasted multi-line value is flattened to one line at paste time.
    syn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) e.preventDefault();
    });
    syn.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData?.getData('text/plain') ?? '')
        .replace(/\s*[\r\n]\s*/g, ' ').trim();
      if (text === '') return;
      const start = syn.selectionStart ?? syn.value.length;
      const end = syn.selectionEnd ?? syn.value.length;
      syn.value = `${syn.value.slice(0, start)}${text}${syn.value.slice(end)}`;
      syn.selectionStart = syn.selectionEnd = start + text.length;
    });

    const labelStatus = document.createElement('label');
    labelStatus.className = 'field-label';
    labelStatus.textContent = 'Status';
    statusInput = document.createElement('input');
    statusInput.className = 'field-input';
    statusInput.type = 'text';
    statusInput.placeholder = 'draft';
    statusInput.value = note.frontmatter.status ?? '';
    if (statusBlocked) {
      statusInput.value = '';
      statusInput.readOnly = true;
      fieldNote.textContent = fieldNote.textContent
        ? `${fieldNote.textContent} Status is also multi-line.`
        : 'Multi-line value — edit in Obsidian';
    }

    fieldRow.append(labelSyn, syn, labelStatus, statusInput);
    if (fieldNote.textContent) fieldRow.append(fieldNote);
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
        setStatus(`${label}: ${note.title} — unsaved changes`);
        // Live preview of today's count — never written anywhere; the
        // persisted count is only recorded by the server on a real save.
        state.liveWordCount = countWords(text);
        clearTimeout(state.sceneRenderTimer);
        state.sceneRenderTimer = setTimeout(renderSceneCount, 200);
        if (state.liveBaseline !== null) {
          state.liveDelta = Math.max(0, countWords(text) - countWords(state.liveBaseline));
          clearTimeout(state.liveRenderTimer);
          state.liveRenderTimer = setTimeout(() => {
            if (!state.dailyEditing) renderDailyGoal();
          }, 200);
        }
      },
      getDictionary: () => state.dictionary,
      isEnabled: () => state.autocorrectEnabled,
    });
    state.editor = editorControls; // after the editor is up
    state.liveBaseline = note.body;
    state.liveDelta = 0;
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
    // Flatten any line break that slipped past the input constraints, and
    // send only fields whose value differs from what was loaded — an
    // unchanged field is never re-serialized server-side.
    const flatSyn = kind === 'scene' ? syn.value.replace(/\s*[\r\n]\s*/g, ' ').trim() || null : null;
    const flatStatus = kind === 'scene' ? statusInput.value.replace(/\s*[\r\n]\s*/g, ' ').trim() || null : null;
    if (kind === 'scene') {
      const loadedSyn = (note.frontmatter.synopsis ?? '').trim() || null;
      const loadedStatus = (note.frontmatter.status ?? '').trim() || null;
      if (flatSyn !== loadedSyn) payload.synopsis = flatSyn;
      if (flatStatus !== loadedStatus) payload.status = flatStatus;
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
      // The save persisted the sent values — move the loaded baseline
      // forward so a later save does not re-send an unchanged field.
      if (kind === 'scene') {
        note.frontmatter.synopsis = flatSyn;
        note.frontmatter.status = flatStatus;
      }
      if (typeof result.wordCount === 'number') state.liveWordCount = result.wordCount;
      clearTimeout(state.liveRenderTimer);
      clearTimeout(state.sceneRenderTimer);
      staleBtn.hidden = true;
      // If another tool rewrote the scenes list (e.g. Longform), stitch this
      // scene back into the manifest and say so — the rail reflects it below.
      if (kind === 'scene') {
        const ensure = await ensureSceneListed(note.title, note.path).catch(() => null);
        if (ensure && ensure.restored) setStatus('Scene list restored to block form');
      }
      // Only clear the dirty flag when the live body still equals what
      // was sent — text typed during the save is unsaved and must stay dirty.
      if (editorControls.getValue() === body) {
        state.dirty = false;
        state.liveBaseline = body;
        state.liveDelta = 0;
      } else {
        setStatus('Saved — newer edits are unsaved.');
      }
      // Refresh the project model so the corkboard stays in sync.
      const requested = state.projectPath;
      const fresh = await getProject().catch(() => null);
      if (fresh && requested === state.projectPath) state.project = fresh;
      renderBinder();
      renderCorkboard();
      renderSceneCount();
      renderWordTarget();  // a successful save may have moved the total
      renderDailyGoal();  // a successful save may have moved today's count
    } catch (err) {
      showNotice(`Save failed: ${err.message}`, 'error');
      setStatus('Save failed.');
    } finally {
      saveBtn.disabled = false;
      saving = false;
    }
  }

  state.saveFn = doSave;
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
    state.liveWordCount = fresh.wordCount;
    clearTimeout(state.sceneRenderTimer);
    renderSceneCount();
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

// ---------- Compile (+ export) ----------

// Download filename: `<title> — manuscript.md`, sanitized to safe ASCII when the
// title isn't already (same sanitize-title spirit as server/project.js, but
// frontend-side only).
function manuscriptFilename(title) {
  const base = String(title || '').trim() || 'manuscript';
  if (!/[\\/:*?"<>|\x00-\x1f]/.test(base)) return `${base} — manuscript.md`;
  const ascii = base
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim() || 'manuscript';
  return `${ascii} - manuscript.md`;
}

function downloadMarkdown(markdown, title) {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = manuscriptFilename(title);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function renderCompile() {
  const el = $('#view-compile');
  el.innerHTML = '';

  // Export bar — above the manuscript, same .btn idiom as the rest of the app.
  const bar = document.createElement('div');
  bar.className = 'export-bar';
  const printBtn = document.createElement('button');
  printBtn.type = 'button';
  printBtn.className = 'btn primary';
  printBtn.textContent = 'Print / PDF';
  printBtn.addEventListener('click', () => window.print());
  const downloadBtn = document.createElement('button');
  downloadBtn.type = 'button';
  downloadBtn.className = 'btn';
  downloadBtn.textContent = 'Download Markdown';
  downloadBtn.disabled = true;
  bar.append(printBtn, downloadBtn);
  el.append(bar);

  const card = document.createElement('div');
  card.className = 'manuscript';
  card.innerHTML = '<div class="empty-state">Compiling…</div>';
  el.append(card);

  try {
    const { markdown } = await getManuscript();
    card.innerHTML = renderMarkdown(markdown);
    downloadBtn.disabled = false;
    downloadBtn.addEventListener('click', () => {
      downloadMarkdown(markdown, state.project?.name ?? document.querySelector('.binder-title')?.textContent?.trim());
    });
  } catch (err) {
    card.innerHTML = '';
    card.append(emptyState(`Could not compile: ${err.message}`));
  }
}

// ---------- Snapshots ----------

function fmtSnapshotTime(iso) {
  if (!iso) return 'unknown time';
  const d = new Date(iso);
  if (isNaN(d)) return String(iso);
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function renderSnapshotsPanel() {
  const root = document.getElementById('panel-snapshots');
  if (!root) return;
  root.innerHTML = '';

  const section = document.createElement('section');
  section.className = 'panel-section';
  const heading = document.createElement('h2');
  heading.className = 'panel-heading';
  heading.textContent = 'Snapshots';
  section.append(heading);

  // Create affordance / inline prompt.
  if (state.snapshotOpen) {
    const prompt = document.createElement('div');
    prompt.className = 'panel-footer';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'add-input';
    input.maxLength = 200;
    input.placeholder = 'Note (optional)';
    input.setAttribute('aria-label', 'Snapshot note (optional)');
    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'btn small';
    create.textContent = 'Create';
    create.disabled = state.snapshotCreateBusy;
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'btn clean small';
    cancel.textContent = 'Cancel';
    const submit = async () => {
      const note = input.value.trim();
      state.snapshotCreateBusy = true;
      renderSnapshotsPanel();
      try {
        const { ok, data } = await createSnapshot(note || undefined);
        if (ok) {
          state.snapshotOpen = false;
          state.snapshotList = null;
          state.snapshotNotice = { kind: 'info', text: `Snapshot created — ${data.scenes} scenes, ${fmtWords(data.words)}.` };
          setStatus('Snapshot created.');
        } else {
          state.snapshotNotice = { kind: 'error', text: (data && data.message) || 'Snapshot failed.' };
          setStatus('Snapshot failed.');
        }
      } catch (err) {
        state.snapshotNotice = { kind: 'error', text: err.message };
        setStatus('Snapshot failed.');
      } finally {
        state.snapshotCreateBusy = false;
        renderSnapshotsPanel();
      }
    };
    create.addEventListener('click', submit);
    cancel.addEventListener('click', () => { state.snapshotOpen = false; renderSnapshotsPanel(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Escape') { e.stopPropagation(); state.snapshotOpen = false; renderSnapshotsPanel(); }
    });
    prompt.append(input, create, cancel);
    section.append(prompt);
    requestAnimationFrame(() => input.focus());
  } else {
    const row = document.createElement('div');
    row.className = 'panel-footer';
    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'add-btn';
    create.textContent = '+ New snapshot';
    create.addEventListener('click', () => { state.snapshotOpen = true; state.snapshotNotice = null; renderSnapshotsPanel(); });
    row.append(create);
    section.append(row);
  }

  // List (fetched async; re-render the container when it arrives).
  const listWrap = document.createElement('div');
  listWrap.className = 'panel-list';
  listWrap.id = 'panel-snapshots-list';
  section.append(listWrap);

  if (state.snapshotNotice) {
    const notice = document.createElement('div');
    notice.className = `panel-notice ${state.snapshotNotice.kind}`;
    notice.setAttribute('role', state.snapshotNotice.kind === 'error' ? 'alert' : 'status');
    notice.textContent = state.snapshotNotice.text;
    section.append(notice);
  }

  root.append(section);

  // Fetch on each render — a stale list must never pretend to be fresh.
  (async () => {
    let snaps = [];
    try { snaps = await listSnapshots(); } catch { snaps = []; }
    const current = document.getElementById('panel-snapshots-list');
    if (!current) return; // panel re-rendered while we were fetching
    current.innerHTML = '';
    if (snaps.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'panel-empty';
      empty.textContent = 'No snapshots yet.';
      current.append(empty);
      return;
    }
    for (const snap of snaps) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'panel-row snapshot-row';
      const title = document.createElement('span');
      title.className = 'panel-row-title';
      title.textContent = snap.unreadable ? '(unreadable)' : fmtSnapshotTime(snap.createdAt);
      item.append(title);
      const meta = document.createElement('div');
      meta.className = 'panel-empty snapshot-meta';
      const bits = [];
      if (snap.scenes != null) bits.push(`${snap.scenes} scenes`);
      if (snap.words != null) bits.push(fmtWords(snap.words));
      let metaText = bits.join(' · ') || '';
      if (snap.note) metaText += (metaText ? ' · ' : '') + snap.note;
      meta.textContent = metaText;
      item.append(meta);
      item.disabled = Boolean(snap.unreadable);
      item.title = snap.unreadable ? 'Snapshot file could not be parsed' : `Browse snapshot (${snap.path})`;
      item.addEventListener('click', () => openSnapshot(snap.path));
      current.append(item);
    }
  })();
}

async function openSnapshot(relPath) {
  if (!confirmDiscardIfDirty()) return;
  const el = document.getElementById('view-snapshot');
  el.innerHTML = '<div class="empty-state">Loading snapshot…</div>';
  state.snapshotPath = relPath;
  state.notePath = null;
  state.scenePath = null;
  showView('snapshot');
  let data;
  try {
    data = await getSnapshot(relPath);
  } catch (err) {
    el.innerHTML = '';
    state.snapshotPath = null;
    showView('corkboard');
    el.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'empty-state';
    div.textContent = `Could not open snapshot: ${err.message}`;
    // render the honest error into the corkboard view instead of leaving a blank stage
    document.getElementById('view-corkboard').innerHTML = '';
    document.getElementById('view-corkboard').append(div);
    setStatus('Could not open snapshot.');
    return;
  }
  renderSnapshotBrowse(relPath, data);
}

function renderSnapshotBrowse(relPath, data) {
  const el = document.getElementById('view-snapshot');
  el.innerHTML = '';
  const { header, manuscript } = data;

  const wrap = document.createElement('div');
  wrap.className = 'snap-wrap';

  // Toolbar: back + Restore all.
  const toolbar = document.createElement('div');
  toolbar.className = 'snap-toolbar';
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'btn clean small';
  back.textContent = '← Back';
  back.addEventListener('click', () => showView('corkboard'));
  toolbar.append(back);

  const restoreAll = document.createElement('button');
  restoreAll.type = 'button';
  restoreAll.className = 'btn small';
  restoreAll.textContent = 'Restore all';
  restoreAll.disabled = state.restoreBusy;
  restoreAll.addEventListener('click', () => restoreAllScenes(relPath, data));
  toolbar.append(restoreAll);
  wrap.append(toolbar);

  // Header.
  const title = document.createElement('h2');
  title.className = 'editor-title';
  title.textContent = `Snapshot — ${header.createdAt ? fmtSnapshotTime(header.createdAt) : relPath}`;
  wrap.append(title);
  const meta = document.createElement('p');
  meta.className = 'snap-meta-line';
  const bits = [];
  if (header.createdAt) bits.push(fmtSnapshotTime(header.createdAt));
  if (header.scenes != null) bits.push(`${header.scenes} scenes`);
  if (header.words != null) bits.push(fmtWords(header.words));
  if (header.note) bits.push(`Note: ${header.note}`);
  meta.textContent = bits.join(' · ');
  wrap.append(meta);

  // Status notice slot (restore results).
  const noticeSlot = document.createElement('div');
  noticeSlot.className = 'snap-notice-slot';
  wrap.append(noticeSlot);

  // Scene bodies, one block per scene — each with its own restore action.
  const payload = data.scenes || [];
  for (const scene of payload) {
    const block = document.createElement('section');
    block.className = 'snap-scene';

    const head = document.createElement('div');
    head.className = 'snap-scene-head';
    const h3 = document.createElement('h3');
    h3.className = 'snap-scene-title';
    h3.textContent = scene.title;
    const restoreOne = document.createElement('button');
    restoreOne.type = 'button';
    restoreOne.className = 'btn small snap-restore-one';
    restoreOne.textContent = 'Restore this scene';
    restoreOne.disabled = state.restoreBusy;
    restoreOne.addEventListener('click', () => restoreScene(relPath, scene, noticeSlot));
    head.append(h3, restoreOne);

    const body = document.createElement('div');
    body.className = 'snap-body';
    body.innerHTML = renderMarkdown(scene.body || '');

    block.append(head, body);
    wrap.append(block);
  }

  el.append(wrap);
}

// The browse view renders each scene as its own block so every scene gets
// its own restore action. The markdown renderer is the same one the
// compile view uses.

async function snapshotRestoreNotice(slot, kind, text) {
  slot.innerHTML = '';
  const notice = document.createElement('div');
  notice.className = `notice ${kind}`;
  notice.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  notice.textContent = text;
  slot.append(notice);
}

async function restoreScene(relPath, scene, noticeSlot) {
  if (state.restoreBusy) return;
  const expected = state.project?.scenes?.find((sc) => sc.path === scene.path)?.mtimeMs;
  if (expected == null) {
    await snapshotRestoreNotice(noticeSlot, 'error', `"${scene.title}" is not loaded in the current project view — reload before restoring.`);
    return;
  }
  const ok = window.confirm(`Restore "${scene.title}" from this snapshot?\n\nThis overwrites the current file on disk.`);
  if (!ok) return;
  await runRestore(relPath, { sceneMtimes: { [scene.path]: expected }, scenes: [scene.path] }, noticeSlot, `"${scene.title}"`);
}

async function restoreAllScenes(relPath, data) {
  if (state.restoreBusy) return;
  const scenes = data.scenes || [];
  const ok = window.confirm(`Restore all ${scenes.length} scenes from this snapshot?\n\nThis overwrites the current files on disk.`);
  if (!ok) return;
  const sceneMtimes = {};
  for (const scene of scenes) {
    const found = state.project?.scenes?.find((sc) => sc.path === scene.path)?.mtimeMs;
    if (found == null) {
      await snapshotRestoreNotice(document.querySelector('.snap-notice-slot'), 'error', `Scene "${scene.title}" is not loaded in the current project view — reload before restoring.`);
      return;
    }
    sceneMtimes[scene.path] = found;
  }
  await runRestore(relPath, { sceneMtimes, scenes: undefined }, document.querySelector('.snap-notice-slot'), 'all');
}

async function runRestore(relPath, { sceneMtimes, scenes }, noticeSlot, label) {
  if (state.dirty) {
    await snapshotRestoreNotice(noticeSlot, 'error', 'Discard unsaved changes first — snapshots capture the last saved manuscript.');
    return;
  }
  state.restoreBusy = true;
  const result = await restoreSnapshot(relPath, sceneMtimes, scenes);
  state.restoreBusy = false;
  // Re-render the toolbar buttons (disabled state) without losing DOM position.
  const allBtn = document.querySelector('.snap-toolbar .btn:last-child');
  if (allBtn) allBtn.disabled = false;
  const oneBtns = document.querySelectorAll('.snap-restore-one');
  for (const b of oneBtns) b.disabled = false;

  if (result.ok) {
    const warning = result.data?.warning;
    const note = warning ? ` — ${warning}` : '';
    await snapshotRestoreNotice(noticeSlot, warning ? 'error' : 'info', `Restored: ${result.data.restored.join(', ') || label}${note}`);
    setStatus(`Restored ${label === 'all' ? 'all scenes' : label}.`);
    await refreshProject();
  } else {
    const msg = (result.data?.message) || `Restore failed (${result.status ?? 'error'}).`;
    await snapshotRestoreNotice(noticeSlot, 'error', msg);
    setStatus('Restore refused.');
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
    const requested = state.projectPath;
    // Refresh the model first so the mtime guard uses the current manifest
    // mtime — a stale one (e.g. Obsidian rewrote the manifest) would otherwise
    // refuse the delete and leave the item "deleted" in the user's mind.
    const fresh = await getProject().catch(() => null);
    if (requested !== state.projectPath) {
      // The project was closed/reopened mid-delete — abort with B's state intact.
      setStatus('Project changed — remove aborted.');
      state.removing = null;
      renderBinder();
      return;
    }
    if (fresh) state.project = fresh;
    let result = await deleteItem(path, isScene ? state.project.manifestMtimeMs : undefined);
    // The manifest can still change in the window between the refresh and the
    // delete — refresh once and retry before giving up.
    if (!result.ok && isScene && result.data && result.data.reason === 'stale-mtime') {
      const fresher = await getProject().catch(() => null);
      if (requested !== state.projectPath) {
        setStatus('Project changed — remove aborted.');
        state.removing = null;
        renderBinder();
        return;
      }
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

// ── Shortcuts overlay ──
// A passive, read-only listing of the studio shortcuts — a display, not an
// interactive surface (no arrow keys, no focus trap). `?` opens it; Escape,
// `?`, or a backdrop click close it. Built once and toggled, like the menus.

let overlayEl = null;

function openOverlay() {
  if (state.overlayOpen) return;
  closeMenu();    // menus own their capture-phase Escape; don't leave one under the overlay
  closeItemMenu();
  if (!overlayEl) {
    overlayEl = document.createElement('div');
    overlayEl.className = 'shortcuts-overlay';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-modal', 'true');
    overlayEl.setAttribute('aria-label', 'Keyboard shortcuts');
    const card = document.createElement('div');
    card.className = 'shortcuts-card';
    const title = document.createElement('h2');
    title.className = 'shortcuts-title';
    title.textContent = 'Keyboard shortcuts';
    card.append(title);
    const list = document.createElement('dl');
    list.className = 'shortcuts-list';
    const rows = [
      ['Alt + 1 / 2 / 3', 'Corkboard / Editor / Compile'],
      ['Cmd / Ctrl + S', 'Save the open editor'],
      ['Escape', 'Close picker/prompt — otherwise back to Corkboard'],
      ['?', 'Close this overlay'],
    ];
    for (const [key, action] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = key;
      const dd = document.createElement('dd');
      dd.textContent = action;
      list.append(dt, dd);
    }
    card.append(list);
    const note = document.createElement('p');
    note.className = 'shortcuts-note';
    note.textContent = 'In the editor: Cmd/Ctrl + Z to undo · Cmd/Ctrl + Y to redo.';
    card.append(note);
    overlayEl.append(card);
    overlayEl.addEventListener('click', (e) => { if (e.target === overlayEl) closeOverlay(); });
    document.body.append(overlayEl);
    overlayEl.hidden = true;
  }
  overlayEl.hidden = false;
  state.overlayOpen = true;
}

function closeOverlay() {
  if (!state.overlayOpen) return;
  if (overlayEl) overlayEl.hidden = true;
  state.overlayOpen = false;
}

// ── beforeunload: guard unsaved editor text against accidental refresh/tab close ──
window.addEventListener('beforeunload', (e) => {
  if (!state.dirty) return;
  e.preventDefault();
  e.returnValue = '';
});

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

// ---- Projects (open / close / create) ----
const PROJECT_STORAGE_KEY = 'story-studio.project';
const RECENT_KEY = 'story-studio.recents';
const RECENT_MAX = 5;

function loadRecents() {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; }
}
function recordRecent(path, title) {
  try {
    const list = loadRecents().filter((p) => p.path !== path);
    list.unshift({ path, title: title || path.split(/[\\/]/).pop() || path });
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch { /* storage unavailable — ignore */ }
}

function loadStoredProject() {
  try { return JSON.parse(localStorage.getItem(PROJECT_STORAGE_KEY) || 'null'); } catch { return null; }
}
function storeProject(path, title) {
  localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify({ path, title }));
}
function clearStoredProject() {
  localStorage.removeItem(PROJECT_STORAGE_KEY);
}

async function currentDefaultLocation() {
  try {
    const cfg = await getConfig();
    return cfg.defaultLocation;
  } catch {
    return state.pickerDir || null;
  }
}

/** Refresh the browsed directory listing and re-render the picker. */
async function refreshPicker() {
  if (state.pickerLoading) return;
  if (!state.pickerDir) {
    const def = await currentDefaultLocation();
    state.pickerDir = def || null;
  }
  if (!state.pickerDir) return;
  state.pickerLoading = true;
  state.pickerError = null;
  renderProjectsView();
  try {
    const res = await browseDirectories(state.pickerDir);
    if (!res.ok) {
      state.pickerError = { text: res.error };
      state.pickerProjects = [];
      state.pickerParent = null;
    } else {
      state.pickerParent = res.parent;
      const entries = await Promise.all(res.entries.map(async (e) => {
        const probe = await openProject(e.path);
        return { ...e, isProject: probe.ok, title: probe.ok ? probe.title : null };
      }));
      state.pickerProjects = entries;
    }
  } finally {
    state.pickerLoading = false;
    renderProjectsView();
  }
}

function renderPickerHeader() {
  return `
    <div class="project-picker-header">
      <h1>Choose a project</h1>
      <p>Open an existing writing project, or create a new one in this location.</p>
    </div>`;
}

function renderProjectsView() {
  const el = document.getElementById('view-projects');
  if (!el) return;
  el.innerHTML = '';
  el.appendChild((() => {
    const wrap = document.createElement('div');
    wrap.innerHTML = renderPickerHeader();
    return wrap.firstElementChild;
  })());

  if (!state.pickerDir) {
    const err = document.createElement('div');
    err.className = 'picker-error';
    err.textContent = 'The server could not report a default location. Set VAULT on the server and reload.';
    el.appendChild(err);
    return;
  }

  // create section
  const create = document.createElement('section');
  create.className = 'picker-section';
  const ch2 = document.createElement('h2');
  ch2.textContent = 'Create a new project here';
  create.appendChild(ch2);

  if (!state.createForm.open) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'create-btn ghost';
    btn.textContent = '+ New project';
    btn.dataset.action = 'new-project';
    create.appendChild(btn);
  } else {
    const form = document.createElement('form');
    form.className = 'picker-form';
    form.dataset.action = 'create-form';
    const field = document.createElement('label');
    field.className = 'field';
    const label = document.createElement('span');
    label.textContent = 'Title';
    label.style.display = 'block';
    label.style.fontSize = '12px';
    label.style.color = 'var(--muted)';
    label.style.marginBottom = '5px';
    const input = document.createElement('input');
    input.type = 'text';
    input.name = 'title';
    input.value = state.createForm.title;
    input.placeholder = 'My new project';
    input.maxLength = 80;
    input.required = true;
    input.autocomplete = 'off';
    input.addEventListener('input', (e) => { state.createForm.title = e.target.value; });
    field.append(label, input);
    form.appendChild(field);
    if (state.createForm.error) {
      const err = document.createElement('div');
      err.className = 'picker-error';
      err.textContent = state.createForm.error;
      form.appendChild(err);
    }
    const actions = document.createElement('div');
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'create-btn';
    submit.textContent = state.createForm.busy ? 'Creating…' : 'Create project';
    submit.disabled = state.createForm.busy;
    actions.appendChild(submit);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'create-btn ghost';
    cancel.textContent = 'Cancel';
    cancel.dataset.action = 'cancel-create';
    actions.appendChild(cancel);
    form.appendChild(actions);
    create.appendChild(form);
  }
  el.appendChild(create);

  // recent projects section (localStorage)
  const recents = loadRecents();
  if (recents.length) {
    const rs = document.createElement('section');
    rs.className = 'picker-section';
    const rh2 = document.createElement('h2');
    rh2.textContent = 'Recent projects';
    rs.appendChild(rh2);
    const rlist = document.createElement('ul');
    rlist.className = 'picker-projects';
    for (const recent of recents) {
      const li = document.createElement('li');
      li.className = 'project-row';
      const meta = document.createElement('div');
      meta.className = 'project-row-meta';
      const name = document.createElement('div');
      name.className = 'project-row-name';
      name.textContent = recent.title;
      meta.appendChild(name);
      const pathEl = document.createElement('div');
      pathEl.className = 'project-row-path';
      pathEl.textContent = recent.path;
      meta.appendChild(pathEl);
      li.appendChild(meta);
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'open-btn';
      open.textContent = state.projectPath === recent.path ? 'Current' : 'Open';
      open.disabled = state.projectPath === recent.path;
      open.dataset.action = 'open';
      open.dataset.path = recent.path;
      li.appendChild(open);
      rlist.appendChild(li);
    }
    rs.appendChild(rlist);
    el.appendChild(rs);
  }

  // nav: current dir + parent button
  const nav = document.createElement('div');
  nav.className = 'picker-dir-nav';
  const up = document.createElement('button');
  up.type = 'button';
  up.textContent = '↑ Up one level';
  up.dataset.action = 'up';
  up.disabled = state.pickerLoading || !state.pickerParent;
  nav.append(up);
  const cur = document.createElement('span');
  cur.className = 'picker-fs-path';
  cur.textContent = state.pickerDir;
  nav.append(cur);
  el.appendChild(nav);

  if (state.pickerError) {
    const err = document.createElement('div');
    err.className = 'picker-error';
    err.textContent = state.pickerError.text;
    el.appendChild(err);
  }

  const section = document.createElement('section');
  section.className = 'picker-section';
  const h2 = document.createElement('h2');
  h2.textContent = `Projects in ${state.pickerDir}`;
  section.appendChild(h2);

  if (state.pickerLoading && state.pickerProjects.length === 0) {
    const loading = document.createElement('div');
    loading.className = 'picker-loading';
    loading.textContent = 'Loading…';
    section.appendChild(loading);
  } else if (state.pickerProjects.length === 0 && !state.pickerError) {
    const empty = document.createElement('div');
    empty.className = 'picker-loading';
    empty.textContent = 'No folders here.';
    section.appendChild(empty);
  } else {
    const list = document.createElement('ul');
    list.className = 'picker-projects';
    for (const entry of state.pickerProjects) {
      const li = document.createElement('li');
      li.className = 'project-row';
      const meta = document.createElement('div');
      meta.className = 'project-row-meta';
      const name = document.createElement('div');
      name.className = 'project-row-name';
      name.textContent = entry.isProject && entry.title ? entry.title : entry.name;
      meta.appendChild(name);
      const pathEl = document.createElement('div');
      pathEl.className = 'project-row-path';
      pathEl.textContent = entry.path;
      meta.appendChild(pathEl);
      const badge = document.createElement('div');
      badge.className = 'project-row-badge';
      badge.textContent = entry.isProject ? `Readable project — ${entry.name}` : 'Not a project (no longform manifest)';
      meta.appendChild(badge);
      li.appendChild(meta);
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'open-btn';
      open.textContent = 'Open';
      open.disabled = !entry.isProject;
      open.dataset.action = 'open';
      open.dataset.path = entry.path;
      li.appendChild(open);
      list.appendChild(li);
    }
    section.appendChild(list);
  }
  el.appendChild(section);

}

async function openProjectByPath(path) {
  const r = await openProject(path);
  if (!r.ok) {
    state.pickerError = { text: r.error };
    renderProjectsView();
    return false;
  }
  // Nothing is committed until the project actually loads — a post-open failure
  // reverts the picker state instead of stranding the user on a blank view.
  // The previous project's per-project state is dropped first.
  resetProjectState();
  setProjectPath(r.dir);
  state.projectPath = r.dir;
  state.projectTitle = r.title;
  document.title = `Story Studio — ${r.title}`;
  try {
    await refreshProject();
  } catch (err) {
    setProjectPath(null);
    resetProjectState();
    document.title = 'Story Studio';
    showView('projects');
    state.pickerError = { text: `Could not open ${r.title}: ${String(err?.message || err)}` };
    renderProjectsView();
    return false;
  }
  storeProject(r.dir, r.title);
  recordRecent(r.dir, r.title);
  showView('corkboard');
  return true;
}

function closeProject() {
  if (state.view === 'editor' && !confirmDiscardIfDirty()) return;
  destroyEditor();
  setProjectPath(null);
  clearStoredProject();
  resetProjectState();
  state.pickerDir = null;
  state.pickerProjects = [];
  state.createForm = { title: '', open: false, error: null, busy: false };
  document.title = 'Story Studio';
  showView('projects');
}

async function createProjectFromPicker() {
  const title = state.createForm.title.trim();
  if (!title) {
    state.createForm.error = 'A title is required.';
    renderProjectsView();
    return;
  }
  state.createForm.busy = true;
  renderProjectsView();
  const r = await createProject(title, state.pickerDir);
  state.createForm.busy = false;
  if (r.ok) {
    state.createForm = { title: '', open: false, error: null, busy: false };
    await openProjectByPath(r.dir);
    return;
  }
  state.createForm.error = r.message || 'Unable to create the project.';
  renderProjectsView();
}

function wirePickerEvents() {
  const el = document.getElementById('view-projects');
  if (!el) return;
  el.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'up') {
      if (!state.pickerParent) return;
      state.pickerDir = state.pickerParent;
      refreshPicker();
      return;
    }
    if (action === 'open') { openProjectByPath(target.dataset.path); return; }
    if (action === 'new-project') { state.createForm.open = true; state.createForm.error = null; renderProjectsView(); return; }
    if (action === 'cancel-create') { state.createForm.open = false; state.createForm.error = null; renderProjectsView(); return; }
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.dataset.action === 'create-form') createProjectFromPicker();
  });
}

// ---------- Init ----------

function goToView(view) {
  if (!state.projectPath) return; // picker mode: no project to view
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
  // Alt+1/2/3 switch views; Escape returns to the corkboard; ? opens the
  // shortcuts overlay; Cmd/Ctrl+S saves. Guard rules:
  // - INPUT/TEXTAREA/SELECT own their keys (fields: Escape/`?` must not
  //   fire, and save must not fire from a field); .cm-content is editable
  //   for those too — but the editor is the one surface where save must work.
  // - while the overlay is open, it owns all keys: Escape or ? closes it.
  const tag = document.activeElement && document.activeElement.tagName;
  const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    || (document.activeElement && document.activeElement.closest && document.activeElement.closest('.cm-content'));
  const inFieldOnly = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  const mod = e.metaKey || e.ctrlKey;

  if (state.overlayOpen) {
    if (e.key === 'Escape' || e.key === '?') { closeOverlay(); e.preventDefault(); }
    return;
  }

  // Save (editor view, non-field focus — the editor surface included).
  // Outside the editor the browser's default save-page behavior is still
  // prevented — this key is ours; it is a no-op, not a trap.
  if (mod && (e.key === 's' || e.key === 'S')) {
    e.preventDefault();
    if (state.view === 'editor' && !inFieldOnly) { state.saveFn?.(); }
    return;
  }

  // Alt+1/2/3 switch views; Escape returns to the corkboard.
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.key === '1') { goToView('corkboard'); return; }
    if (e.key === '2') { goToView('editor'); return; }
    else if (e.key === '3') { goToView('compile'); return; }
  }

  // ? opens the shortcuts overlay (not while typing in a field/editor).
  if ((e.key === '?' || (e.key === '/' && e.shiftKey)) && !inField) {
    openOverlay();
    e.preventDefault();
    return;
  }

  if (e.key === 'Escape' && !inField) {
    if (state.panelPickerOpen) { state.panelPickerOpen = false; renderPanel(); return; }
    if (state.addPrompt) { cancelAdd(state.addPrompt); return; }
    if (state.view !== 'corkboard') goToView('corkboard');
  }
});

window.addEventListener('resize', () => { /* unsaved input survives; nothing to reset */ });

async function boot() {
  state.dictionary = loadDictionary();
  showBuildChip().catch(() => { /* non-fatal */ });
  document.getElementById('import-dictionary')?.addEventListener('click', importFromVault);
  wirePickerEvents();
  document.getElementById('close-project')?.addEventListener('click', closeProject);
  renderDictionary(); // dictionary rail does not depend on the project model

  const hashRoute = parseHash();
  const stored = loadStoredProject();
  let projectOpened = false;
  if (stored && stored.path) {
    try {
      const probe = await openProject(stored.path);
      if (probe.ok) {
        setProjectPath(probe.dir);
        state.projectPath = probe.dir;
        state.projectTitle = probe.title;
        storeProject(probe.dir, probe.title);
        recordRecent(probe.dir, probe.title);
        projectOpened = true;
      } else {
        clearStoredProject();
        state.pickerError = { text: `Stored project refused: ${probe.error}` };
      }
    } catch { /* fall through to the picker */ }
  }

  if (!projectOpened || hashRoute.view === 'projects') {
    document.title = 'Story Studio';
    showView('projects');
    return;
  }

  document.title = `Story Studio — ${state.projectTitle}`;
  try {
    const requested = state.projectPath;
    const freshBoot = await getProject();
    if (requested !== state.projectPath) return; // project closed under us
    state.project = freshBoot;
    renderBinder();
    renderCorkboard();
    renderPanel();
    renderWordTarget();
    renderDailyGoal();
    renderSnapshotsPanel();
    setStatus('Ready.');
    restoreFromHash();  // reload restores the page: corkboard, editor item, note, compile
  } catch (err) {
    setStatus(`Failed to load project: ${err.message}`);
  }
}

boot();

// Read-only debug handle for browser QA. Not part of the app contract.
window.__studio = { state: () => state };
