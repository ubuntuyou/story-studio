/**
 * app.js — UI state and rendering for the Story Studio.
 *
 * Views: corkboard (default), editor (kind-aware per section), compile, note
 * (read-only, opened from wikilinks). The binder sidebar is always visible:
 * per-section add affordances, right-click remove menu, empty states.
 * Nothing here talks to the filesystem; everything goes through api.js.
 */
import { deriveContinuityIndex } from './continuity.js';
import { deriveGrowth } from './growth.js';
import { getProject, getNote, saveNote, getManuscript, getReport, createItem, deleteItem, setSceneCharacters, reorderScenes, setWordTarget, setDailyTarget, createSnapshot, listSnapshots, getSnapshot, restoreSnapshot, diffSnapshot, setProjectPath, getConfig, getVersion, openProject, browseDirectories, createProject, ensureSceneListed, getDictionary, putDictionary } from './api.js';
import { getTimeline, putTimeline } from './api.js';
import { mountTimeline, seedTimeline } from './timeline.js';
import { normalizeEntry, seedEntries, fold } from './dictionary.js';
import { renderMarkdown } from './markdown.js';
import { startDirCandidates, pathSegments, sortPickerEntries, filterPickerEntries } from './picker.js';
import { attachFieldAutocorrect } from './field-autocorrect.js';
import { isWrapped } from './format.js';
import { splitManuscriptByScenes, assignBeats } from './reading.js';
import { parseTheme, serializeTheme, resolveTheme, isValidTheme, DEFAULT_THEME } from './theme.js';
import { createEditorSession } from './session.js';
import { statusKind, statusLabel, statusChoices } from './status.js';

const state = {
  // Session-level keys (not per-project): view, autocorrectEnabled, overlayOpen,
  // pickerDir, pickerProjects, pickerError, pickerLoading, createForm, pickerParent
  view: 'corkboard',
  autocorrectEnabled: true,  // session-scoped toolbar toggle (D10) — not persisted
  overlayOpen: false,       // is the shortcuts overlay open?
  theme: { ...DEFAULT_THEME }, // session-level; persisted to localStorage (TICKET-corkboard-themes)
  settingsOpen: false,      // is the settings menu open?
  growthOpen: false,        // is the word-growth popover open?
  growthSeq: 0,              // fetch-sequencing guard for the growth popover
  diffOpen: false,         // is the snapshot-diff modal open?
  panelTab: 'metrics',     // right-panel tab (session-level; not reset with the project)
  compileMode: 'compilation',  // compile view mode: 'compilation' | 'reading' (session-level)
  pickerDir: null,          // directory currently browsed in the picker
  pickerProjects: [],       // [{ name, path, isProject }] of the browsed dir
  pickerError: null,        // { text } inline picker error (null = none)
  pickerLoading: false,
  createForm: { title: '', open: false, error: null, busy: false, preset: '' },  // new-project form
  pickerParent: null,      // parent dir of the browsed dir (from the server)
  pickerFilter: '',        // listing filter text (session-level, not persisted)
  // per-project keys — resetProjectState() must assign each of these:
  project: null,
  projectPath: null,        // absolute path of the open project (null = picker)
  projectTitle: null,       // project title as the server reported it
  scenePath: null,   // path of the section open in the editor (any kind)
  notePath: null,
  editor: null,
  openNote: null,          // the note object for the open editor (null = no editor)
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
  timelineItems: null,      // per-project timeline layer (null = not loaded yet → seed on mount)
  timelineActs: null,       // per-project act breaks (null = not loaded yet → seed on mount)
  timelineMtimeMs: null,    // sidecar mtime the client last saw (null = no file on disk)
  timelineZoom: 1,          // kept across view switches within a project (reset on close)
  timelinePan: { x: 0, y: 0 },
  dictionary: [],           // entries [{ typed, spelling }] — per-project Studio/dictionary.json
  dictAddOpen: false,       // is the + Add prompt open?
  dictError: null,          // inline error message in the dictionary section
  dictSaveChain: Promise.resolve(), // serializes sidecar saves (per project)
  dictMtimeMs: null,        // sidecar mtime the client last saw (null = no file on disk)
};

const DICT_STORAGE_KEY = 'story-studio.dictionary';
const THEME_STORAGE_KEY = 'story-studio.theme';

const SECTION_LABEL = { scene: 'Scene', plot: 'Plot', character: 'Character' };

const $ = (sel) => document.querySelector(sel);

/** Dictionary autocorrect for a plain field; the same entries and toggle as the editor. */
const autocorrectField = (field) => attachFieldAutocorrect(field, {
  getDictionary: () => state.dictionary,
  isEnabled: () => state.autocorrectEnabled,
});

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
  renderGrowthPill();
  if (state.growthOpen) renderGrowthPopover();
  if (state.view === 'compile') renderCompile();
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

function setPanelTab(name) {
  state.panelTab = name;
  for (const t of ['metrics', 'characters']) {
    const btn = document.getElementById(`panel-tab-${t}`);
    const panel = document.getElementById(`panel-panel-${t}`);
    const on = t === name;
    if (btn) {
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    }
    if (panel) panel.hidden = !on;
  }
}

function wirePanelTabs() {
  const tablist = document.querySelector('.panel-tabs');
  if (!tablist) return;
  for (const name of ['metrics', 'characters']) {
    const btn = document.getElementById(`panel-tab-${name}`);
    btn?.addEventListener('click', () => setPanelTab(name));
  }
  tablist.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const order = ['metrics', 'characters'];
    const idx = order.indexOf(state.panelTab);
    const next = order[(idx + (e.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length];
    setPanelTab(next);
    document.getElementById(`panel-tab-${next}`)?.focus();
  });
}

function renderPanel() {
  const root = document.getElementById('panel-sections');
  if (!root) return;
  renderSceneCount();
  root.innerHTML = '';
  const finish = () => renderContinuityIndex(root);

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
    finish();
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
    finish();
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
    note.textContent = 'The characters: block in this scene cannot be edited as-is. Fix the scene file in a text editor to add or remove characters.';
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
  finish();
}

/** The global continuity index (Characters tab): one row per character note,
 *  derived fresh from state.project on every render — never cached. */
function renderContinuityIndex(root) {
  const section = document.createElement('section');
  section.className = 'panel-section continuity-section';
  const heading = document.createElement('h2');
  heading.className = 'panel-heading';
  heading.textContent = 'Character continuity';
  section.append(heading);

  const rows = deriveContinuityIndex(state.project);
  if (rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'panel-empty';
    empty.textContent = 'No character notes yet.';
    section.append(empty);
  } else {
    const list = document.createElement('div');
    list.className = 'continuity-list';
    for (const row of rows) list.append(buildContinuityRow(row));
    section.append(list);
  }
  root.append(section);
}

function buildContinuityRow(row) {
  const el = document.createElement('div');
  el.className = 'continuity-row';

  const head = document.createElement('div');
  head.className = 'continuity-head';
  const name = document.createElement('button');
  name.type = 'button';
  name.className = 'continuity-name';
  name.textContent = row.title;
  name.title = `Open ${row.title}`;
  name.addEventListener('click', () => openNote(row.path));
  const count = document.createElement('span');
  count.className = 'continuity-count';
  count.textContent = `${row.sceneCount} / ${row.totalScenes} scenes`;
  head.append(name, count);
  el.append(head);

  if (row.sceneCount > 0) {
    const chips = document.createElement('div');
    chips.className = 'continuity-chips';
    for (const scene of row.scenesUsed) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'scene-chip';
      chip.textContent = scene.title;
      chip.title = scene.missing ? `${scene.title} (missing on disk)` : scene.title;
      chip.addEventListener('click', () => openItem(scene.path));
      chips.append(chip);
    }
    el.append(chips);
  } else {
    const note = document.createElement('p');
    note.className = 'continuity-note';
    note.textContent = 'Not listed in any scene';
    el.append(note);
  }
  return el;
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
  if (state.openNote && state.openNote.path === scene.path && result.data?.mtimeMs !== undefined) {
    state.openNote.mtimeMs = result.data.mtimeMs; // editor must save against the new mtime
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
  if (state.openNote && state.openNote.path === scene.path && result.data?.mtimeMs !== undefined) {
    state.openNote.mtimeMs = result.data.mtimeMs; // editor must save against the new mtime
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
  hasTarget, target, unsetText, unsetAction, countValue, countText, countTitle,
  barAriaLabel, barTitleSuffix, barAriaExtra, inputAriaLabel, btnTitleSet, btnTitleUnset,
  onOpen, onCancel, onCommit, onDraftInput, onNoticeReload,
}) {
  const root = document.getElementById(containerId);
  if (!root) return;
  root.innerHTML = '';

  const section = document.createElement('section');
  section.className = 'goal-section';

  // One row: label left, "count of target" right. The target (or its input
  // while editing) is the edit control. Without a target a second row offers
  // to set one.
  const row = document.createElement('div');
  row.className = 'goal-label-row';
  const title = document.createElement('span');
  title.className = 'goal-title';
  title.textContent = label;
  const count = document.createElement('span');
  count.className = 'goal-count';
  count.title = countTitle;
  count.textContent = countText;
  row.append(title, count);
  section.append(row);

  let control;
  if (editing) {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.max = '1000000';
    input.step = '1';
    input.className = 'goal-input';
    input.setAttribute('aria-label', inputAriaLabel);
    input.placeholder = 'Words';
    input.value = draft ?? '';
    input.disabled = busy;
    input.addEventListener('input', () => { onDraftInput(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); onCommit(input.value); }
      else if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
    });
    requestAnimationFrame(() => { input.focus(); input.select(); });
    control = input;
  } else {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'goal-target' + (hasTarget ? '' : ' is-unset') + (busy ? ' is-busy' : '');
    btn.textContent = hasTarget ? target.toLocaleString('en-US') : unsetAction;
    btn.title = hasTarget ? btnTitleSet : btnTitleUnset;
    btn.setAttribute('aria-label', btn.title);
    btn.disabled = busy;
    btn.addEventListener('click', onOpen);
    control = btn;
  }

  if (hasTarget || editing) {
    count.append(' of ', control);
  } else {
    const unset = document.createElement('div');
    unset.className = 'goal-label-row';
    const none = document.createElement('span');
    none.className = 'goal-none';
    none.textContent = unsetText;
    unset.append(none, control);
    section.append(unset);
  }

  if (hasTarget) {
    const pct = Math.min(100, Math.round((countValue / target) * 100));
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
    section.append(bar);
  }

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
      unsaved: editorSession.isDirty(),
    };
  }
  const scene = activeScene();
  if (scene) {
    return { label: 'Scene', title: scene.title, count: scene.wordCount ?? 0, unsaved: false };
  }
  return null;
}

// A read-only statistic, styled like the goal sections: one row, label left and
// count right. The Save button carries the unsaved state.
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
    // Still re-render the synopsis panel: leaving a scene must not leave
    // the previous scene's synopsis lingering in the Metrics panel.
    renderSynopsisPanel();
    return;
  }

  const line1 = document.createElement('div');
  line1.className = 'goal-label-row';
  const label = document.createElement('span');
  label.className = 'goal-title';
  label.textContent = `This ${stat.label.toLowerCase()}`;
  line1.append(label);
  const value = document.createElement('span');
  value.className = 'goal-count';
  value.title = stat.title;
  value.textContent = stat.count.toLocaleString('en-US');
  line1.append(value);
  section.append(line1);

  root.append(section);
  renderSynopsisPanel();
}

// Synopsis, editable, in the free space under the other Metrics sections —
// the panel is its editing surface; the editor proper carries no synopsis
// field. While a scene is open in the editor, edits here mark the editor
// dirty and Save reads this input (currentSynopsisValue). Outside the
// editor it shows the active scene's saved synopsis and is read-only
// (there is no save path from the panel). Re-renders are context-keyed:
// same scene keeps the existing input (never rebuilt under a focused
// field), only syncing its value when it is not focused.
let synopsisPanelKey = null;
let synopsisPanelInput = null;

function currentSynopsisValue() {
  // Only trust the panel input when it was built for the currently open
  // note — during a scene switch the input may still belong to the
  // previous scene until renderSynopsisPanel rebuilds it.
  if (synopsisPanelInput
      && synopsisPanelInput.dataset.notePath === state.openNote?.path
      && document.getElementById('panel-synopsis')?.contains(synopsisPanelInput)) {
    return synopsisPanelInput.value;
  }
  return state.openNote?.frontmatter.synopsis ?? '';
}

function renderSynopsisPanel() {
  const root = document.getElementById('panel-synopsis');
  if (!root) return;
  const inEditor = state.view === 'editor' && kindFromPath(state.scenePath) === 'scene' && state.openNote;
  const scene = inEditor ? null : activeScene();
  // Key on the note that owns the value (openNote.path), NOT scenePath:
  // showView re-renders the panel during a scene switch while openNote
  // still holds the previous scene. Keying on scenePath rebuilt the input
  // with the old note's synopsis under the new scene's key, and the real
  // load then early-returned on that key — the panel looked global.
  const key = inEditor ? `editor:${state.openNote.path}` : scene ? `scene:${scene.path}` : 'none';
  const blocked = inEditor && Array.isArray(state.openNote.blockKeys) && state.openNote.blockKeys.includes('synopsis');
  const value = inEditor ? (state.openNote.frontmatter.synopsis ?? '') : (scene?.synopsis ?? '');

  // Same context, input still mounted: keep it as-is. While the editor
  // is open the input owns the value (unsaved edits included) — syncing
  // from the loaded baseline here would clobber them on every body-edit
  // renderSceneCount. Fresh loads, scene switches, and stale reloads
  // rebuild via a key change or set the input directly.
  if (synopsisPanelKey === key && synopsisPanelInput && root.contains(synopsisPanelInput)) return;

  synopsisPanelKey = key;
  synopsisPanelInput = null;
  root.innerHTML = '';
  const section = document.createElement('section');
  section.className = 'goal-section synopsis-panel';
  const heading = document.createElement('div');
  heading.className = 'goal-label-row';
  const label = document.createElement('span');
  label.className = 'goal-title';
  label.textContent = 'Synopsis';
  heading.append(label);
  section.append(heading);

  if (!inEditor && !scene) {
    const empty = document.createElement('p');
    empty.className = 'panel-empty';
    empty.textContent = 'Open a scene to see its synopsis.';
    section.append(empty);
  } else {
    // A textarea that flexes to fill the remaining Metrics panel height
    // (CSS), so a long synopsis is readable and editable at a glance.
    // Still a single-line frontmatter scalar: Enter is prevented and
    // pasted line breaks are flattened, as before.
    const input = document.createElement('textarea');
    input.className = 'field-input synopsis-input';
    input.placeholder = 'No synopsis yet.';
    input.setAttribute('aria-label', 'Synopsis');
    input.value = value;
    if (inEditor) input.dataset.notePath = state.openNote.path;
    input.readOnly = !inEditor || blocked;
    if (blocked) input.title = 'Multi-line value — edit the file in a text editor';
    if (inEditor && !blocked) {
      const autocorrect = autocorrectField(input);
      input.addEventListener('input', () => { editorSession.markDirty(); });
      // Single-line frontmatter scalar: Enter never breaks the line, and
      // a pasted multi-line value is flattened to one line at paste time.
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) e.preventDefault();
      });
      input.addEventListener('paste', (e) => {
        e.preventDefault();
        const text = autocorrect.correct((e.clipboardData?.getData('text/plain') ?? '')
          .replace(/\s*[\r\n]\s*/g, ' ').trim());
        if (text === '') return;
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? input.value.length;
        input.value = `${input.value.slice(0, start)}${text}${input.value.slice(end)}`;
        editorSession.markDirty();
        input.selectionStart = input.selectionEnd = start + text.length;
      });
    }
    section.append(input);
    synopsisPanelInput = input;
    if (blocked) {
      const note = document.createElement('p');
      note.className = 'panel-empty';
      note.textContent = 'Multi-line synopsis — edit the file in a text editor.';
      section.append(note);
    }
  }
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
    label: 'Book',
    unsetText: 'No book target',
    unsetAction: 'Set target',
    editing: state.targetEditing,
    busy: state.targetBusy,
    draft: state.targetDraft,
    notice: state.targetNotice,
    error: state.targetError,
    hasTarget,
    target,
    countValue: total,
    countText: total.toLocaleString('en-US'),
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
    if (result.data?.changed === false) setStatus('Word target unchanged.');
    else setStatus(target === null ? 'Word target cleared.' : `Word target set — ${fmtWords(target)}.`);
  } catch (err) {
    state.targetError = err.message || 'Could not update the word target.';
  } finally {
    state.targetBusy = false;
    renderWordTarget();
  }
}

// ---------- Word growth (topbar pill + popover) ----------------------------------

/* Compact word label for the pill — "48,230 / 80k" style. The full figures
 * live in the popover headline and the title attribute. */
function fmtCompactWords(n) {
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  return n.toLocaleString('en-US');
}

function fmtGrowthAxisTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// ---------- Themes (TICKET-corkboard-themes) ----------
let themeMediaQuery = null;

function systemDark() {
  return Boolean(themeMediaQuery && themeMediaQuery.matches);
}

function applyTheme() {
  const resolved = resolveTheme(state.theme, systemDark());
  document.documentElement.dataset.themeStyle = resolved.style;
  document.documentElement.dataset.themeMode = resolved.resolved;
  for (const swatch of document.querySelectorAll('.theme-swatch')) swatch.dataset.themeMode = resolved.resolved;
  syncSettingsMenu();
}

function loadTheme() {
  let stored = null;
  try { stored = localStorage.getItem(THEME_STORAGE_KEY); } catch { /* storage unavailable — defaults */ }
  state.theme = parseTheme(stored);
  applyTheme();
}

function saveTheme() {
  try { localStorage.setItem(THEME_STORAGE_KEY, serializeTheme(state.theme)); } catch { /* storage unavailable — in-memory only */ }
}

function setTheme(patch) {
  state.theme = { ...state.theme, ...patch };
  if (!isValidTheme(state.theme)) state.theme = { ...DEFAULT_THEME };
  saveTheme();
  applyTheme();
}

function syncSettingsMenu() {
  for (const btn of document.querySelectorAll('button[data-theme-style]')) {
    const on = btn.dataset.themeStyle === state.theme.style;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-checked', String(on));
  }
  for (const btn of document.querySelectorAll('button[data-theme-mode]')) {
    const on = btn.dataset.themeMode === state.theme.mode;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-checked', String(on));
  }
}

function closeSettingsMenu({ restoreFocus = false } = {}) {
  if (!state.settingsOpen) return;
  state.settingsOpen = false;
  const menu = document.getElementById('settings-menu');
  if (menu) menu.hidden = true;
  const btn = document.getElementById('settings-btn');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  if (restoreFocus && btn) btn.focus();
}

function openSettingsMenu() {
  closeGrowthPopover();
  state.settingsOpen = true;
  const menu = document.getElementById('settings-menu');
  if (menu) menu.hidden = false;
  const btn = document.getElementById('settings-btn');
  if (btn) btn.setAttribute('aria-expanded', 'true');
  syncSettingsMenu();
}

function wireSettingsMenu() {
  const btn = document.getElementById('settings-btn');
  const menu = document.getElementById('settings-menu');
  if (!btn || !menu) return;
  btn.addEventListener('click', () => { state.settingsOpen ? closeSettingsMenu() : openSettingsMenu(); });
  menu.addEventListener('click', (e) => {
    const target = e.target.closest('button[data-theme-style], button[data-theme-mode]');
    if (!target) return;
    if (target.dataset.themeStyle) setTheme({ style: target.dataset.themeStyle });
    else if (target.dataset.themeMode) setTheme({ mode: target.dataset.themeMode });
  });
  menu.addEventListener('keydown', (e) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
    const current = e.target.closest('button[data-theme-style], button[data-theme-mode]');
    if (!current) return;
    e.preventDefault();
    const group = current.parentElement.querySelectorAll('button[data-theme-style], button[data-theme-mode]');
    const idx = [...group].indexOf(current);
    const delta = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
    const next = group[(idx + delta + group.length) % group.length];
    next.focus();
    if (next.dataset.themeStyle) setTheme({ style: next.dataset.themeStyle });
    else if (next.dataset.themeMode) setTheme({ mode: next.dataset.themeMode });
  });
}

function closeGrowthPopover({ restoreFocus = false } = {}) {
  state.growthOpen = false;
  state.growthSeq++; // invalidate any in-flight snapshot fetch
  const pop = document.getElementById('growth-popover');
  if (pop) { pop.hidden = true; pop.innerHTML = ''; }
  const pill = document.getElementById('growth-pill');
  if (pill) pill.setAttribute('aria-expanded', 'false');
  if (restoreFocus && pill) pill.focus();
}

function openGrowthPopover() {
  const pop = document.getElementById('growth-popover');
  if (!pop) return;
  state.growthOpen = true;
  pop.hidden = false;
  renderGrowthPill();
  renderGrowthPopover();
}

function renderGrowthPill() {
  const pill = document.getElementById('growth-pill');
  if (!pill) return;
  const open = Boolean(state.projectPath && state.project);
  if (!open) {
    pill.hidden = true;
    closeGrowthPopover();
    return;
  }
  const g = deriveGrowth(state.project, null);
  pill.hidden = false;
  pill.setAttribute('aria-expanded', String(state.growthOpen));
  pill.title = g.hasTarget ? `Total vs target — ${fmtWords(g.total)} of ${fmtWords(g.target)}` : `Total words — ${fmtWords(g.total)}`;
  pill.textContent = g.hasTarget ? `${fmtCompactWords(g.total)} / ${fmtCompactWords(g.target)}` : fmtCompactWords(g.total);
}

/* Pure numbers → a compact SVG strip chart: snapshot points left→right by
 * createdAt (no calendar bucketing), the current total appended as the final
 * highlighted point, and a dashed target line when a target is set. */
function growthChartSvg(gm) {
  const W = 264, H = 68, PAD = 8;
  const vals = [...gm.points.map((p) => p.words), gm.total];
  const n = vals.length;
  const maxV = Math.max(gm.target ?? 0, ...vals, 1);
  const xs = vals.map((_, i) => PAD + (n === 1 ? (W - 2 * PAD) / 2 : i * ((W - 2 * PAD) / (n - 1))));
  const y = (v) => H - PAD - (v / maxV) * (H - 2 * PAD);
  const pts = xs.map((x, i) => `${x.toFixed(1)},${y(vals[i]).toFixed(1)}`).join(' ');
  const area = `M${xs[0].toFixed(1)},${y(vals[0]).toFixed(1)} `
    + xs.slice(1).map((x, i) => `L${x.toFixed(1)},${y(vals[i + 1]).toFixed(1)}`).join(' ')
    + ` L${xs[n - 1].toFixed(1)},${(H - PAD).toFixed(1)} L${xs[0].toFixed(1)},${(H - PAD).toFixed(1)} Z`;
  const dots = xs.slice(0, n - 1).map((x, i) => `<circle cx="${x.toFixed(1)}" cy="${y(vals[i]).toFixed(1)}" r="2.5" class="growth-dot"/>`).join('');
  const curX = xs[n - 1], curY = y(gm.total);
  const targetLine = gm.hasTarget ? `<line x1="${PAD}" x2="${W - PAD}" y1="${y(gm.target).toFixed(1)}" y2="${y(gm.target).toFixed(1)}" class="growth-target-line"/>` : '';
  return `<svg viewBox="0 0 ${W} ${H}" class="growth-chart-svg" aria-hidden="true" focusable="false">
  <line x1="${PAD}" x2="${W - PAD}" y1="${(H - PAD).toFixed(1)}" y2="${(H - PAD).toFixed(1)}" class="growth-baseline"/>
  ${targetLine}
  <path d="${area}" class="growth-area"/>
  <polyline points="${pts}" class="growth-line"/>
  ${dots}
  <circle cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="4" class="growth-dot-current"/>
</svg>`;
}

async function renderGrowthPopover() {
  const pop = document.getElementById('growth-popover');
  const seq = ++state.growthSeq;
  if (!pop || !state.growthOpen) return;
  pop.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'growth-head';
  const title = document.createElement('span');
  title.className = 'growth-title';
  title.textContent = 'Progress';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'growth-close';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Close progress');
  closeBtn.addEventListener('click', (e) => { e.stopPropagation(); closeGrowthPopover({ restoreFocus: true }); });
  head.append(title, closeBtn);
  pop.append(head);

  const g0 = deriveGrowth(state.project, null);

  const headline = document.createElement('div');
  headline.className = 'growth-headline';
  headline.textContent = g0.hasTarget
    ? `${g0.total.toLocaleString('en-US')} of ${g0.target.toLocaleString('en-US')} words`
    : `${g0.total.toLocaleString('en-US')} words`;
  pop.append(headline);

  if (g0.hasTarget) {
    const bar = document.createElement('div');
    bar.className = 'progress growth-fill';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(g0.target));
    bar.setAttribute('aria-valuenow', String(g0.total));
    const fill = document.createElement('div');
    fill.className = 'progress-fill';
    fill.style.width = `${Math.round(g0.fillPct * 100)}%`;
    bar.append(fill);
    pop.append(bar);
  }

  const chartHost = document.createElement('div');
  chartHost.className = 'growth-chart';
  pop.append(chartHost);

  const axisRow = document.createElement('div');
  axisRow.className = 'growth-axis';
  pop.append(axisRow);

  const sr = document.createElement('p');
  sr.className = 'sr-only growth-sr';
  sr.textContent = g0.hasTarget ? `${g0.total.toLocaleString('en-US')} of ${g0.target.toLocaleString('en-US')} words` : `${g0.total.toLocaleString('en-US')} words`;
  pop.append(sr);

  const foot = document.createElement('p');
  foot.className = 'growth-foot';
  foot.textContent = 'Writes made outside the studio are invisible — only Studio snapshots and your current total.';
  pop.append(foot);

  // Fresh snapshot list every open/refresh — no client cache.
  let snaps = [];
  try { snaps = await listSnapshots(); } catch { snaps = []; }
  if (seq !== state.growthSeq || !state.growthOpen) return; // superseded
  const gm = deriveGrowth(state.project, snaps);

  chartHost.innerHTML = '';
  if (!gm.hasSnapshots) {
    const empty = document.createElement('p');
    empty.className = 'growth-empty';
    empty.textContent = 'No snapshot yet — save one (Snapshots panel) to see the arc.';
    chartHost.append(empty);
    axisRow.textContent = '';
  } else {
    chartHost.innerHTML = growthChartSvg(gm);
    axisRow.innerHTML = '';
    const first = document.createElement('span');
    first.textContent = fmtGrowthAxisTime(gm.points[0].createdAt);
    const now = document.createElement('span');
    now.textContent = 'now';
    axisRow.append(first, now);
  }
  if (gm.skipped > 0) {
    const skipped = document.createElement('p');
    skipped.className = 'growth-skipped';
    skipped.textContent = `${gm.skipped} snapshot file${gm.skipped === 1 ? '' : 's'} unreadable / skipped.`;
    pop.append(skipped);
  }
  sr.textContent = g0.hasTarget && gm.hasSnapshots
    ? `${gm.total.toLocaleString('en-US')} of ${gm.target.toLocaleString('en-US')} words across ${gm.points.length} snapshot${gm.points.length === 1 ? '' : 's'}.`
    : g0.hasTarget
      ? `${gm.total.toLocaleString('en-US')} of ${gm.target.toLocaleString('en-US')} words; no snapshot yet.`
      : gm.hasSnapshots
        ? `${gm.total.toLocaleString('en-US')} words across ${gm.points.length} snapshot${gm.points.length === 1 ? '' : 's'}.`
        : `${gm.total.toLocaleString('en-US')} words; no snapshot yet.`;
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
    label: 'Today',
    unsetText: 'No daily goal',
    unsetAction: 'Set goal',
    editing: state.dailyEditing,
    busy: state.dailyBusy,
    draft: state.dailyDraft,
    notice: state.dailyNotice,
    error: state.dailyError,
    hasTarget,
    target,
    countValue: dayCount,
    countText: liveDelta > 0
      ? `${tracked.toLocaleString('en-US')} + ${liveDelta.toLocaleString('en-US')}`
      : dayCount.toLocaleString('en-US'),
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
    if (result.data?.changed === false) setStatus('Daily goal unchanged.');
    else setStatus(target === null ? 'Daily goal cleared.' : `Daily goal set — ${fmtWords(target)}.`);
  } catch (err) {
    state.dailyError = err.message || 'Could not update the daily goal.';
  } finally {
    state.dailyBusy = false;
    renderDailyGoal();
  }
}

// ---------- Binder rendering ----------

const PLUS_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg>';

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

function railAddButton(section) {
  return document.querySelector(`.rail-add[data-add="${section}"]`);
}

function wireRailAdd() {
  for (const section of ['scene', 'character']) {
    railAddButton(section).addEventListener('click', () => {
      if (!state.project) return;
      const other = state.addPrompt;
      state.addPrompt = section;
      state.addError = null;
      if (section === 'character') document.querySelector('.binder-chars').open = true;
      if (other && other !== section) renderAddSlot(other);
      renderAddSlot(section);
    });
  }
  railAddButton('plot').addEventListener('click', () => { if (state.project) submitPlotAdd(); });
  railAddButton('dictionary').addEventListener('click', () => {
    state.dictAddOpen = true;
    state.dictError = null;
    renderDictAddSlot();
  });
}

function renderAddSlot(section) {
  const slot = document.getElementById(`add-${section}`);
  if (!slot) return;
  slot.innerHTML = '';
  // The heading's plus button opens the prompt; the plot has one only when
  // the plot note is absent.
  const addBtn = railAddButton(section);
  addBtn.hidden = section === 'plot' ? Boolean(state.project.plot) : state.addPrompt === section;
  if (section !== 'plot' && state.addPrompt === section) slot.append(buildAddPrompt(section));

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

// ---------- Scene status (cards, editor header) ----------

const svgIcon = (body, size) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const STATUS_ICON = {
  done: svgIcon('<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M7.5 12.5l3 3 6-6.5" stroke="var(--surface)"/>', 14),
  wip: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" stroke="none"/>', 14),
  other: svgIcon('<circle cx="12" cy="12" r="9"/>', 14),
};
const CARET_ICON = svgIcon('<path d="M6 9l6 6 6-6"/>', 14).replace('<svg ', '<svg class="status-caret" ');
const GRIP_ICON = svgIcon('<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></g>', 16);

function setStatusIcon(el, raw) {
  const kind = statusKind(raw);
  el.classList.toggle('is-done', kind === 'done');
  el.classList.toggle('is-wip', kind === 'wip');
  el.querySelector('svg')?.remove();
  el.insertAdjacentHTML('afterbegin', STATUS_ICON[kind]);
}

function statusBadge(raw) {
  const el = document.createElement('span');
  el.className = 'scene-status';
  el.append(statusLabel(raw));
  setStatusIcon(el, raw);
  return el;
}

/* The editor's status menu. `value` reads and writes the raw frontmatter
 * string. "Custom…" swaps the menu for a text field; Escape restores it. */
function buildStatusControl({ value, onChange }) {
  const el = document.createElement('div');
  el.className = 'status-control';
  let current = value;
  const set = (next) => {
    if (next === current) return;
    current = next;
    onChange();
  };

  function showMenu({ focus = false } = {}) {
    const pick = document.createElement('span');
    pick.className = 'scene-status status-pick';
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Status');
    select.title = 'Status';
    for (const c of statusChoices(current)) select.add(new Option(c.label, c.value));
    const custom = new Option('Custom…', '');
    select.add(custom);
    select.value = current;
    select.addEventListener('change', () => {
      if (select.selectedOptions[0] === custom) { showField(); return; }
      set(select.value);
      setStatusIcon(pick, current);
    });
    pick.append(select);
    setStatusIcon(pick, current);
    pick.insertAdjacentHTML('beforeend', CARET_ICON);
    el.replaceChildren(pick);
    if (focus) select.focus();
  }

  function showField() {
    const before = current;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'field-input status-input';
    input.placeholder = 'Custom status';
    input.setAttribute('aria-label', 'Custom status');
    input.value = current;
    // Each keystroke updates the value, so Cmd+S saves what is on screen.
    input.addEventListener('input', () => { set(input.value); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); showMenu({ focus: true }); }
      else if (e.key === 'Escape') { e.stopPropagation(); set(before); showMenu({ focus: true }); }
    });
    input.addEventListener('blur', () => { if (el.contains(input)) showMenu(); });
    el.replaceChildren(input);
    input.focus();
    input.select();
  }

  showMenu();
  return {
    el,
    get value() { return current; },
    set value(next) { current = next; showMenu(); },
  };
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

  for (const [index, scene] of state.project.scenes.entries()) {
    const card = document.createElement('article');
    card.className = 'card';
    if (scene.missing) card.classList.add('is-missing');

    const grip = document.createElement('button');
    grip.type = 'button';
    grip.className = 'card-grip';
    grip.innerHTML = GRIP_ICON;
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

    const num = document.createElement('span');
    num.className = 'card-num';
    num.textContent = String(index + 1);

    const title = document.createElement('h2');
    // The whole card opens the scene. The title is a button for keyboard users.
    const open = document.createElement('button');
    open.className = 'card-title';
    open.type = 'button';
    open.textContent = scene.title;
    title.append(open);

    const body = document.createElement('p');
    body.className = 'card-body';
    body.textContent = scene.synopsis || scene.excerpt || 'No synopsis or excerpt yet.';

    const foot = document.createElement('div');
    foot.className = 'card-foot';
    const words = document.createElement('span');
    words.textContent = fmtWords(scene.wordCount);
    foot.append(statusBadge(scene.status), words);
    if (scene.missing) {
      const missing = document.createElement('span');
      missing.className = 'card-missing';
      missing.textContent = 'Missing';
      foot.append(missing);
    }

    // Not on the drag handle, and not after selecting text.
    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-grip')) return;
      if (!e.target.closest('.card-title') && String(window.getSelection())) return;
      openItem(scene.path);
    });

    card.append(grip, num, title, body, foot);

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
  if (v === 'timeline') return '#/timeline';
  if (v === 'snapshot') return state.snapshotPath ? `#/snapshot/${encodeURIComponent(state.snapshotPath)}` : '#/corkboard';
  return '#/corkboard';
}

function parseHash() {
  const raw = String(location.hash || '').replace(/^#/, '');
  const m = raw.match(/^\/?([a-z]+)(?:\/(.*))?$/);
  if (!m) return { view: 'corkboard', path: null };
  const view = m[1];
  if (view !== 'corkboard' && view !== 'editor' && view !== 'note' && view !== 'compile' && view !== 'snapshot' && view !== 'timeline' && view !== 'projects') {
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
      // corkboard, compile, timeline, note-without-path (meaningless) → render the target view.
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
    closeGrowthPopover();
    renderGrowthPill();
    for (const id of ['view-corkboard', 'view-editor', 'view-compile', 'view-note', 'view-snapshot', 'view-timeline']) {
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
  document.getElementById('view-timeline').hidden = view !== 'timeline';
  document.getElementById('view-projects').hidden = true;
  if (view !== 'editor') destroyEditor();
  if (view === 'timeline') mountTimelineView();
  else destroyTimelineInstance();
  renderBinder(); // keep the rail highlight in sync (the editor is untouched)
  if (view === 'compile') renderCompile();
  renderPanel();
  renderDailyGoal(); // a view switch may have killed an unsaved preview
  renderSnapshotsPanel();
  setRoute();
}

// ---- Timeline view ----
let timelineInstance = null;
let timelineMountId = 0;
let timelineReady = null; // Promise resolved with the fresh-GET swap (or null)

function destroyTimelineInstance() {
  if (timelineInstance) {
    try { timelineInstance.destroy(); } catch {}
    timelineInstance = null;
  }
}

function missingTitlesFor(project) {
  return new Set((project && project.scenes || [])
    .filter((s) => s.missing).map((s) => String(s.title).toLowerCase()));
}

function timelineScenePathFor(title) {
  const q = String(title).trim().toLowerCase();
  const sc = (state.project && state.project.scenes || [])
    .find((s) => String(s.title).toLowerCase() === q);
  return sc ? sc.path : null;
}

function mountTimelineView() {
  const view = document.getElementById('view-timeline');
  if (!view) return;
  destroyTimelineInstance();
  view.innerHTML = '';
  timelineMountId += 1;
  const myId = timelineMountId;
  timelineReady = null;

  // Provisional in-memory seed keeps the canvas visible instantly; the GET
  // below replaces it when the sidecar resolves.
  if (state.timelineItems === null) {
    const seeded = seedTimeline(state.project?.scenes || []);
    state.timelineItems = seeded.items;
    state.timelineActs = seeded.acts;
  }

  const instance = mountTimeline(view, {
    missingTitles: missingTitlesFor(state.project),
    items: state.timelineItems.map((i) => ({ ...i })),
    acts: state.timelineActs ? [...state.timelineActs] : [],
    sceneMeta: timelineSceneMeta(state.project),
    panelRoot: document.getElementById('panel'),
    zoom: state.timelineZoom ?? 1,
    pan: state.timelinePan ? { ...state.timelinePan } : { x: 0, y: 0 },
    onPanZoom: ({ zoom, pan }) => { state.timelineZoom = zoom; state.timelinePan = pan; },
    onCommit: timelineCommit,
    onAddScene: timelineAddScene,
    existingSceneTitles: (state.project ? state.project.scenes : []).map((s) => s.title),
    onOpenScene: (path) => openItem(path),
    onNoteField: autocorrectField,
    scenePathFor: timelineScenePathFor,
    setStatus,
    onReload: () => mountTimelineView(),
  });
  timelineInstance = instance;

  timelineReady = (async () => {
    try {
      const payload = await getTimeline();
      if (myId !== timelineMountId) return; // stale mount
      const hasFile = payload.mtimeMs !== null || (payload.items && payload.items.length > 0);
      state.timelineMtimeMs = payload.mtimeMs ?? null;
      if (hasFile) {
        state.timelineItems = payload.items || [];
        state.timelineActs = payload.acts ?? [];
        instance.setItems(state.timelineItems, state.timelineActs);
      }
      // else: no sidecar yet — keep the provisional seed.
    } catch (err) {
      if (myId !== timelineMountId) return;
      // Non-fatal: keep the provisional seed; commits will report their own errors.
      state.timelineMtimeMs = null;
    }
  })();
}

function timelineSceneMeta(project) {
  const meta = {};
  for (const scene of project?.scenes || []) {
    meta[String(scene.title).toLowerCase()] = {
      wordCount: scene.wordCount ?? 0,
      status: scene.status ?? null,
      excerpt: scene.excerpt ?? '',
      synopsis: scene.synopsis ?? null,
      mtimeMs: scene.mtimeMs ?? null,
      missing: !!scene.missing,
      characters: (scene.characters || []).map((c) => (typeof c === 'string' ? c : c.title)).filter(Boolean),
    };
  }
  return meta;
}

async function timelineCommit(items, acts = []) {
  const requested = state.projectPath;
  if (timelineReady) await timelineReady;
  // The project switched while the GET was in flight — the mtime and items
  // belong to the old project, so do not PUT them into the new one.
  if (requested !== state.projectPath) return { ok: false, reason: 'project-changed' };
  const result = await putTimeline({ items, acts }, state.timelineMtimeMs ?? null);
  if (result.ok && requested === state.projectPath) {
    state.timelineItems = items.map((i) => ({ ...i }));
    state.timelineActs = [...(result.data?.acts ?? acts)];
    state.timelineMtimeMs = result.data?.mtimeMs ?? state.timelineMtimeMs;
  }
  return result;
}

async function timelineAddScene(title) {
  try {
    const result = await createItem('scene', title);
    if (result.ok) {
      await refreshProject();
      setStatus(`Scene added — ${result.data.title}.`);
      return result;
    }
    return { ok: false, message: result.message || 'The scene could not be added.' };
  } catch (err) {
    return { ok: false, message: err && err.message ? err.message : 'The scene could not be added.' };
  }
}

// The editor session (web/session.js) owns the dirty flag, the instance
// token, the save-settle rule, and the leave guard. This is the single
// window.confirm adapter; currentEditorInstance tracks the live editor so
// confirmRemove can discard only through a current instance.
const editorSession = createEditorSession({ confirm: (t) => window.confirm(t), onDirtyChange: () => syncSaveButton?.() });
// Set while an editor is open: repaints its Save button from the session.
let syncSaveButton = null;
// Read-only bridge for the desktop shell: on window close it reads this
// getter to decide whether to ask Stay/Leave. No mutation site — it always
// reflects the session's dirty flag.
Object.defineProperty(window, '__storyStudioDirty', {
  configurable: true,
  get: () => editorSession.isDirty(),
});
let currentEditorInstance = null;

function confirmDiscardIfDirty() {
  const wasDirty = editorSession.isDirty();
  const ok = editorSession.requestLeave('You have unsaved changes in the editor. Discard them and leave?');
  if (ok && wasDirty) setStatus('Ready.');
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
  syncSaveButton = null;
  editorSession.close();
  currentEditorInstance = null;
  if (state.editor) {
    try { state.editor.destroy(); } catch {}
    state.editor = null;
  }
  state.saveFn = null;
  state.openNote = null;
  // The cached synopsis input belongs to the destroyed editor's note;
  // drop it so the next render rebuilds for the new scene instead of
  // trusting a stale key.
  synopsisPanelKey = null;
  synopsisPanelInput = null;
  // Unsaved-edit preview dies with the editor.
  state.liveBaseline = null;
  state.liveDelta = 0;
  state.openItem = null;
  state.liveWordCount = null;
  clearTimeout(state.liveRenderTimer);
  clearTimeout(state.sceneRenderTimer);
}

// Reset every per-project key in state. This is the single reset path for
// per-project UI: it destroys the editor, the timeline instance, and both
// popovers itself (each destroy is a no-op when nothing is alive, so a
// caller that already destroyed the editor is safe), and bumps
// timelineMountId so a pending timeline GET from the old project is stale
// when it resolves. Session-level keys (view, picker state, overlayOpen)
// are intentionally untouched.
function resetProjectState() {
  destroyEditor();
  destroyTimelineInstance();
  closeMenu();
  closeItemMenu();
  timelineMountId += 1;
  timelineReady = null;
  state.project = null;
  state.projectPath = null;
  state.projectTitle = null;
  state.scenePath = null;
  state.notePath = null;
  state.editor = null;
  state.openNote = null;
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
  state.timelineItems = null;
  state.timelineActs = null;
  state.timelineMtimeMs = null;
  state.timelineZoom = 1;
  state.timelinePan = { x: 0, y: 0 };
  state.dictionary = [];
  state.dictAddOpen = false;
  state.dictError = null;
  state.dictMtimeMs = null;
  state.dictSaveChain = Promise.resolve();
  state.growthOpen = false;
  state.growthSeq++;
}

async function renderEditor(path) {
  destroyEditor();
  const instance = editorSession.open();
  currentEditorInstance = instance;
  const el = $('#view-editor');
  el.innerHTML = '';

  let note;
  try {
    note = await getNote(path);
  } catch (err) {
    el.innerHTML = `<div class="empty-state">${escapeHtml(String(err))}</div>`;
    return;
  }
  if (!instance.isCurrent()) return; // superseded by a newer render

  const kind = kindFromPath(path) || 'scene';
  const label = SECTION_LABEL[kind] || 'Note';
  state.openItem = { label, title: note.title };
  state.openNote = note;
  state.liveWordCount = note.wordCount;
  setStatus(`${label}: ${note.title}`);
  renderSceneCount();

  const shell = document.createElement('div');
  shell.className = 'editor-shell';

  const header = document.createElement('div');
  header.className = 'editor-header';
  const title = document.createElement('h2');
  title.className = 'editor-title';
  title.textContent = note.title;
  const actions = document.createElement('div');
  actions.className = 'editor-actions';
  header.append(title, actions);
  shell.append(header);

  let statusInput = null;
  if (kind === 'scene') {
    // Status sits beside the scene title in the pinned header. Synopsis
    // lives in the right panel (renderSynopsisPanel) — not above the
    // editor. A block/multi-line status cannot be edited through this
    // single-line field, so it shows read-only with a note.
    const blockKeys = Array.isArray(note.blockKeys) ? note.blockKeys : [];
    const statusBlocked = blockKeys.includes('status');
    if (statusBlocked) {
      const input = document.createElement('input');
      input.className = 'field-input status-input';
      input.type = 'text';
      input.readOnly = true;
      input.title = 'Multi-line value — edit the file in a text editor';
      input.setAttribute('aria-label', 'Status');
      statusInput = input;
      header.insertBefore(input, actions);
    } else {
      statusInput = buildStatusControl({
        value: note.frontmatter.status ?? '',
        onChange: () => editorSession.markDirty(),
      });
      header.insertBefore(statusInput.el, actions); // beside the title, before the actions
    }
    if (statusBlocked) {
      const noteEl = document.createElement('div');
      noteEl.className = 'field-note';
      noteEl.textContent = 'Multi-line status — edit the file in a text editor';
      shell.append(noteEl);
    }
  }

  const frame = document.createElement('div');
  frame.className = 'editor-frame';

  // Save lives in the pinned header (top right of the center pane). It fills
  // only while there are unsaved edits.
  const saveBtn = document.createElement('button');
  saveBtn.className = 'editor-btn save-btn';
  saveBtn.type = 'button';
  let saving = false;
  syncSaveButton = () => {
    const dirty = editorSession.isDirty();
    saveBtn.classList.toggle('is-dirty', dirty);
    saveBtn.disabled = saving || !dirty;
    saveBtn.textContent = dirty ? 'Save' : 'Saved';
  };
  syncSaveButton();

  const staleBtn = document.createElement('button');
  staleBtn.className = 'btn';
  staleBtn.type = 'button';
  staleBtn.textContent = 'Reload from disk';
  staleBtn.hidden = true;

  // Autocorrect is a labeled toggle beside Save, tinted while on. Session-scoped; the editor
  // reads state.autocorrectEnabled live via isEnabled, so no re-init.
  const autocorrectBtn = document.createElement('button');
  autocorrectBtn.className = 'editor-btn autocorrect-btn';
  autocorrectBtn.type = 'button';
  autocorrectBtn.title = 'Autocorrect typed names → proper spelling';
  autocorrectBtn.setAttribute('aria-pressed', String(state.autocorrectEnabled));
  autocorrectBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><text x="2" y="15.5" font-family="Georgia, serif" font-style="italic" font-size="11" fill="currentColor" stroke="none">a</text><line x1="11" y1="12" x2="17" y2="12"/><polyline points="14.5 9 17.5 12 14.5 15"/><text x="18.5" y="15.5" font-family="Georgia, serif" font-style="italic" font-size="11" fill="currentColor" stroke="none">b</text></svg>Autocorrect';
  autocorrectBtn.addEventListener('click', () => {
    state.autocorrectEnabled = !state.autocorrectEnabled;
    autocorrectBtn.setAttribute('aria-pressed', String(state.autocorrectEnabled));
    setStatus(`Autocorrect ${state.autocorrectEnabled ? 'on' : 'off'}.`);
  });

  // All controls sit in the header so only the writing area scrolls.
  // No word count here — the Metrics panel already shows the scene count.
  actions.append(autocorrectBtn, staleBtn, saveBtn);
  shell.append(frame);
  el.append(shell);

  let editorControls;
  try {
    const { initEditor } = await import('./bundle.js');
    editorControls = initEditor(frame, {
      initialBody: note.body,
      onChange: (text) => {
        editorSession.markDirty();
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
  } catch (err) {
    frame.innerHTML = `<div class="empty-state">Editor failed to load: ${escapeHtml(String(err))}. Run <code>npm run build</code>.</div>`;
    return;
  }
  if (!instance.isCurrent()) { try { editorControls.destroy(); } catch {} return; }

  async function doSave() {
    if (saving) return;
    saving = true;
    syncSaveButton?.();
    // The save ticket is bound to this editor instance. If a newer render
    // supersedes it while an await below is in flight, the save must not
    // touch the session's dirty flag, liveBaseline / liveDelta, or
    // editor-bound UI for the next note — only a status line naming the
    // saved note is safe.
    const body = editorControls.getValue();
    const payload = { body, mtime: note.mtimeMs };
    // Flatten any line break that slipped past the input constraints, and
    // send only fields whose value differs from what was loaded — an
    // unchanged field is never re-serialized server-side.
    const flatSyn = kind === 'scene' ? currentSynopsisValue().replace(/\s*[\r\n]\s*/g, ' ').trim() || null : null;
    const flatStatus = kind === 'scene' ? statusInput.value.replace(/\s*[\r\n]\s*/g, ' ').trim() || null : null;
    const ticket = instance.beginSave({ body, synopsis: flatSyn, status: flatStatus });
    const staleSave = () => !ticket.isCurrent();
    if (kind === 'scene') {
      const loadedSyn = (note.frontmatter.synopsis ?? '').trim() || null;
      const loadedStatus = (note.frontmatter.status ?? '').trim() || null;
      if (flatSyn !== loadedSyn) payload.synopsis = flatSyn;
      if (flatStatus !== loadedStatus) payload.status = flatStatus;
    }

    try {
      const result = await saveNote(path, payload);
      if (staleSave()) { setStatus(`Saved — ${note.title}`); return; }
      if (!result.ok && result.reason === 'stale-mtime') {
        showNotice('The file changed on disk since it was opened. Your edits are not saved.', 'error');
        setStatus('Save refused — the file changed on disk.');
        staleBtn.hidden = false;
        saving = false;
        return;
      }
      if (!result.ok) {
        // Any other failure: nothing was saved. Dirty stays true, the
        // baseline does not move, and the ticket never settles.
        showNotice(result.message || 'The save failed. Your edits are not saved.', 'error');
        setStatus('Save failed — your edits are not saved.');
        saving = false;
        return;
      }
      if (result.data?.changed === false) {
        setStatus('No changes to save.');
      } else {
        setStatus(`Saved — ${fmtWords(result.data?.wordCount)}`);
        if (result.data?.mtimeMs !== undefined) note.mtimeMs = result.data.mtimeMs;
      }
      // The save persisted the sent values — move the loaded baseline
      // forward so a later save does not re-send an unchanged field.
      if (kind === 'scene') {
        note.frontmatter.synopsis = flatSyn;
        note.frontmatter.status = flatStatus;
      }
      if (typeof result.data?.wordCount === 'number') state.liveWordCount = result.data.wordCount;
      clearTimeout(state.liveRenderTimer);
      clearTimeout(state.sceneRenderTimer);
      staleBtn.hidden = true;
      // If another tool rewrote the scenes list (e.g. Longform), stitch this
      // scene back into the manifest and say so — the rail reflects it below.
      if (kind === 'scene') {
        const ensure = await ensureSceneListed(note.title, note.path).catch(() => null);
        if (staleSave()) { setStatus(`Saved — ${note.title}`); return; }
        if (ensure && ensure.data?.restored) setStatus('Scene list restored to block form');
      }
      // Only clear the dirty flag when the live body, synopsis, and status
      // all still equal what was sent — text typed during the save is
      // unsaved and must stay dirty.
      const currentSyn = kind === 'scene' ? currentSynopsisValue().replace(/\s*[\r\n]\s*/g, ' ').trim() || null : null;
      const currentStatus = kind === 'scene' ? statusInput.value.replace(/\s*[\r\n]\s*/g, ' ').trim() || null : null;
      if (ticket.settle({ body: editorControls.getValue(), synopsis: currentSyn, status: currentStatus })) {
        state.liveBaseline = body;
        state.liveDelta = 0;
      } else {
        setStatus('Saved — newer edits are unsaved.');
      }
      // Refresh the project model so the corkboard stays in sync.
      const requested = state.projectPath;
      const fresh = await getProject().catch(() => null);
      if (staleSave()) return;
      if (fresh && requested === state.projectPath) state.project = fresh;
      renderBinder();
      renderCorkboard();
      renderSceneCount();
      renderWordTarget();  // a successful save may have moved the total
      renderDailyGoal();  // a successful save may have moved today's count
    } catch (err) {
      if (staleSave()) { setStatus(`Save failed — ${note.title}`); return; }
      showNotice(`Save failed: ${err.message}`, 'error');
      setStatus('Save failed.');
    } finally {
      saving = false;
      if (!staleSave()) syncSaveButton?.();
    }
  }

  state.saveFn = doSave;
  saveBtn.addEventListener('click', doSave);

  staleBtn.addEventListener('click', async () => {
    const fresh = await getNote(path).catch(() => null);
    if (!fresh) { showNotice('Could not reload the note.', 'error'); return; }
    note = fresh;
    editorControls.setValue(fresh.body);
    if (kind === 'scene' && statusInput) {
      // Synopsis lives in the panel input; set it directly (same context,
      // so renderSynopsisPanel would keep the old value).
      if (synopsisPanelInput) synopsisPanelInput.value = fresh.frontmatter.synopsis ?? '';
      else renderSynopsisPanel();
      statusInput.value = fresh.frontmatter.status ?? '';
    }
    state.liveWordCount = fresh.wordCount;
    clearTimeout(state.sceneRenderTimer);
    renderSceneCount();
    instance.markClean();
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
  bar.append(renderCompileToggle());

  const card = document.createElement('div');

  if (state.compileMode === 'reading') {
    // Display-only reading path: no export buttons, no report.
    el.append(bar);
    card.className = 'manuscript reading-card';
    card.innerHTML = '<div class="empty-state">Reading…</div>';
    el.append(card);
    await renderReadingCard(card);
    return;
  }

  // Icon-only, shaped like the top-bar .view-tab buttons; label/title carry
  // the accessible name (same pattern as the top-bar tabs in index.html).
  const printBtn = document.createElement('button');
  printBtn.type = 'button';
  printBtn.className = 'view-tab';
  printBtn.title = 'Print / PDF';
  printBtn.setAttribute('aria-label', 'Print / PDF');
  printBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>';
  printBtn.addEventListener('click', () => window.print());
  const downloadBtn = document.createElement('button');
  downloadBtn.type = 'button';
  downloadBtn.className = 'view-tab';
  downloadBtn.title = 'Download Markdown';
  downloadBtn.setAttribute('aria-label', 'Download Markdown');
  downloadBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
  downloadBtn.disabled = true;
  const actions = document.createElement('div');
  actions.className = 'export-actions';
  actions.append(printBtn, downloadBtn);
  bar.append(actions);
  el.append(bar);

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

  renderReport(el);
}

/** Compilation | Reading segmented toggle. Session-level mode, default Compilation. */
function renderCompileToggle() {
  const group = document.createElement('div');
  group.className = 'segmented';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Compile view mode');
  for (const mode of ['compilation', 'reading']) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `segmented-btn${state.compileMode === mode ? ' is-active' : ''}`;
    btn.setAttribute('aria-pressed', String(state.compileMode === mode));
    btn.textContent = mode === 'compilation' ? 'Compilation' : 'Reading';
    btn.addEventListener('click', () => {
      state.compileMode = mode;
      renderCompile();
    });
    group.append(btn);
  }
  return group;
}

/**
 * Reading mode — the compiled manuscript with per-scene headers and beat
 * strips, display-only. Fresh fetch per render; never caches.
 */
async function renderReadingCard(card) {
  try {
    const [project, { markdown }, timeline] = await Promise.all([getProject(), getManuscript(), getTimeline()]);
    card.innerHTML = '';
    const scenes = Array.isArray(project?.scenes) ? project.scenes : [];
    if (scenes.length === 0) {
      card.append(emptyState('No scenes yet — nothing to read.'));
      return;
    }
    const bodies = splitManuscriptByScenes(markdown, scenes);
    const items = timeline && Array.isArray(timeline.items) ? timeline.items : [];
    const { perScene, unlocated } = assignBeats(items, scenes);

    scenes.forEach((scene, i) => {
      card.append(buildReadingScene(scene, bodies[i] ?? '', perScene[i] ?? [], i));
    });

    if (unlocated.length > 0) {
      card.append(buildUnlocatedNotes(unlocated));
    }
  } catch (err) {
    card.innerHTML = '';
    card.append(emptyState(`Could not load reading view: ${err.message}`));
  }
}

function buildReadingScene(scene, body, beats, index) {
  const section = document.createElement('section');
  section.className = 'reading-scene' + (index > 0 ? ' reading-scene-break' : '');

  const header = document.createElement('div');
  header.className = 'reading-scene-header';
  const title = document.createElement('span');
  title.className = 'reading-scene-title';
  title.textContent = scene.title;
  const words = document.createElement('span');
  words.className = 'reading-scene-words';
  words.textContent = fmtWords(scene.wordCount ?? 0);
  header.append(title, words);
  section.append(header);

  if (beats.length > 0) {
    const strip = document.createElement('aside');
    strip.className = 'reading-beats';
    strip.setAttribute('aria-label', 'Timeline notes');
    for (const note of beats) {
      const item = document.createElement('div');
      item.className = 'reading-beat-note';
      item.textContent = note.text;
      strip.append(item);
    }
    section.append(strip);
  }

  if (scene.missing) {
    const note = document.createElement('p');
    note.className = 'reading-missing';
    note.textContent = 'Scene file missing — nothing to read here.';
    section.append(note);
  } else if (body) {
    const prose = document.createElement('div');
    prose.className = 'reading-body';
    prose.innerHTML = renderMarkdown(body);
    section.append(prose);
  } else {
    const note = document.createElement('p');
    note.className = 'reading-missing';
    note.textContent = 'Scene has no body yet.';
    section.append(note);
  }
  return section;
}

function buildUnlocatedNotes(notes) {
  const section = document.createElement('section');
  section.className = 'reading-scene reading-unlocated';
  const header = document.createElement('div');
  header.className = 'reading-scene-header';
  const title = document.createElement('span');
  title.className = 'reading-scene-title';
  title.textContent = 'Unlocated notes';
  const words = document.createElement('span');
  words.className = 'reading-scene-words';
  words.textContent = `${notes.length} note${notes.length === 1 ? '' : 's'}`;
  header.append(title, words);
  section.append(header);
  for (const note of notes) {
    const item = document.createElement('div');
    item.className = 'reading-beat-note';
    item.textContent = note.text;
    section.append(item);
  }
  return section;
}

/** The report section hangs off the compile view — fresh fetch per render,
 *  never cached client-side. Zeros are rendered as zeros, never hidden. */
async function renderReport(root) {
  const section = document.createElement('section');
  section.className = 'report';
  section.setAttribute('aria-label', 'Prose report');
  section.innerHTML = '<div class="empty-state">Loading report…</div>';
  root.append(section);
  try {
    const data = await getReport();
    renderReportSection(section, data);
  } catch (err) {
    section.innerHTML = '';
    section.append(emptyState(`Could not load report: ${err.message}`));
  }
}

function renderReportSection(section, data) {
  const book = data?.book ?? {};
  const scenes = Array.isArray(data?.scenes) ? data.scenes : [];
  section.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'report-head';
  const title = document.createElement('h2');
  title.className = 'report-title';
  title.textContent = 'Report';
  const note = document.createElement('span');
  note.className = 'report-note';
  note.textContent = 'Local self-editing numbers — not proofreading';
  head.append(title, note);
  section.append(head);

  const grid = document.createElement('div');
  grid.className = 'report-book';
  const stats = [
    [fmtWords(book.words ?? 0), 'words'],
    [String(book.sentences ?? 0), 'sentences'],
    [`${(book.meanSentenceLen ?? 0).toFixed(1)}`, 'mean words / sentence'],
    [String(book.adverbs ?? 0), 'adverb hits'],
    [String(book.passives ?? 0), 'passive markers'],
    [String(book.justWords ?? 0), 'really / very / just / even'],
    [`${book.present ?? 0}/${book.scenes ?? 0}`, book.missing > 0 ? `scenes (${book.missing} missing)` : 'scenes'],
  ];
  for (const [num, label] of stats) {
    const cell = document.createElement('div');
    cell.className = 'report-stat';
    const n = document.createElement('span');
    n.className = 'report-stat-num';
    n.textContent = num;
    const l = document.createElement('span');
    l.className = 'report-stat-label';
    l.textContent = label;
    cell.append(n, l);
    grid.append(cell);
  }
  section.append(grid);

  if (book.topWords && book.topWords.length > 0) {
    const top = document.createElement('div');
    top.className = 'report-top';
    const h3 = document.createElement('h3');
    h3.className = 'report-subhead';
    h3.textContent = 'Most used words';
    top.append(h3);
    const chips = document.createElement('div');
    chips.className = 'report-chips';
    for (const { word, count } of book.topWords) {
      const chip = document.createElement('span');
      chip.className = 'report-chip';
      chip.textContent = `${word} ×${count}`;
      chips.append(chip);
    }
    top.append(chips);
    section.append(top);
  }

  if (scenes.length === 0) {
    section.append(emptyState('No scenes yet — nothing to report.'));
    return;
  }

  const table = document.createElement('table');
  table.className = 'report-table';
  const thead = document.createElement('thead');
  const tr = document.createElement('tr');
  for (const [label, numeric] of [['Scene', 0], ['Words', 1], ['Sentences', 1], ['Mean', 1], ['Adverbs', 1], ['Passives', 1], ['Just', 1]]) {
    const th = document.createElement('th');
    th.textContent = label;
    if (numeric) th.className = 'num';
    tr.append(th);
  }
  thead.append(tr);
  table.append(thead);
  const tbody = document.createElement('tbody');
  for (const scene of scenes) {
    const row = document.createElement('tr');
    if (scene.missing) row.className = 'missing';
    const titleCell = document.createElement('td');
    titleCell.textContent = scene.missing ? `${scene.title} (missing)` : scene.title;
    row.append(titleCell);
    const values = [
      String(scene.words ?? 0), String(scene.sentences ?? 0),
      `${(scene.meanSentenceLen ?? 0).toFixed(1)}`,
      String(scene.adverbs ?? 0), String(scene.passives ?? 0), String(scene.justWords ?? 0),
    ];
    for (const value of values) {
      const td = document.createElement('td');
      td.className = 'num';
      td.textContent = value;
      row.append(td);
    }
    tbody.append(row);
  }
  table.append(tbody);
  section.append(table);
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
  const requested = state.projectPath;
  const previousList = document.getElementById('panel-snapshots-list');
  root.innerHTML = '';

  const section = document.createElement('section');
  section.className = 'panel-section';
  const heading = document.createElement('h2');
  heading.className = 'panel-heading';
  heading.textContent = 'Snapshots';
  if (!state.snapshotOpen) {
    const create = document.createElement('button');
    create.type = 'button';
    create.className = 'rail-add';
    create.title = 'New snapshot';
    create.setAttribute('aria-label', 'New snapshot');
    create.innerHTML = PLUS_ICON;
    create.addEventListener('click', () => { state.snapshotOpen = true; state.snapshotNotice = null; renderSnapshotsPanel(); });
    heading.append(create);
  }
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
    autocorrectField(input);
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
          renderGrowthPill();
          if (state.growthOpen) renderGrowthPopover();
        } else {
          state.snapshotNotice = { kind: 'error', text: result.message || 'Snapshot failed.' };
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
  }

  // List (fetched async; re-render the container when it arrives).
  const listWrap = document.createElement('div');
  listWrap.className = 'panel-list';
  listWrap.id = 'panel-snapshots-list';
  listWrap.dataset.project = requested ?? '';
  // Keep the rows of the same project until the fetch returns. An empty list
  // collapses the section, and the panel flashes on every scene switch.
  if (previousList?.dataset.project === listWrap.dataset.project) {
    listWrap.append(...previousList.childNodes);
  }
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
    if (requested !== state.projectPath) return; // another project opened during the fetch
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
    const latest = snaps[snaps.length - 1];
    for (const snap of snaps) {
      const item = document.createElement('div');
      item.className = 'panel-row snapshot-row';
      const title = document.createElement('button');
      title.type = 'button';
      title.className = 'panel-row-title';
      title.textContent = snap.unreadable ? '(unreadable)' : fmtSnapshotTime(snap.createdAt);
      title.disabled = Boolean(snap.unreadable);
      title.title = snap.unreadable ? 'Snapshot file could not be parsed' : `Browse snapshot (${snap.path})`;
      title.addEventListener('click', () => openSnapshot(snap.path));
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
      const actions = document.createElement('div');
      actions.className = 'snapshot-actions';
      const compareBtn = document.createElement('button');
      compareBtn.type = 'button';
      compareBtn.className = 'btn clean small';
      compareBtn.textContent = 'Compare';
      compareBtn.disabled = Boolean(snap.unreadable);
      compareBtn.title = 'Compare this snapshot against the current files';
      compareBtn.addEventListener('click', (e) => { e.stopPropagation(); openDiffModal(snap.path, 'current'); });
      actions.append(compareBtn);
      if (latest && latest.path === snap.path) {
        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'btn clean small';
        prevBtn.textContent = 'vs prev';
        prevBtn.disabled = Boolean(snap.unreadable);
        prevBtn.title = 'Diff this snapshot against the previous one';
        prevBtn.addEventListener('click', (e) => { e.stopPropagation(); openDiffModal(snap.path, 'previous'); });
        actions.append(prevBtn);
      }
      item.append(actions);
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
  if (editorSession.isDirty()) {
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
    const msg = result.message || `Restore failed (${result.status ?? 'error'}).`;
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
  railAddButton(section).focus();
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
    const message = result.message || 'Could not add the item.';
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
    const message = result.message || 'Could not add the plot note.';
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
  const dirtyNote = openItem_ && editorSession.isDirty() ? '\n\nYour unsaved changes in the editor will be discarded.' : '';
  const ok = window.confirm(`Remove ${SECTION_LABEL[kind].toLowerCase()} "${title}"?\n\n${consequenceLine(kind, path, title)}${dirtyNote}`);
  if (!ok) return;
  state.removing = path;

  try {
    const isScene = kind === 'scene';
    const requested = state.projectPath;
    // Send the mtime the binder was rendered from — no refetch before the
    // delete. A stale manifest refuses server-side; the user confirms again
    // against the fresh binder instead of the client retrying silently.
    const result = await deleteItem(path, isScene ? state.project?.manifestMtimeMs : undefined);
    if (!result.ok && isScene && result.reason === 'stale-mtime') {
      const fresh = await getProject().catch(() => null);
      if (requested !== state.projectPath) {
        // The project was closed/reopened mid-delete — abort with B's state intact.
        setStatus('Project changed — remove aborted.');
        state.removing = null;
        renderBinder();
        return;
      }
      if (fresh) state.project = fresh;
      state.removing = null;
      renderBinder();
      setStatus('The manifest changed. Confirm the removal again.');
      // Still listed? Re-open the confirmation for the same scene, with the
      // same exact-consequence text, against the fresh mtime.
      if (state.project?.scenes?.some((s) => s.path === path)) {
        await confirmRemove(kind, path, title);
      }
      return;
    }

    if (!result.ok) {
      const message = result.message || 'Could not remove the item.';
      setStatus(message);
      state.removing = null;
      renderBinder(); // recover the disabled button
      return;
    }

    const data = result.data;
    await refreshProject();
    // Re-check after the awaits: opening another item while the delete was
    // in flight must keep that item, its editor, and its dirty flag.
    if (state.scenePath === path || state.notePath === path) {
      // The user confirmed the discard; the editor is destroyed below and the
      // text is gone, so the flag may be cleared here — not before the
      // delete attempt — and only through the still-current instance.
      state.scenePath = null;
      state.notePath = null;
      editorSession.discardIf(currentEditorInstance);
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

/** Repair a raw entries list: normalize, drop invalid, first per folded trigger wins. */
function repairDictionaryEntries(rawEntries) {
  const out = [];
  const seen = new Set();
  for (const rawEntry of rawEntries) {
    const r = normalizeEntry(rawEntry);
    if (!r.ok) continue;
    const trigger = fold(r.entry.typed);
    if (!trigger || seen.has(trigger)) continue;
    seen.add(trigger);
    out.push(r.entry);
  }
  return out;
}

/** Read the legacy global localStorage entries, if any. Corrupt → []. */
function readLegacyDictionary() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DICT_STORAGE_KEY) || 'null');
    return Array.isArray(parsed) ? repairDictionaryEntries(parsed) : [];
  } catch {
    return [];
  }
}

/**
 * Load the open project's dictionary from Studio/dictionary.json. Never
 * throws: a fetch failure sets an empty dictionary and reports the status.
 * First open of a project with no sidecar file migrates the legacy global
 * localStorage entries once (D2), then removes the global key.
 */
async function loadDictionary() {
  const requested = state.projectPath;
  if (!requested) return;
  let loaded;
  try {
    loaded = await getDictionary();
  } catch (err) {
    if (requested !== state.projectPath) return;
    state.dictionary = [];
    state.dictMtimeMs = null;
    renderDictionary();
    setStatus(`Dictionary could not be loaded — ${String(err?.message || err)}.`);
    return;
  }
  if (requested !== state.projectPath) return; // project closed under us
  state.dictionary = loaded.entries;
  state.dictMtimeMs = loaded.mtimeMs;
  if (loaded.mtimeMs !== null) {
    renderDictionary();
    return;
  }
  // No sidecar file yet: one-time migration from the legacy global key.
  const legacy = readLegacyDictionary();
  if (legacy.length === 0) {
    renderDictionary();
    return;
  }
  state.dictionary = legacy;
  renderDictionary();
  try {
    const result = await putDictionary(legacy, null);
    if (requested !== state.projectPath) return;
    if (result.ok) {
      state.dictMtimeMs = result.data?.mtimeMs ?? null;
      try { localStorage.removeItem(DICT_STORAGE_KEY); } catch { /* storage unavailable — migration retries next open */ }
    } else {
      setStatus(result.message || 'Dictionary could not be saved.');
    }
  } catch (err) {
    if (requested !== state.projectPath) return;
    setStatus(`Dictionary could not be saved — ${String(err?.message || err)}.`);
  }
}

/**
 * Save the dictionary to the sidecar. Returns true on success. On failure
 * reloads from the server (disk truth wins) and returns false.
 */
function saveDictionary() {
  const requested = state.projectPath;
  if (!requested) return Promise.resolve(false);
  const run = state.dictSaveChain.then(() => saveDictionaryNow(requested));
  // The chain never rejects: a failed save must not block the next one.
  state.dictSaveChain = run.catch(() => false);
  return run;
}

/**
 * One queued save. Reads state.dictionary and state.dictMtimeMs when it runs
 * (not when it was queued), so overlapping mutations send the fresh mtime.
 */
async function saveDictionaryNow(requested) {
  if (requested !== state.projectPath) return false; // project switched while queued
  try {
    const result = await putDictionary(state.dictionary, state.dictMtimeMs);
    if (requested !== state.projectPath) return false;
    if (result.ok) {
      state.dictMtimeMs = result.data?.mtimeMs ?? state.dictMtimeMs;
      return true;
    }
    setStatus(result.message || 'Dictionary could not be saved.');
    await loadDictionary();
    return false;
  } catch (err) {
    if (requested !== state.projectPath) return false;
    setStatus(`Dictionary could not be saved — ${String(err?.message || err)}.`);
    await loadDictionary();
    return false;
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

  railAddButton('dictionary').hidden = state.dictAddOpen;
  if (state.dictAddOpen) slot.append(buildDictAddPrompt());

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
  typed.placeholder = 'Typed (e.g. edna)';
  typed.maxLength = 80;
  typed.setAttribute('aria-label', 'Typed text');
  const spelling = document.createElement('input');
  spelling.type = 'text';
  spelling.className = 'add-input dict-input';
  spelling.placeholder = 'Spelling (e.g. Édna)';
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
  railAddButton('dictionary').focus();
}

async function submitDictAdd(rawTyped, rawSpelling) {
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
  const saved = await saveDictionary();
  state.dictAddOpen = false;
  state.dictError = null;
  renderDictionary();
  if (saved) setStatus(`Entry added — ${r.entry.typed} → ${r.entry.spelling}.`);
}

async function confirmRemoveEntry(entry) {
  const ok = window.confirm(
    `Remove entry "${entry.typed}" (→ ${entry.spelling})?\n\nTyping "${entry.typed}" will no longer be autocorrected.`,
  );
  if (!ok) return;
  const i = state.dictionary.indexOf(entry);
  if (i === -1) return;
  state.dictionary = state.dictionary.filter((_, idx) => idx !== i);
  const saved = await saveDictionary();
  state.dictAddOpen = false;
  state.dictError = null;
  renderDictionary();
  if (saved) setStatus(`Entry removed — ${entry.typed}.`);
}

async function importFromVault() {
  const titles = [];
  if (state.project) {
    for (const c of state.project.characters) titles.push(c.title);
    for (const s of state.project.scenes) titles.push(s.title);
    if (state.project.plot) titles.push(state.project.plot.title);
  }
  const { entries, added, skipped } = seedEntries(titles, state.dictionary);
  let saved = true;
  if (added > 0) {
    state.dictionary = [...state.dictionary, ...entries];
    saved = await saveDictionary();
  }
  state.dictAddOpen = false;
  state.dictError = null;
  renderDictionary();
  if (saved) setStatus(`Dictionary imported — ${added} added, ${skipped} titles ignored.`);
}


// ---------- Right-click text menu (v0.4) ----------
// Shell chrome, not editor logic: the menu lives in app.js (SPEC D2) and
// operates on the editor's selection through getSelectionInfo() /
// wrapSelection(). Pure semantics live in format.js; the popover lives here.

// Standard clipboard first, then formatting, then dictionary (SPEC D1 order
// extended with Cut/Copy/Paste). Cut/Copy need a selection; Paste is always
// offered (an empty clipboard is a no-op in the editor control).
const CLIPBOARD_ITEMS = [
  { id: 'cut', label: 'Cut', run: (controls) => controls.cutSelection() },
  { id: 'copy', label: 'Copy', run: (controls) => controls.copySelection() },
  { id: 'paste', label: 'Paste', run: (controls) => controls.pasteFromClipboard() },
];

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

  for (const item of CLIPBOARD_ITEMS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-item';
    btn.setAttribute('role', 'menuitem');
    btn.textContent = item.label;
    btn.disabled = item.id !== 'paste' && !hasSelection;
    btn.addEventListener('click', async () => {
      closeMenu();
      await item.run(editorControls);
      refocusEditor();
    });
    menu.append(btn);
  }

  const clipDivider = document.createElement('div');
  clipDivider.className = 'menu-divider';
  menu.append(clipDivider);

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

  async function submit() {
    const spellingText = spelling.value.trim();
    if (!spellingText) { showError('Spelling is required.'); return; }
    const r = normalizeEntry({ typed: word, spelling: spellingText });
    if (!r.ok) { showError(r.detail); return; }

    state.dictionary = [...state.dictionary, r.entry];
    const saved = await saveDictionary();
    renderDictionary();
    closeMenu();
    if (saved) setStatus(`Entry added — ${r.entry.typed} → ${r.entry.spelling}.`);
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

async function onRemoveClick(word, editorControls) {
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
  const saved = await saveDictionary();
  renderDictionary();
  if (saved) setStatus(`Entry removed — ${entry.typed}.`);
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
      ['Alt + 1 / 2 / 3 / 4', 'Corkboard / Timeline / Editor / Compile'],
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

// ── Snapshot diff modal — per-scene deltas vs current files or a previous snapshot ──

let diffEl = null;

function closeDiffModal() {
  if (!state.diffOpen) return;
  if (diffEl) diffEl.hidden = true;
  state.diffOpen = false;
}

function fmtDelta(n) {
  if (n === 0) return '±0';
  return n > 0 ? `+${fmtWords(n)}` : `−${fmtWords(-n)}`;
}

function signedDeltaCell(delta) {
  const span = document.createElement('span');
  span.className = 'diff-delta';
  if (delta === 0) span.classList.add('delta-flat');
  else if (delta > 0) span.classList.add('delta-grew');
  else span.classList.add('delta-shrunk');
  span.textContent = fmtDelta(delta);
  return span;
}

function renderDiffResult(body, data) {
  const snap = data.snapshot || {};
  const baselineLabel = data.baseline?.label === 'previous' ? 'previous' : 'current';
  const baselineTitle = baselineLabel === 'previous' ? 'Previous' : 'Now';
  body.innerHTML = '';

  const metaLine = document.createElement('p');
  metaLine.className = 'diff-meta';
  const metaBits = [];
  if (snap.createdAt) metaBits.push(fmtSnapshotTime(snap.createdAt));
  metaBits.push(`${fmtWords(snap.words ?? data.total.snapshotWords)} at snapshot`);
  if (snap.note) metaBits.push(`“${snap.note}”`);
  if (baselineLabel === 'previous' && data.baseline?.createdAt) metaBits.push(`vs ${fmtSnapshotTime(data.baseline.createdAt)}`);
  metaLine.textContent = metaBits.join(' · ');
  body.append(metaLine);

  const table = document.createElement('table');
  table.className = 'diff-table';
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const label of ['Scene', 'Δ', 'Snapshot', baselineTitle, 'Note']) {
    const th = document.createElement('th');
    th.textContent = label;
    headRow.append(th);
  }
  head.append(headRow);
  table.append(head);
  const tbody = document.createElement('tbody');
  for (const rowData of data.scenes) {
    const row = document.createElement('tr');
    if (rowData.status === 'missing') row.classList.add('diff-missing');
    const sceneCell = document.createElement('td');
    sceneCell.className = 'diff-scene';
    sceneCell.textContent = rowData.title;
    row.append(sceneCell);
    const deltaCell = document.createElement('td');
    deltaCell.className = 'diff-delta-cell';
    if (rowData.delta === null) deltaCell.textContent = '—';
    else deltaCell.append(signedDeltaCell(rowData.delta));
    row.append(deltaCell);
    const snapCell = document.createElement('td');
    snapCell.className = 'num';
    snapCell.textContent = rowData.snapshotWords > 0 ? fmtWords(rowData.snapshotWords) : '—';
    row.append(snapCell);
    const curCell = document.createElement('td');
    curCell.className = 'num';
    curCell.textContent = rowData.currentWords == null ? '—' : fmtWords(rowData.currentWords);
    row.append(curCell);
    const noteCell = document.createElement('td');
    noteCell.className = 'diff-note';
    noteCell.textContent = rowData.status === 'missing'
      ? (baselineLabel === 'current' ? 'missing' : 'not in snapshot')
      : rowData.status === 'added'
        ? 'added'
        : rowData.status === 'unchanged'
          ? 'unchanged'
          : (rowData.delta > 0 ? `+${fmtWords(rowData.delta)}` : `−${fmtWords(-rowData.delta)}`);
    row.append(noteCell);
    tbody.append(row);
  }
  table.append(tbody);
  body.append(table);

  const totalRow = document.createElement('tr');
  totalRow.className = 'diff-total-row';
  const totalCell = document.createElement('td');
  totalCell.colSpan = 5;
  totalCell.textContent = data.missing > 0
    ? `Whole book · ${fmtWords(data.total.currentWords)} ${baselineLabel === 'current' ? 'now' : 'at previous'} vs ${fmtWords(data.total.snapshotWords)} at snapshot (${fmtDelta(data.total.delta)}) — ${data.missing} scene${data.missing === 1 ? '' : 's'} missing`
    : `Whole book · ${fmtWords(data.total.currentWords)} ${baselineLabel === 'current' ? 'now' : 'at previous'} vs ${fmtWords(data.total.snapshotWords)} at snapshot (${fmtDelta(data.total.delta)})`;
  totalRow.append(totalCell);
  table.querySelector('tbody').append(totalRow);

  const noChange = data.scenes.length > 0 && data.scenes.every((s) => s.status === 'unchanged');
  if (noChange) {
    const note = document.createElement('p');
    note.className = 'diff-empty';
    note.textContent = 'Nothing changed since this snapshot.';
    body.append(note);
  }
}

function openDiffModal(rel, vs = 'current') {
  closeMenu();
  closeItemMenu();
  if (!diffEl) {
    diffEl = document.createElement('div');
    diffEl.className = 'diff-overlay';
    diffEl.setAttribute('role', 'dialog');
    diffEl.setAttribute('aria-modal', 'true');
    diffEl.addEventListener('click', (e) => { if (e.target === diffEl) closeDiffModal(); });
    document.body.append(diffEl);
  }
  state.diffOpen = true;
  diffEl.innerHTML = '';
  const card = document.createElement('div');
  card.className = 'diff-card';
  const titleRow = document.createElement('div');
  titleRow.className = 'diff-title-row';
  const title = document.createElement('h2');
  title.className = 'diff-title';
  title.textContent = vs === 'previous' ? 'Diff vs previous snapshot' : 'Diff vs current files';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn clean small';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', closeDiffModal);
  titleRow.append(title, closeBtn);
  const body = document.createElement('div');
  body.className = 'diff-body';
  const loading = document.createElement('p');
  loading.className = 'diff-loading';
  loading.textContent = 'Loading diff…';
  body.append(loading);
  card.append(titleRow, body);
  diffEl.append(card);
  diffEl.hidden = false;
  requestAnimationFrame(() => closeBtn.focus());
  (async () => {
    try {
      const data = await diffSnapshot(rel, vs);
      // The user may have closed or re-opened the modal while we were fetching.
      const currentBody = diffEl.querySelector('.diff-body');
      if (!currentBody || !state.diffOpen) return;
      renderDiffResult(currentBody, data);
    } catch (err) {
      const currentBody = diffEl.querySelector('.diff-body');
      if (!currentBody || !state.diffOpen) return;
      currentBody.innerHTML = '';
      const errp = document.createElement('p');
      errp.className = 'diff-error';
      errp.setAttribute('role', 'alert');
      errp.textContent = err.message || 'Could not load the diff.';
      currentBody.append(errp);
    }
  })();
}

// ── beforeunload: guard unsaved editor text against accidental refresh/tab close ──
window.addEventListener('beforeunload', (e) => {
  if (!editorSession.isDirty()) return;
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
const PICKER_DIR_KEY = 'story-studio.picker-dir';
const RECENT_KEY = 'story-studio.recents';
const RECENT_MAX = 5;
// Preset targets are provisional values, owner-confirmed at sign-off — the
// preset only sets the manifest wordTarget; it never invents prose or scenes.
const PRESETS = [
  { name: 'Novel', wordTarget: 80000 },
  { name: 'Short story', wordTarget: 12000 },
  { name: 'Series', wordTarget: 120000 },
];
const ONBOARDING_KEY = 'story-studio.onboarding-dismissed';

function onboardingDismissed() {
  try { return localStorage.getItem(ONBOARDING_KEY) === '1'; } catch { return true; }
}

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
function loadStoredPickerDir() {
  try { return localStorage.getItem(PICKER_DIR_KEY) || null; } catch { return null; }
}
function storePickerDir(dir) {
  try { localStorage.setItem(PICKER_DIR_KEY, dir); } catch { /* storage unavailable — ignore */ }
}

async function loadPickerConfig() {
  try { return await getConfig(); } catch { return null; }
}

/** Show a successful browse result and remember the directory. */
async function showBrowseResult(res) {
  state.pickerParent = res.parent;
  const entries = await Promise.all(res.entries.map(async (e) => {
    const probe = await openProject(e.path);
    return { ...e, isProject: probe.ok, title: probe.ok ? probe.title : null };
  }));
  state.pickerProjects = entries;
  storePickerDir(state.pickerDir);
}

/** First picker open: try the remembered directory, then the default
 *  location, then home. A failed candidate falls through to the next. */
async function loadStartDir() {
  const cfg = await loadPickerConfig();
  const candidates = startDirCandidates({
    stored: loadStoredPickerDir(),
    defaultLocation: cfg?.defaultLocation,
    homeDir: cfg?.homeDir,
  });
  state.pickerLoading = true;
  state.pickerError = null;
  renderProjectsView();
  let lastError = 'The server could not report a default location. Set VAULT on the server and reload.';
  try {
    for (const candidate of candidates) {
      state.pickerDir = candidate;
      const res = await browseDirectories(candidate);
      if (res.ok) { await showBrowseResult(res); return; }
      lastError = res.error;
    }
    state.pickerDir = null;
    state.pickerProjects = [];
    state.pickerParent = null;
    state.pickerError = { text: lastError };
  } finally {
    state.pickerLoading = false;
    renderProjectsView();
  }
}

/** Refresh the browsed directory listing and re-render the picker. A failed
 *  browse keeps the previous good directory and its listing. */
async function refreshPicker() {
  if (state.pickerLoading) return;
  if (!state.pickerDir) { await loadStartDir(); return; }
  const prevDir = state.pickerDir;
  const prevParent = state.pickerParent;
  const prevProjects = state.pickerProjects;
  state.pickerLoading = true;
  state.pickerError = null;
  renderProjectsView();
  try {
    const res = await browseDirectories(state.pickerDir);
    if (!res.ok) {
      state.pickerDir = prevDir;
      state.pickerParent = prevParent;
      state.pickerProjects = prevProjects;
      state.pickerError = { text: res.error };
    } else {
      await showBrowseResult(res);
    }
  } finally {
    state.pickerLoading = false;
    renderProjectsView();
  }
}

/** Jump to a typed absolute path, validating before switching so a bad
 *  path keeps the current directory and its listing. */
async function jumpToFolder(target) {
  const dir = target.trim();
  if (!dir) return;
  const res = await browseDirectories(dir);
  if (!res.ok) {
    state.pickerError = { text: res.error };
    renderProjectsView();
    return;
  }
  state.pickerDir = res.current;
  await refreshPicker();
}

function renderPickerHeader() {
  return `
    <div class="project-picker-header">
      <h1>Choose a project</h1>
      <p>Open an existing writing project, or create a new one in this location.</p>
    </div>`;
}

function renderJumpForm() {
  const jump = document.createElement('form');
  jump.className = 'picker-jump';
  jump.dataset.action = 'jump-form';
  const jumpInput = document.createElement('input');
  jumpInput.type = 'text';
  jumpInput.setAttribute('aria-label', 'Jump to folder');
  jumpInput.placeholder = 'Type a folder path…';
  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'submit';
  jumpBtn.textContent = 'Go';
  jump.append(jumpInput, jumpBtn);
  return jump;
}

/** Toolbar above the browser: Up, breadcrumb, and the jump form. */
function renderPickerToolbar() {
  const toolbar = document.createElement('div');
  toolbar.className = 'picker-toolbar';
  const up = document.createElement('button');
  up.type = 'button';
  up.textContent = '↑ Up one level';
  up.dataset.action = 'up';
  up.disabled = state.pickerLoading || !state.pickerParent;
  toolbar.appendChild(up);
  const crumbs = document.createElement('nav');
  crumbs.className = 'picker-breadcrumb';
  crumbs.setAttribute('aria-label', 'Current folder');
  const segments = pathSegments(state.pickerDir);
  segments.forEach((seg, i) => {
    if (i > 0) {
      const sep = document.createElement('span');
      sep.className = 'picker-crumb-sep';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '›';
      crumbs.appendChild(sep);
    }
    if (i === segments.length - 1) {
      const current = document.createElement('span');
      current.className = 'picker-crumb is-current';
      current.setAttribute('aria-current', 'page');
      current.textContent = seg.label;
      crumbs.appendChild(current);
    } else {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'picker-crumb';
      btn.textContent = seg.label;
      btn.dataset.action = 'crumb';
      btn.dataset.path = seg.path;
      crumbs.appendChild(btn);
    }
  });
  toolbar.appendChild(crumbs);
  toolbar.appendChild(renderJumpForm());
  return toolbar;
}

/** Hide/show listing rows for the current filter text, without a
 *  re-render, so typing in the filter field keeps focus. */
function applyPickerFilter() {
  const list = document.getElementById('picker-listing');
  if (!list) return;
  const q = state.pickerFilter.trim().toLowerCase();
  let visible = 0;
  for (const row of list.querySelectorAll('li[data-name]')) {
    const show = q === '' || row.dataset.name.includes(q);
    row.hidden = !show;
    if (show) visible += 1;
  }
  const empty = document.getElementById('picker-filter-empty');
  if (empty) empty.hidden = !(q !== '' && visible === 0 && list.querySelectorAll('li[data-name]').length > 0);
}

/** The browsed directory as a file-browser listing: projects first,
 *  every folder enterable, Open only for projects. */
function renderPickerListing() {
  const section = document.createElement('section');
  section.className = 'picker-section picker-browser';
  const head = document.createElement('div');
  head.className = 'picker-browser-head';
  const h2 = document.createElement('h2');
  h2.textContent = 'Folders';
  head.appendChild(h2);
  const projectCount = state.pickerProjects.filter((e) => e.isProject).length;
  const count = document.createElement('span');
  count.className = 'picker-count';
  count.textContent = `${state.pickerProjects.length} folder${state.pickerProjects.length === 1 ? '' : 's'} · ${projectCount} project${projectCount === 1 ? '' : 's'}`;
  head.appendChild(count);
  const filter = document.createElement('input');
  filter.type = 'text';
  filter.className = 'picker-filter';
  filter.setAttribute('aria-label', 'Filter folders by name');
  filter.placeholder = 'Filter folders…';
  filter.value = state.pickerFilter;
  filter.autocomplete = 'off';
  head.appendChild(filter);
  section.appendChild(head);

  if (state.pickerLoading && state.pickerProjects.length === 0) {
    const loading = document.createElement('div');
    loading.className = 'picker-loading';
    loading.textContent = 'Loading…';
    section.appendChild(loading);
    return section;
  }
  if (state.pickerProjects.length === 0 && !state.pickerError) {
    const empty = document.createElement('div');
    empty.className = 'picker-loading';
    empty.textContent = 'No folders here.';
    section.appendChild(empty);
    return section;
  }

  const visible = new Set(filterPickerEntries(state.pickerProjects, state.pickerFilter).map((e) => e.path));
  const list = document.createElement('ul');
  list.className = 'picker-projects';
  list.id = 'picker-listing';
  for (const entry of sortPickerEntries(state.pickerProjects)) {
    const li = document.createElement('li');
    li.className = 'project-row picker-row';
    li.dataset.name = entry.name.toLowerCase();
    li.hidden = !visible.has(entry.path);
    const icon = document.createElement('span');
    icon.className = 'picker-folder-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = entry.isProject ? '📖' : '📁';
    li.appendChild(icon);
    const meta = document.createElement('div');
    meta.className = 'project-row-meta';
    const name = document.createElement('button');
    name.type = 'button';
    name.className = 'project-row-name picker-enter';
    name.textContent = entry.isProject && entry.title ? entry.title : entry.name;
    name.dataset.action = 'enter';
    name.dataset.path = entry.path;
    meta.appendChild(name);
    const pathEl = document.createElement('div');
    pathEl.className = 'project-row-path';
    pathEl.textContent = entry.path;
    meta.appendChild(pathEl);
    const badge = document.createElement('div');
    badge.className = 'project-row-badge';
    badge.textContent = entry.isProject ? `Project — ${entry.name}` : 'Not a project (no longform manifest)';
    meta.appendChild(badge);
    li.appendChild(meta);
    const actions = document.createElement('div');
    actions.className = 'picker-row-actions';
    if (entry.isProject) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'open-btn';
      open.textContent = 'Open';
      open.dataset.action = 'open';
      open.dataset.path = entry.path;
      actions.appendChild(open);
    }
    const enter = document.createElement('button');
    enter.type = 'button';
    enter.className = 'open-btn ghost';
    enter.textContent = 'Enter';
    enter.dataset.action = 'enter';
    enter.dataset.path = entry.path;
    actions.appendChild(enter);
    li.appendChild(actions);
    list.appendChild(li);
  }
  section.appendChild(list);
  const filterEmpty = document.createElement('div');
  filterEmpty.className = 'picker-loading';
  filterEmpty.id = 'picker-filter-empty';
  filterEmpty.textContent = 'No folders match the filter.';
  filterEmpty.hidden = visible.size > 0;
  section.appendChild(filterEmpty);
  return section;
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
    err.textContent = state.pickerError?.text || 'The server could not report a default location. Set VAULT on the server and reload.';
    el.appendChild(err);
    el.appendChild(renderJumpForm());
    return;
  }

  el.appendChild(renderPickerToolbar());

  if (state.pickerError) {
    const err = document.createElement('div');
    err.className = 'picker-error';
    err.textContent = state.pickerError.text;
    el.appendChild(err);
  }

  const layout = document.createElement('div');
  layout.className = 'picker-layout';
  const main = document.createElement('div');
  main.className = 'picker-main';
  main.appendChild(renderPickerListing());
  layout.appendChild(main);
  layout.appendChild(renderPickerSidebar());
  el.appendChild(layout);
}

/** Sidebar: create a new project here, then recent projects. */
function renderPickerSidebar() {
  const aside = document.createElement('aside');
  aside.className = 'picker-sidebar';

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

    // Preset picker — just sets the manifest wordTarget; no prose, scenes,
    // or synopsis is written.
    const presetField = document.createElement('div');
    presetField.className = 'field';
    const presetLabel = document.createElement('span');
    presetLabel.textContent = 'Preset';
    presetLabel.style.display = 'block';
    presetLabel.style.fontSize = '12px';
    presetLabel.style.color = 'var(--muted)';
    presetLabel.style.marginBottom = '5px';
    const select = document.createElement('select');
    select.name = 'preset';
    select.setAttribute('aria-label', 'Preset');
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = 'Blank — no word target';
    select.appendChild(blank);
    for (const preset of PRESETS) {
      const opt = document.createElement('option');
      opt.value = preset.name;
      opt.textContent = `${preset.name} — ~${preset.wordTarget.toLocaleString()} words`;
      select.appendChild(opt);
    }
    select.value = state.createForm.preset || '';
    select.addEventListener('change', (e) => { state.createForm.preset = e.target.value; renderProjectsView(); });
    presetField.append(presetLabel, select);
    form.appendChild(presetField);
    const chosen = PRESETS.find((p) => p.name === state.createForm.preset) ?? null;
    if (chosen) {
      const hint = document.createElement('p');
      hint.className = 'preset-hint';
      hint.textContent = `Target ≈ ${chosen.wordTarget.toLocaleString()} words — only a manifest key; no prose, scenes, or synopsis are written.`;
      form.appendChild(hint);
    }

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

    if (!onboardingDismissed()) {
      const note = document.createElement('div');
      note.className = 'onboarding-note';
      const noteTitle = document.createElement('strong');
      noteTitle.textContent = 'First steps';
      const steps = document.createElement('ol');
      for (const step of [
        'Name it — the title above.',
        'Pick a preset — Novel / Short story / Series just sets a word target.',
        'Write — open the project and start your first scene.',
      ]) {
        const li = document.createElement('li');
        li.textContent = step;
        steps.appendChild(li);
      }
      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.className = 'onboarding-dismiss';
      dismiss.dataset.action = 'dismiss-onboarding';
      dismiss.textContent = 'Dismiss';
      note.append(noteTitle, steps, dismiss);
      create.appendChild(note);
    }
  }
  aside.appendChild(create);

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
    aside.appendChild(rs);
  }
  return aside;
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
    await loadDictionary();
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
  state.pickerFilter = '';
  state.createForm = { title: '', open: false, error: null, busy: false, preset: '' };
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
  const chosen = PRESETS.find((p) => p.name === state.createForm.preset) ?? null;
  const r = await createProject(title, state.pickerDir, chosen ? { name: chosen.name, wordTarget: chosen.wordTarget } : null);
  state.createForm.busy = false;
  if (r.ok) {
    state.createForm = { title: '', open: false, error: null, busy: false, preset: '' };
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
    if (action === 'crumb' || action === 'enter') {
      state.pickerDir = target.dataset.path;
      refreshPicker();
      return;
    }
    if (action === 'open') { openProjectByPath(target.dataset.path); return; }
    if (action === 'new-project') { state.createForm.open = true; state.createForm.error = null; renderProjectsView(); return; }
    if (action === 'cancel-create') { state.createForm.open = false; state.createForm.error = null; renderProjectsView(); return; }
    if (action === 'dismiss-onboarding') {
      try { localStorage.setItem(ONBOARDING_KEY, '1'); } catch { /* storage unavailable — the note stays */ }
      renderProjectsView();
      return;
    }
  });
  el.addEventListener('input', (e) => {
    if (e.target.matches('.picker-filter')) {
      state.pickerFilter = e.target.value;
      applyPickerFilter();
    }
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.dataset.action === 'create-form') createProjectFromPicker();
    if (e.target.dataset.action === 'jump-form') {
      const input = e.target.querySelector('input');
      if (input) jumpToFolder(input.value);
    }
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
  // Reading mode is display-only — wikilinks never navigate there.
  if (state.compileMode === 'reading' && link.closest('#view-compile')) { e.preventDefault(); return; }
  e.preventDefault();
  const target = resolveWikiLinkName(link.dataset.link);
  if (target) openNote(target);
  else setStatus(`No note matches [[${link.dataset.link}]].`);
});

document.addEventListener('click', (e) => {
  if (!state.growthOpen) return;
  const zone = document.querySelector('.growth-zone');
  if (zone && !zone.contains(e.target)) closeGrowthPopover();
});

document.addEventListener('click', (e) => {
  if (!state.settingsOpen) return;
  const zone = document.querySelector('.settings-zone');
  if (zone && !zone.contains(e.target)) closeSettingsMenu();
});

document.addEventListener('keydown', (e) => {
  // Alt+1/2/3/4 switch views (corkboard / timeline / editor / compile); Escape returns to
  // the corkboard; ? opens the shortcuts overlay; Cmd/Ctrl+S saves. Guard rules:
  // - INPUT/TEXTAREA/SELECT own their keys (fields: Escape/`?` must not
  //   fire, and save must not fire from a field); .cm-content is editable
  //   for those too — but the editor is the one surface where save must work.
  // - while the overlay is open, it owns all keys: Escape or ? closes it.
  const tag = document.activeElement && document.activeElement.tagName;
  const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    || (document.activeElement && document.activeElement.closest && document.activeElement.closest('.cm-content'));
  const inFieldOnly = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  const inSceneField = Boolean(document.activeElement?.closest('.status-control, #panel-synopsis'));
  const mod = e.metaKey || e.ctrlKey;

  if (state.diffOpen) {
    if (e.key === 'Escape') { closeDiffModal(); e.preventDefault(); }
    return;
  }

  if (state.settingsOpen) {
    if (e.key === 'Escape') { closeSettingsMenu({ restoreFocus: true }); e.preventDefault(); }
    return;
  }

  if (state.growthOpen) {
    if (e.key === 'Escape') { closeGrowthPopover({ restoreFocus: true }); e.preventDefault(); }
    return;
  }

  if (state.overlayOpen) {
    if (e.key === 'Escape' || e.key === '?') { closeOverlay(); e.preventDefault(); }
    return;
  }

  // Save (editor view): from the editor surface, or from the status and
  // synopsis fields, which are part of the same save.
  // Outside the editor the browser's default save-page behavior is still
  // prevented — this key is ours; it is a no-op, not a trap.
  if (mod && (e.key === 's' || e.key === 'S')) {
    e.preventDefault();
    if (state.view === 'editor' && (!inFieldOnly || inSceneField)) { state.saveFn?.(); }
    return;
  }

  // Alt+1/2/3/4 switch views (corkboard / timeline / editor / compile — the
  // topbar tab order); Escape returns to the corkboard.
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.key === '1') { goToView('corkboard'); return; }
    if (e.key === '2') { goToView('timeline'); return; }
    else if (e.key === '3') { goToView('editor'); return; }
    else if (e.key === '4') { goToView('compile'); return; }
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
  showBuildChip().catch(() => { /* non-fatal */ });
  wireRailAdd();
  document.getElementById('import-dictionary')?.addEventListener('click', importFromVault);
  wirePanelTabs();
  setPanelTab(state.panelTab);
  wirePickerEvents();
  document.getElementById('close-project')?.addEventListener('click', () => { closeSettingsMenu(); closeProject(); });
  // themeMediaQuery must exist before loadTheme() applies a stored
  // 'system' mode — otherwise systemDark() reads null and a dark OS
  // paints light until the first change event.
  if (window.matchMedia) {
    themeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    themeMediaQuery.addEventListener('change', () => { if (state.theme.mode === 'system') applyTheme(); });
  }
  loadTheme();
  wireSettingsMenu();
  const growthPill = document.getElementById('growth-pill');
  growthPill?.addEventListener('click', () => { state.growthOpen ? closeGrowthPopover() : openGrowthPopover(); });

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
        await loadDictionary();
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
    renderGrowthPill();
    setStatus('Ready.');
    restoreFromHash();  // reload restores the page: corkboard, editor item, note, compile
  } catch (err) {
    setStatus(`Failed to load project: ${err.message}`);
  }
}

boot();

// Read-only debug handle for browser QA. Not part of the app contract.
window.__studio = { state: () => state };
