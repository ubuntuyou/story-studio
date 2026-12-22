/**
 * timeline.js — the timeline canvas.
 *
 * One module owns the whole concept: the pan/zoom world, the baseline,
 * item placement above/below it, item dragging along the line with
 * no-overlap clamping, the right-click menus (add scene/note on empty
 * canvas, remove-from-timeline on an item), side flip on double-click,
 * the draggable act delimiters (ruler + grip handles), the right
 * inspector panel, and the in-memory render. It never touches the
 * network or the filesystem — all reads/writes go through callbacks
 * the app injects (onCommit, onAddScene, onOpenScene), and all status
 * text goes through setStatus.
 *
 * Coordinate model: items carry x in unzoomed world px (baseline at y=0);
 * zoom never mutates stored coordinates. The canvas keeps an invisible
 * infinite world so pan bounds are never needed. The ruler is
 * viewport-space: handle screen positions are recomputed from world x
 * on every applyTransform(). Menus/popovers live on the document body
 * and are torn down with the canvas.
 *
 * Usage (mountTimeline is called per view switch):
 *   const view = mountTimeline(container, { project, missingTitles, items, acts,
 *                                           sceneMeta, zoom, pan,
 *                                           onCommit, onAddScene, onOpenScene, setStatus, onReload });
 *   // returns { destroy(), getItems(), getActs(), refresh(), refs }
 */

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const WHEEL_K = 0.0015;
const ITEM_WIDTH = 200;
const GAP_MARGIN = 12;
const DRAG_THRESHOLD = 4;
const MIN_GAP = ITEM_WIDTH + GAP_MARGIN;
const RULER_LABEL_MIN_WIDTH = 120;

export function seedTimeline(scenes) {
  const items = scenes.map((s, i) => ({
    id: `scene:${s.title.toLowerCase()}`,
    kind: 'scene',
    title: s.title,
    x: 300 + i * 340,
    side: i % 2 === 0 ? 'above' : 'below',
    createdAt: null,
  }));
  return { items, acts: evenThirdsActs(items.length) };
}

/** Even-thirds act breaks for a scene count (see server/timeline.js). */
export function evenThirdsActs(sceneCount) {
  const n = Number.isInteger(sceneCount) ? sceneCount : 0;
  if (n < 2) return [];
  const out = [];
  for (const v of [Math.floor(n / 3), Math.floor((2 * n) / 3)]) {
    if (v >= 1 && v <= n - 1 && !out.includes(v)) out.push(v);
  }
  return out.sort((a, b) => a - b);
}

/** Clamp a stored acts array in memory when the scene set changed. */
export function clampActs(acts, sceneCount) {
  if (!Array.isArray(acts) || !Number.isInteger(sceneCount) || sceneCount < 2) return [];
  const out = [];
  let prev = 0;
  for (const v of acts) {
    if (!Number.isInteger(v)) continue;
    const clamped = Math.min(sceneCount - 1, Math.max(prev + 1, v));
    if (clamped <= prev) continue;
    out.push(clamped);
    prev = clamped;
    if (prev >= sceneCount - 1) break;
  }
  return out;
}

export function romanNumeral(n) {
  const table = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  let rest = Math.max(1, Math.trunc(n));
  for (const [value, glyph] of table) {
    while (rest >= value) { out += glyph; rest -= value; }
  }
  return out;
}

/**
 * Status label for a scene. Duplicated from renderCorkboard() in
 * web/app.js on purpose (extraction is out of scope) — keep the three
 * branches in sync with that function.
 */
export function timelineStatus(status) {
  const raw = status || 'unmarked';
  const low = String(raw).toLowerCase();
  if (low === 'done' || low === 'complete' || low === 'final') return { text: '✓ Done', cls: 'is-done' };
  if (low === 'wip') return { text: '◐ In progress', cls: 'in-progress' };
  return { text: `○ ${raw}`, cls: 'unmarked' };
}

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function fmtWords(n) {
  if (!n) return '0 words';
  return `${n.toLocaleString('en-US')} words`;
}

function shortDate(ms) {
  if (!ms) return null;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function mountTimeline(container, ctx) {
  const refs = { zoom: ctx.zoom ?? 1, pan: ctx.pan ? { ...ctx.pan } : { x: 0, y: 0 } };
  let items = (ctx.items || []).map((i) => ({ ...i }));
  let acts = clampActs(ctx.acts ?? [], items.filter((i) => i.kind === 'scene').length);
  let committedItems = items.map((i) => ({ ...i }));
  let committedActs = [...acts];
  let panning = null;
  let dragging = null;
  let popovers = [];
  let suppressClickUntil = 0;
  let noticeEl = null;
  let selectedId = null;
  let handleDrag = null;

  const layout = el('div', 'timeline-layout');
  const main = el('div', 'timeline-main');
  const canvas = el('div', 'timeline-canvas');
  canvas.tabIndex = 0;

  canvas.setAttribute('aria-label', 'Timeline canvas — click and hold to pan, wheel to zoom, right-click to add');
  // Initial centering is computed below, once main is in the DOM.
  const world = el('div', 'timeline-world');
  const baseline = el('div', 'timeline-baseline');
  const hint = el('div', 'timeline-empty', 'Right-click the line to add a scene or a note.');
  world.append(baseline);
  canvas.append(world, hint);

  // Ruler: viewport-space strip above the canvas (pan/zoom do not move
  // it; handles are repositioned from world x in applyTransform()).
  const ruler = el('div', 'timeline-ruler');
  const rulerLabels = el('div', 'timeline-ruler-labels');
  const rulerHandles = el('div', 'timeline-ruler-handles');
  ruler.append(rulerLabels, rulerHandles);

  main.append(canvas, ruler);

  const notice = el('div', 'timeline-notice');
  const noticeText = el('span', 'timeline-notice-text');
  const noticeReload = el('button', 'btn small', 'Reload from disk');
  noticeReload.type = 'button';
  noticeReload.addEventListener('click', () => {
    notice.hidden = true;
    if (ctx.onReload) ctx.onReload();
  });
  notice.append(noticeText, noticeReload);
  notice.hidden = true;
  main.append(notice);

  // Inspector: when ctx.panelRoot is given (the app's existing right
  // panel), the Selection / Act balance / Needs attention sections
  // replace its contents — the Metrics/Characters tab panes are hidden
  // (DOM untouched, hidden flags saved) and restored by destroy().
  // Without a panelRoot, fall back to an aside inside the stage.
  let panelEl;
  const panelSavedHidden = [];
  if (ctx.panelRoot) {
    for (const node of ctx.panelRoot.children) panelSavedHidden.push({ node, hidden: node.hidden });
    for (const node of ctx.panelRoot.children) node.hidden = true;
    panelEl = el('div', 'timeline-panel');
    panelEl.setAttribute('aria-label', 'Timeline inspector');
    ctx.panelRoot.append(panelEl);
    layout.append(main);
  } else {
    panelEl = el('aside', 'timeline-side');
    panelEl.setAttribute('aria-label', 'Timeline inspector');
    layout.append(main, panelEl);
  }
  container.append(layout);
  // Center the world on the content so the initial view shows items —
  // and stay neutral on empty timelines. Measured against the canvas
  // column (main), not the whole view: the 340px inspector is a sibling.
  if (refs.pan.x === 0 && refs.pan.y === 0 && items.length > 0) {
    const stageRect = main.getBoundingClientRect();
    const minX = Math.min(...items.map((i) => i.x));
    refs.pan.x = (stageRect.width || 700) * 0.22 - minX * refs.zoom;
    refs.pan.y = 0;
  }
  const missingTitles = ctx.missingTitles instanceof Set ? ctx.missingTitles : new Set();

  function metaFor(item) {
    if (!ctx.sceneMeta || item.kind !== 'scene') return null;
    const key = String(item.title).toLowerCase();
    if (ctx.sceneMeta instanceof Map) return ctx.sceneMeta.get(key) ?? null;
    return ctx.sceneMeta[key] ?? null;
  }

  function isMissing(item) {
    return item.kind === 'scene' && (missingTitles.has(String(item.title).toLowerCase()) || metaFor(item)?.missing === true);
  }

  // Scenes sorted by x (file order breaks ties) — the one ordering for
  // numbering, act assignment, and balance.
  function sortedScenes() {
    return items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => item.kind === 'scene')
      .sort((a, b) => (a.item.x - b.item.x) || (a.idx - b.idx))
      .map(({ item }) => item);
  }

  function actSegments() {
    const scenes = sortedScenes();
    const bounds = [0, ...acts, scenes.length];
    const segments = [];
    for (let i = 0; i + 1 < bounds.length; i++) {
      const segmentScenes = scenes.slice(bounds[i], bounds[i + 1]);
      let words = 0;
      let done = 0;
      for (const s of segmentScenes) {
        const meta = metaFor(s);
        words += meta?.wordCount ?? 0;
        if (meta && timelineStatus(meta.status).cls === 'is-done') done++;
      }
      segments.push({ name: `Act ${romanNumeral(i + 1)}`, scenes: segmentScenes, words, done });
    }
    return segments;
  }

  function boundaryWorldX(breakValue) {
    const scenes = sortedScenes();
    if (breakValue < 1 || breakValue >= scenes.length) {
      return scenes.length ? scenes[Math.min(Math.max(breakValue - 1, 0), scenes.length - 1)].x : 0;
    }
    return (scenes[breakValue - 1].x + scenes[breakValue].x) / 2;
  }

  function applyTransform() {
    world.style.transform = `translate(${refs.pan.x}px, ${refs.pan.y}px) scale(${refs.zoom})`;
    updateActVisuals();
    if (ctx.onPanZoom) ctx.onPanZoom({ zoom: refs.zoom, pan: { ...refs.pan } });
  }

  // Handles and ruler labels are rebuilt only when the act count
  // changes; positioning happens on every transform.
  function syncHandles() {
    if (rulerHandles.children.length === acts.length && rulerLabels.children.length === acts.length + 1) return;
    rulerHandles.innerHTML = '';
    rulerLabels.innerHTML = '';
    for (const seg of actSegments()) {
      rulerLabels.append(el('div', 'timeline-ruler-label'));
    }
    acts.forEach((breakValue, index) => {
      const handle = el('button', 'timeline-act-handle');
      handle.type = 'button';
      handle.dataset.actIndex = String(index);
      handle.setAttribute('aria-label', `Act ${romanNumeral(index + 1)} / Act ${romanNumeral(index + 2)} divider — drag, or use arrow keys`);
      handle.addEventListener('pointerdown', (e) => onHandlePointerDown(e, index));
      handle.addEventListener('keydown', (e) => onHandleKeydown(e, index));
      rulerHandles.append(handle);
    });
  }

  function updateActVisuals() {
    const rect = canvas.getBoundingClientRect();
    const screenX = (worldX) => refs.pan.x + worldX * refs.zoom;
    acts.forEach((breakValue, index) => {
      const handle = rulerHandles.children[index];
      if (!handle) return;
      handle.style.left = `${screenX(boundaryWorldX(breakValue))}px`;
      handle.style.transform = 'translateX(-50%)';
    });
    const segments = actSegments();
    const labelEls = rulerLabels.children;
    segments.forEach((seg, i) => {
      const labelEl = labelEls[i];
      if (!labelEl) return;
      const scenes = seg.scenes;
      const leftWorld = i === 0
        ? (scenes[0] ? scenes[0].x - 170 : 0)
        : boundaryWorldX(acts[i - 1]);
      const rightWorld = i === segments.length - 1
        ? (scenes.length ? scenes[scenes.length - 1].x + 170 : 0)
        : boundaryWorldX(acts[i]);
      const left = screenX(leftWorld);
      const width = screenX(rightWorld) - left;
      labelEl.style.left = `${left}px`;
      labelEl.style.width = `${Math.max(width, 0)}px`;
      labelEl.hidden = width < RULER_LABEL_MIN_WIDTH || scenes.length === 0;
      const sceneWord = scenes.length === 1 ? 'scene' : 'scenes';
      labelEl.textContent = `${seg.name} · ${scenes.length} ${sceneWord} · ${fmtWords(seg.words)}`;
    });
  }

  function renderActDividers() {
    world.querySelectorAll('.timeline-act-divider').forEach((d) => d.remove());
    for (const breakValue of acts) {
      const divider = el('div', 'timeline-act-divider');
      divider.style.left = `${boundaryWorldX(breakValue)}px`;
      world.append(divider);
    }
  }

  function statusPill(status) {
    const mapped = timelineStatus(status);
    const pill = el('span', `timeline-status ${mapped.cls}`, mapped.text);
    return pill;
  }

  // Lanes: scenes occupy their above/below lane; notes sit on the
  // baseline itself, so they only ever neighbour other notes — an
  // above-scene must not block a note drag (or a new note's placement).
  function laneItems(item) {
    if (item.kind === 'note') return items.filter((i) => i.kind === 'note' && i.id !== item.id);
    return items.filter((i) => i.kind === 'scene' && i.side === item.side && i.id !== item.id);
  }

  function clampNewX(x, kind, side) {
    const same = items
      .filter((i) => kind === 'note' ? i.kind === 'note' : i.kind === 'scene' && i.side === side)
      .sort((a, b) => a.x - b.x);
    let min = -Infinity;
    let max = Infinity;
    for (const i of same) {
      if (i.x <= x) min = Math.max(min, i.x + MIN_GAP);
      else max = Math.min(max, i.x - MIN_GAP);
    }
    return clamp(x, min, max);
  }

  function dragBounds(item) {
    let min = -Infinity;
    let max = Infinity;
    for (const i of laneItems(item).sort((a, b) => a.x - b.x)) {
      if (i.x <= item.x) min = Math.max(min, i.x + MIN_GAP);
      else max = Math.min(max, i.x - MIN_GAP);
    }
    return { min, max };
  }

  function render() {
    world.querySelectorAll('.timeline-item-wrap').forEach((w) => w.remove());
    const ranked = new Map();
    sortedScenes().forEach((s, i) => ranked.set(s.id, i + 1));
    for (const item of items) {
      const wrap = el('div', `timeline-item-wrap side-${item.side}`);
      wrap.style.left = `${item.x}px`;
      wrap.dataset.id = item.id;

      if (item.kind === 'scene') {
        wrap.append(el('div', 'timeline-connector'));
      }

      const card = el('button', `timeline-item kind-${item.kind}`);
      card.type = 'button';
      card.dataset.id = item.id;
      if (selectedId === item.id) card.classList.add('is-selected');
      const missing = isMissing(item);
      if (item.kind === 'scene') {
        const meta = metaFor(item);
        const rank = ranked.get(item.id) ?? 0;
        const statusEl = statusPill(meta?.status);
        const status = timelineStatus(meta?.status);
        const header = el('span', 'timeline-card-head');
        header.append(el('span', 'timeline-num', String(rank).padStart(2, '0')), el('span', 'timeline-kind', 'Scene'), statusEl);
        card.append(header, el('strong', 'timeline-title', item.title));
        const excerptText = meta?.synopsis || meta?.excerpt || '';
        if (excerptText) card.append(el('p', 'timeline-excerpt', excerptText));
        const metaRow = el('span', 'timeline-meta');
        const words = fmtWords(meta?.wordCount ?? 0);
        const edited = shortDate(meta?.mtimeMs);
        metaRow.textContent = edited ? `${words} · Edited ${edited}` : words;
        card.append(metaRow);
        if (status.cls === 'is-done') card.classList.add('is-done');
        if (missing) {
          card.classList.add('is-missing');
          card.append(el('span', 'timeline-missing', 'missing'));
        }
        card.setAttribute('aria-label', `Scene ${rank}: ${item.title}, ${status.text}${missing ? ', missing' : ''}`);
      } else {
        // Sticky-note icon: square with a curled bottom-right corner.
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        icon.setAttribute('viewBox', '0 0 16 16');
        icon.setAttribute('class', 'timeline-note-icon');
        icon.setAttribute('aria-hidden', 'true');
        const body = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        body.setAttribute('d', 'M2 2 H14 V9.5 L9.5 14 H2 Z');
        body.setAttribute('fill', 'none');
        body.setAttribute('stroke', 'currentColor');
        body.setAttribute('stroke-width', '1.5');
        body.setAttribute('stroke-linejoin', 'round');
        const fold = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        fold.setAttribute('d', 'M9.5 14 V9.5 H14');
        fold.setAttribute('fill', 'none');
        fold.setAttribute('stroke', 'currentColor');
        fold.setAttribute('stroke-width', '1.5');
        fold.setAttribute('stroke-linejoin', 'round');
        icon.append(body, fold);
        card.append(icon, el('span', 'timeline-note-text', item.text));
        card.setAttribute('aria-label', `Note: ${item.text}`);
      }
      wrap.append(card);
      world.append(wrap);
    }
    hint.hidden = items.length > 0;
    renderActDividers();
    syncHandles();
    // syncHandles early-returns when the handle count is unchanged, so
    // reposition handles here on every render — otherwise the GET swap
    // (setItems) moves the dividers but leaves handles at seed positions
    // until the next pan or grab.
    updateActVisuals();
    renderPanel();
  }

  function renderPanel() {
    panelEl.innerHTML = '';
    const selection = el('section', 'timeline-panel-section');
    selection.append(el('h2', 'timeline-panel-heading', 'Selection'));
    const selected = selectedId ? items.find((i) => i.id === selectedId) : null;
    if (!selected) {
      selection.append(el('p', 'timeline-panel-empty', 'Select a scene or note pill to inspect it.'));
    } else if (selected.kind === 'scene') {
      const meta = metaFor(selected);
      const missing = isMissing(selected);
      selection.append(el('h3', 'timeline-panel-title', selected.title));
      selection.append(statusPill(meta?.status));
      const excerptText = meta?.synopsis || meta?.excerpt || '';
      if (excerptText) selection.append(el('p', 'timeline-panel-excerpt', excerptText));
      const rows = [
        ['Words', fmtWords(meta?.wordCount ?? 0)],
        ['Last edited', shortDate(meta?.mtimeMs) ?? '—'],
        ['Side', selected.side === 'above' ? 'Above' : 'Below'],
        ['Characters', (meta?.characters || []).map((c) => (typeof c === 'string' ? c : c.title)).filter(Boolean).join(', ') || '—'],
      ];
      const dl = el('dl', 'timeline-panel-rows');
      for (const [term, value] of rows) {
        dl.append(el('dt', null, term), el('dd', null, value));
      }
      selection.append(dl);
      const actions = el('div', 'timeline-panel-actions');
      const openBtn = el('button', 'btn primary small', 'Open in editor');
      openBtn.type = 'button';
      openBtn.disabled = missing;
      openBtn.addEventListener('click', () => openSceneItem(selected));
      const flipBtn = el('button', 'btn small', 'Flip above/below');
      flipBtn.type = 'button';
      flipBtn.addEventListener('click', () => {
        selected.side = selected.side === 'above' ? 'below' : 'above';
        render();
        commit();
      });
      actions.append(openBtn, flipBtn);
      selection.append(actions);
    } else {
      const textarea = el('textarea', 'timeline-panel-note-input');
      textarea.maxLength = 500;
      textarea.value = selected.text;
      textarea.setAttribute('aria-label', 'Note text');
      const actions = el('div', 'timeline-panel-actions');
      const saveBtn = el('button', 'btn primary small', 'Save');
      saveBtn.type = 'button';
      const cancelBtn = el('button', 'btn small', 'Cancel');
      cancelBtn.type = 'button';
      saveBtn.addEventListener('click', () => {
        const text = textarea.value.trim();
        if (!text) return;
        selected.text = text;
        commit();
      });
      cancelBtn.addEventListener('click', () => renderPanel());
      actions.append(saveBtn, cancelBtn);
      selection.append(textarea, actions);
    }
    panelEl.append(selection);

    const balance = el('section', 'timeline-panel-section');
    balance.append(el('h2', 'timeline-panel-heading', 'Act balance'));
    const segments = actSegments();
    const maxWords = Math.max(0, ...segments.map((s) => s.words));
    for (const seg of segments) {
      const row = el('div', 'timeline-balance-row');
      const label = el('div', 'timeline-balance-label');
      label.append(el('span', 'timeline-balance-name', seg.name));
      label.append(el('span', 'timeline-balance-meta', `${fmtWords(seg.words)} · ${seg.done}/${seg.scenes.length} done`));
      const bar = el('div', 'timeline-balance-bar');
      const fill = el('i', 'timeline-balance-fill');
      fill.style.width = maxWords > 0 ? `${(seg.words / maxWords) * 100}%` : '0%';
      bar.append(fill);
      row.append(label, bar);
      balance.append(row);
    }
    panelEl.append(balance);

    const attention = el('section', 'timeline-panel-section');
    attention.append(el('h2', 'timeline-panel-heading', 'Needs attention'));
    const entries = [];
    for (const scene of sortedScenes()) {
      if (isMissing(scene)) entries.push({ text: `${scene.title} is missing — restore or re-add the scene`, id: scene.id });
    }
    for (const scene of sortedScenes()) {
      if (!isMissing(scene) && (metaFor(scene)?.wordCount ?? 0) === 0) entries.push({ text: `${scene.title} is unwritten`, id: scene.id });
    }
    if (segments.length >= 2) {
      const thickest = Math.max(...segments.map((s) => s.words));
      const thinnest = segments.reduce((a, b) => (b.words < a.words ? b : a), segments[0]);
      if (thickest > 0 && thinnest.words < thickest / 2 && thinnest.scenes[0]) {
        entries.push({ text: `${thinnest.name} is the thinnest`, id: thinnest.scenes[0].id });
      }
    }
    if (entries.length === 0) {
      attention.append(el('p', 'timeline-panel-empty', 'Nothing needs attention.'));
    } else {
      for (const entry of entries.slice(0, 6)) {
        const btn = el('button', 'timeline-attention-item', entry.text);
        btn.type = 'button';
        btn.addEventListener('click', () => {
          selectItem(entry.id);
          const item = items.find((i) => i.id === entry.id);
          if (item) {
            refs.pan.x = canvas.clientWidth / 2 - item.x * refs.zoom;
            refs.pan.y = 0;
            applyTransform();
          }
        });
        attention.append(btn);
      }
    }
    panelEl.append(attention);
  }

  function selectItem(id) {
    selectedId = id;
    world.querySelectorAll('.timeline-item').forEach((card) => {
      card.classList.toggle('is-selected', card.dataset.id === id);
    });
    renderPanel();
  }

  function clearSelection() {
    if (!selectedId) return;
    selectedId = null;
    world.querySelectorAll('.timeline-item').forEach((card) => card.classList.remove('is-selected'));
    renderPanel();
  }

  function showNotice(message) {
    noticeEl = notice;
    noticeText.textContent = message;
    notice.hidden = false;
  }

  function hideNotice() { notice.hidden = true; }

  // ---- popover shell (transient, body-appended, click-outside + Escape close) ----
  function openPopover(node) {
    closePopovers();
    document.body.append(node);
    requestAnimationFrame(() => { node.style.opacity = '1'; });
    const onOutside = (e) => { if (!node.contains(e.target)) closePopovers(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closePopovers(); } };
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    popovers.push({ node, onOutside, onKey });
  }

  function closePopovers() {
    for (const p of popovers) {
      if (p.node.parentNode) p.node.parentNode.removeChild(p.node);
      document.removeEventListener('pointerdown', p.onOutside, true);
      document.removeEventListener('keydown', p.onKey, true);
    }
    popovers = [];
  }

  function closePopover() { closePopovers(); }

  function menuButton(label, onClick, disabled) {
    const btn = el('button', 'menu-item', label);
    btn.type = 'button';
    btn.textContent = label;
    if (disabled) btn.disabled = true;
    btn.addEventListener('click', () => { closePopovers(); onClick(); });
    return btn;
  }

  function openMenuAt(x, y, build) {
    const menu = el('div', 'menu timeline-menu');
    menu.setAttribute('role', 'menu');
    build(menu);
    positionMenu(menu, x, y);
    openPopover(menu);
  }

  function positionMenu(menu, x, y) {
    menu.style.position = 'fixed';
    menu.style.left = '0px';
    menu.style.top = '0px';
    document.body.append(menu);
    menu.style.opacity = '0';
    const rect = menu.getBoundingClientRect();
    const left = clamp(x, 8, window.innerWidth - rect.width - 8);
    const top = clamp(y, 8, window.innerHeight - rect.height - 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    requestAnimationFrame(() => { menu.style.opacity = '1'; });
  }

  // ---- commits ----
  // Commits chain onto one in-flight promise: each starts only after the
  // previous settles, so it reads the mtime the previous commit stored.
  // A commit queued while another runs reads the newest items/acts when
  // it starts — two quick arrow presses make two ordered PUTs, not a 409.
  let commitChain = Promise.resolve();
  function commit() {
    const run = commitChain.then(() => doCommit());
    commitChain = run.catch(() => {});
    return run;
  }

  async function doCommit() {
    // Removing a scene can strand a break out of range — clamp before
    // the write so the whole-file refusal never fires on a user action.
    const clamped = clampActs(acts, sortedScenes().length);
    if (clamped.length !== acts.length || clamped.some((v, i) => v !== acts[i])) {
      acts = clamped;
      renderActDividers();
      updateActVisuals();
    }
    const result = await ctx.onCommit(items.map((i) => ({ ...i })), [...acts]);
    if (result && result.ok) {
      committedItems = items.map((i) => ({ ...i }));
      committedActs = [...acts];
      hideNotice();
      render();
      return result;
    }
    if (result && result.reason === 'stale-mtime') {
      items = committedItems.map((i) => ({ ...i }));
      acts = [...committedActs];
      render();
      showNotice(result.message || 'The timeline changed since it was read. Reload before saving.');
      ctx.setStatus(result.message || 'The timeline changed since it was read. Reload before saving.');
      return result;
    }
    showNotice((result && result.message) || 'Could not save the timeline.');
    ctx.setStatus((result && result.message) || 'Could not save the timeline.');
    return result;
  }

  // ---- item behavior ----
  function openSceneItem(item) {
    if (isMissing(item)) {
      ctx.setStatus(`"${item.title}" is missing from the vault — cannot open it.`);
      return;
    }
    const path = ctx.scenePathFor ? ctx.scenePathFor(item.title) : null;
    if (path) ctx.onOpenScene(path);
  }

  function addNoteAt(x) {
    const pop = el('div', 'timeline-note-popover');
    const heading = el('div', 'timeline-note-popover-title', 'New note');
    const textarea = el('textarea', 'timeline-note-input');
    textarea.maxLength = 500;
    textarea.placeholder = 'Note text…';
    textarea.setAttribute('aria-label', 'New note text');
    const error = el('div', 'timeline-note-error');
    error.hidden = true;
    const actions = el('div', 'timeline-note-actions');
    const addBtn = el('button', 'btn primary small', 'Add note');
    addBtn.type = 'button';
    const cancelBtn = el('button', 'btn small', 'Cancel');
    cancelBtn.type = 'button';
    function showError(message) {
      error.textContent = message;
      error.hidden = false;
      textarea.focus();
    }
    function submit() {
      const text = textarea.value.trim();
      if (!text) { showError('Note text is required.'); return; }
      const item = {
        id: crypto.randomUUID(),
        kind: 'note',
        text,
        x: clampNewX(x, 'note', 'above'),
        side: 'above',
        createdAt: new Date().toISOString(),
      };
      items.push(item);
      closePopover();
      commit();
    }
    addBtn.addEventListener('click', submit);
    cancelBtn.addEventListener('click', () => closePopover());
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
    });
    actions.append(addBtn, cancelBtn);
    pop.append(heading, textarea, error, actions);
    pop.style.position = 'fixed';
    pop.style.left = `${clamp(window.innerWidth / 2 - 132, 8, window.innerWidth - 264)}px`;
    pop.style.top = `${clamp(window.innerHeight / 2 - 80, 8, window.innerHeight - 200)}px`;
    openPopover(pop);
    requestAnimationFrame(() => textarea.focus());
  }

  function addSceneAt(x) {
    const pop = el('div', 'menu menu-prompt timeline-menu-prompt');
    pop.setAttribute('role', 'menu');
    const existing = (ctx.existingSceneTitles || []).filter((t) => {
      const q = String(t).trim().toLowerCase();
      return q && !items.some((i) => i.kind === 'scene' && String(i.title).toLowerCase() === q);
    });
    let list = null;
    const existingLabel = el('div', 'timeline-scene-label', existing.length
      ? 'Add an existing scene'
      : 'All scenes are on the line');
    pop.append(existingLabel);
    if (existing.length) {
      list = el('div', 'timeline-scene-list');
      for (const title of existing) {
        const choice = el('button', 'menu-item timeline-scene-choice', title);
        choice.type = 'button';
        choice.addEventListener('click', () => {
          const item = {
            id: `scene:${String(title).trim().toLowerCase()}`,
            kind: 'scene',
            title: String(title).trim(),
            x: clampNewX(x, 'scene', 'above'),
            side: 'above',
            createdAt: new Date().toISOString(),
          };
          items.push(item);
          closePopover();
          commit();
        });
        list.append(choice);
      }
      pop.append(list);
    }
    const divider = el('div', 'menu-divider');
    pop.append(divider);
    const label = el('label', 'timeline-scene-label', 'New scene');
    label.setAttribute('for', 'timeline-scene-input');
    const input = el('input', 'menu-input');
    input.type = 'text';
    input.id = 'timeline-scene-input';
    input.maxLength = 80;
    input.placeholder = 'New scene title (1–80 characters)';
    input.setAttribute('aria-label', 'New scene title');
    const error = el('div', 'menu-error');
    error.hidden = true;
    const actions = el('div', 'menu-actions');
    const addBtn = el('button', 'btn primary small', 'Create scene');
    addBtn.type = 'button';
    const cancelBtn = el('button', 'btn small', 'Cancel');
    cancelBtn.type = 'button';
    async function submit() {
      const value = input.value.trim();
      if (!value) { error.textContent = 'Title is required.'; error.hidden = false; input.focus(); return; }
      addBtn.disabled = true;
      cancelBtn.disabled = true;
      const result = await ctx.onAddScene(value);
      addBtn.disabled = false;
      cancelBtn.disabled = false;
      if (!result || !result.ok) {
        error.textContent = (result && result.message) || 'The scene could not be added.';
        error.hidden = false;
        input.focus();
        return;
      }
      const item = {
        id: `scene:${value.toLowerCase()}`,
        kind: 'scene',
        title: value,
        x: clampNewX(x, 'scene', 'above'),
        side: 'above',
        createdAt: new Date().toISOString(),
      };
      items.push(item);
      closePopover();
      commit();
    }
    addBtn.addEventListener('click', submit);
    cancelBtn.addEventListener('click', () => { cancelBtn.disabled = false; closePopover(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      if (e.key === 'Escape') { e.stopPropagation(); closePopover(); }
    });
    actions.append(addBtn, cancelBtn);
    pop.append(label, input, error, actions);
    positionMenu(pop, window.innerWidth / 2 - 132, window.innerHeight / 2 - 60);
    openPopover(pop);
    requestAnimationFrame(() => {
      if (existing.length) list.querySelector('.timeline-scene-choice')?.focus();
      else input.focus();
    });
  }

  function removeItemConfirm(item) {
    const pop = el('div', 'menu timeline-confirm');
    pop.setAttribute('role', 'menu');
    const text = el('div', 'timeline-confirm-text');
    text.textContent = item.kind === 'scene'
      ? 'Removes this timeline entry only — the scene file is not touched.'
      : 'Removes this note.';
    const actions = el('div', 'menu-actions');
    const removeBtn = el('button', 'btn danger small', 'Remove');
    removeBtn.type = 'button';
    const keepBtn = el('button', 'btn small', 'Keep');
    keepBtn.type = 'button';
    removeBtn.addEventListener('click', () => {
      items = items.filter((i) => i.id !== item.id);
      committedItems = committedItems.filter((i) => i.id !== item.id);
      if (selectedId === item.id) selectedId = null;
      closePopover();
      render();
      commit();
    });
    keepBtn.addEventListener('click', () => closePopover());
    actions.append(removeBtn, keepBtn);
    pop.append(text, actions);
    positionMenu(pop, window.innerWidth / 2 - 150, window.innerHeight / 2 - 70);
    openPopover(pop);
  }

  // ---- act handle drag / keys ----
  function breakBounds(index) {
    const sceneCount = sortedScenes().length;
    const lo = (index > 0 ? acts[index - 1] : 0) + 1;
    const hi = (index < acts.length - 1 ? acts[index + 1] : sceneCount) - 1;
    return { lo, hi };
  }

  function snapBreak(worldX, index) {
    const scenes = sortedScenes();
    const { lo, hi } = breakBounds(index);
    let best = clamp(acts[index], lo, hi);
    let bestDist = Infinity;
    for (let k = lo; k <= hi; k++) {
      const mid = (scenes[k - 1].x + scenes[k].x) / 2;
      const dist = Math.abs(worldX - mid);
      if (dist < bestDist) { bestDist = dist; best = k; }
    }
    return best;
  }

  function refreshActVisuals() {
    renderActDividers();
    updateActVisuals();
    renderPanel();
  }

  function onHandlePointerDown(e, index) {
    if (e.button !== 0) return;
    // No preventDefault and no pointer capture here — both kill the
    // follow-up pointer events (see docs/discovery/DISCOVERY_timeline.md).
    const handleEl = e.currentTarget;
    handleDrag = { index, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, startValue: acts[index], moved: false, captured: false };
    const onMove = (ev) => {
      if (!handleDrag || ev.pointerId !== handleDrag.pointerId) return;
      if (!handleDrag.moved && Math.hypot(ev.clientX - handleDrag.startX, ev.clientY - handleDrag.startY) >= DRAG_THRESHOLD) {
        handleDrag.moved = true;
        if (!handleDrag.captured) {
          handleDrag.captured = true;
          try { handleEl.setPointerCapture(handleDrag.pointerId); } catch {}
        }
      }
      if (!handleDrag.moved) return;
      const rect = canvas.getBoundingClientRect();
      const worldX = (ev.clientX - rect.left - refs.pan.x) / refs.zoom;
      const next = snapBreak(worldX, handleDrag.index);
      if (next !== acts[handleDrag.index]) {
        acts[handleDrag.index] = next;
        refreshActVisuals();
      }
    };
    const onUp = (ev) => {
      if (!handleDrag || ev.pointerId !== handleDrag.pointerId) return;
      const drag = handleDrag;
      handleDrag = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (drag.moved && acts[drag.index] !== drag.startValue) commit();
    };
    const onCancel = (ev) => {
      if (!handleDrag || ev.pointerId !== handleDrag.pointerId) return;
      acts[handleDrag.index] = handleDrag.startValue;
      handleDrag = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      refreshActVisuals();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function onHandleKeydown(e, index) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const { lo, hi } = breakBounds(index);
    const next = clamp(acts[index] + (e.key === 'ArrowRight' ? 1 : -1), lo, hi);
    if (next === acts[index]) return;
    acts[index] = next;
    refreshActVisuals();
    commit().then(() => {
      rulerHandles.querySelector(`.timeline-act-handle[data-act-index="${index}"]`)?.focus();
    });
  }

  // ---- pointer orchestration ----
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    const card = e.target.closest('.timeline-item');
    if (card) {
      const id = card.dataset.id;
      const item = items.find((i) => i.id === id);
      if (!item) return;
      const rect = canvas.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - refs.pan.x) / refs.zoom;
      const { min, max } = dragBounds(item);
      dragging = {
        id,
        item,
        grabOffset: worldX - item.x,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        pointerId: e.pointerId,
        min, max,
      };
      return;
    }
    // pan on empty background
    e.preventDefault();
    panning = { startX: e.clientX, startY: e.clientY, startPan: { ...refs.pan }, moved: false };
    canvas.classList.add('is-panning');
    try { canvas.setPointerCapture(e.pointerId); } catch {}
  });

  canvas.addEventListener('pointermove', (e) => {
    if (dragging) {
      const dx = e.clientX - dragging.startX;
      const dy = e.clientY - dragging.startY;
      if (!dragging.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
        dragging.moved = true;
        canvas.classList.add('is-dragging');
        // capture only once the drag is committed to real movement —
        // capturing at press time retargets the follow-up click to the
        // canvas wrapper and kills the click path
        try { canvas.setPointerCapture(dragging.pointerId); } catch {}
      }
      if (dragging.moved) {
        const rect = canvas.getBoundingClientRect();
        const worldX = (e.clientX - rect.left - refs.pan.x) / refs.zoom;
        const rawX = worldX - dragging.grabOffset;
        const clamped = clamp(rawX, dragging.min, dragging.max);
        dragging.item.x = clamped;
        const wrap = world.querySelector(`.timeline-item-wrap[data-id="${CSS.escape(dragging.item.id)}"]`);
        if (wrap) wrap.style.left = `${clamped}px`;
        return;
      }
    }
    if (panning) {
      if (!panning.moved && Math.hypot(e.clientX - panning.startX, e.clientY - panning.startY) >= DRAG_THRESHOLD) panning.moved = true;
      // Horizontal only: the baseline stays centred vertically.
      refs.pan.x = panning.startPan.x + (e.clientX - panning.startX);
      applyTransform();
    }
  });

  function endPointer(e) {
    if (dragging) {
      const d = dragging;
      dragging = null;
      canvas.classList.remove('is-dragging');
      if (d.moved) {
        suppressClickUntil = Date.now() + 250;
        commit();
      }
      return;
    }
    if (panning) {
      const moved = panning.moved;
      panning = null;
      canvas.classList.remove('is-panning');
      if (moved) suppressClickUntil = Date.now() + 250;
      applyTransform();
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) return;
    const card = e.target.closest('.timeline-item');
    if (card) {
      const item = items.find((i) => i.id === card.dataset.id);
      if (item) selectItem(item.id);
      return;
    }
    clearSelection();
  });

  canvas.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const card = e.target.closest('.timeline-item');
    if (!card) return;
    const item = items.find((i) => i.id === card.dataset.id);
    if (!item) return;
    e.preventDefault();
    if (item.kind === 'scene') openSceneItem(item);
    else selectItem(item.id);
  });

  canvas.addEventListener('dblclick', (e) => {
    const card = e.target.closest('.timeline-item');
    if (!card) return;
    const item = items.find((i) => i.id === card.dataset.id);
    if (!item) return;
    item.side = item.side === 'above' ? 'below' : 'above';
    render();
    commit();
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;
    const worldX = (cursorX - refs.pan.x) / refs.zoom;
    refs.zoom = clamp(refs.zoom * Math.exp(-e.deltaY * WHEEL_K), MIN_ZOOM, MAX_ZOOM);
    // Horizontal anchor only: pan.y never moves, so the baseline
    // stays centred vertically at every zoom.
    refs.pan.x = cursorX - worldX * refs.zoom;
    applyTransform();
  }, { passive: false });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const card = e.target.closest('.timeline-item');
    if (card) {
      const item = items.find((i) => i.id === card.dataset.id);
      if (!item) return;
      openMenuAt(e.clientX, e.clientY, (menu) => {
        menu.append(menuButton('Remove from timeline…', () => removeItemConfirm(item)));
      });
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - refs.pan.x) / refs.zoom;
    openMenuAt(e.clientX, e.clientY, (menu) => {
      menu.append(
        menuButton('Add scene…', () => addSceneAt(worldX)),
        menuButton('Add note…', () => addNoteAt(worldX)),
      );
    });
  });

  // ---- boot ----
  render();
  applyTransform();

  return {
    canvas,
    layout,
    destroy() {
      closePopovers();
      if (ctx.panelRoot) {
        panelEl.remove();
        for (const { node, hidden } of panelSavedHidden) node.hidden = hidden;
      }
      layout.remove();
      container.innerHTML = '';
    },
    getItems: () => items.map((i) => ({ ...i })),
    getActs: () => [...acts],
    refresh() { render(); },
    setItems(fresh, freshActs) {
      items = fresh.map((i) => ({ ...i }));
      if (freshActs !== undefined) acts = clampActs(freshActs, sortedScenes().length);
      committedItems = items.map((i) => ({ ...i }));
      committedActs = [...acts];
      if (selectedId && !items.some((i) => i.id === selectedId)) selectedId = null;
      render();
    },
    refs,
  };
}
