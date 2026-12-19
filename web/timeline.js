/**
 * timeline.js — the timeline canvas.
 *
 * One module owns the whole concept: the pan/zoom world, the baseline,
 * item placement above/below it, item dragging along the line with
 * no-overlap clamping, the right-click menus (add scene/note on empty
 * canvas, remove-from-timeline on an item), side flip on double-click, and
 * the in-memory render. It never touches the network or the filesystem —
 * all reads/writes go through callbacks the app injects (onCommit,
 * onAddScene, onOpenScene), and all status text goes through setStatus.
 *
 * Coordinate model: items carry x in unzoomed world px (baseline at y=0);
 * zoom never mutates stored coordinates. The canvas keeps an invisible
 * infinite world so pan bounds are never needed. Menus/popovers live on
 * the document body and are torn down with the canvas.
 *
 * Usage (mountTimeline is called per view switch):
 *   const view = mountTimeline(container, { project, missingTitles, items, zoom, pan,
 *                                           onCommit, onAddScene, onOpenScene, setStatus, onReload });
 *   // returns { destroy(), getItems(), refresh(), refs }
 */

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const WHEEL_K = 0.0015;
const ITEM_WIDTH = 200;
const GAP_MARGIN = 12;
const DRAG_THRESHOLD = 4;
const MIN_GAP = ITEM_WIDTH + GAP_MARGIN;

export function seedTimeline(scenes) {
  return scenes.map((s, i) => ({
    id: `scene:${s.title.toLowerCase()}`,
    kind: 'scene',
    title: s.title,
    x: 300 + i * 340,
    side: i % 2 === 0 ? 'above' : 'below',
    createdAt: null,
  }));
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

export function mountTimeline(container, ctx) {
  const refs = { zoom: ctx.zoom ?? 1, pan: ctx.pan ? { ...ctx.pan } : { x: 0, y: 0 } };
  let items = (ctx.items || []).map((i) => ({ ...i }));
  let committedItems = items.map((i) => ({ ...i }));
  let panning = null;
  let dragging = null;
  let popovers = [];
  let suppressClickUntil = 0;
  let lastDblClickAt = 0;
  let noticeEl = null;

  const canvas = el('div', 'timeline-canvas');
  canvas.tabIndex = 0;
  // Center the world on the content so the initial view shows items —
  // and stay neutral on empty timelines.
  if (refs.pan.x === 0 && refs.pan.y === 0 && items.length > 0) {
    const stageRect = container.getBoundingClientRect();
    const minX = Math.min(...items.map((i) => i.x));
    refs.pan.x = (stageRect.width || 700) * 0.22 - minX * refs.zoom;
    refs.pan.y = 0;
  }
  canvas.setAttribute('aria-label', 'Timeline canvas — click and hold to pan, wheel to zoom, right-click to add');
  const world = el('div', 'timeline-world');
  const baseline = el('div', 'timeline-baseline');
  const hint = el('div', 'timeline-empty', 'Right-click the line to add a scene or a note.');
  world.append(baseline);
  canvas.append(world, hint);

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

  container.append(canvas, notice);
  const missingTitles = ctx.missingTitles instanceof Set ? ctx.missingTitles : new Set();

  function applyTransform() {
    world.style.transform = `translate(${refs.pan.x}px, ${refs.pan.y}px) scale(${refs.zoom})`;
    if (ctx.onPanZoom) ctx.onPanZoom({ zoom: refs.zoom, pan: { ...refs.pan } });
  }

  function clampNewX(x, side) {
    const same = items.filter((i) => i.side === side).sort((a, b) => a.x - b.x);
    let min = -Infinity;
    let max = Infinity;
    for (const i of same) {
      if (i.x <= x) min = Math.max(min, i.x + MIN_GAP);
      else max = Math.min(max, i.x - MIN_GAP);
    }
    return clamp(x, min, max);
  }

  function sameSideNeighbors(item) {
    const same = items.filter((i) => i.side === item.side && i.id !== item.id).sort((a, b) => a.x - b.x);
    let prev = null;
    let next = null;
    for (const i of same) {
      if (i.x <= item.x) prev = i;
      else if (!next) next = i;
    }
    return { prev, next };
  }

  function render() {
    world.querySelectorAll('.timeline-item-wrap').forEach((w) => w.remove());
    for (const item of items) {
      const wrap = el('div', `timeline-item-wrap side-${item.side}`);
      wrap.style.left = `${item.x}px`;
      wrap.dataset.id = item.id;

      const connector = el('div', 'timeline-connector');
      wrap.append(connector);

      const isMissing = item.kind === 'scene' && missingTitles.has(item.title.toLowerCase());
      const card = el('button', `timeline-item kind-${item.kind}`);
      card.type = 'button';
      card.dataset.id = item.id;
      card.setAttribute('aria-label', item.kind === 'scene' ? `Scene: ${item.title}` : 'Note');
      if (item.kind === 'scene') {
        const kind = el('span', 'timeline-kind', 'Scene');
        const title = el('strong', 'timeline-title', item.title);
        card.append(kind, title);
        if (isMissing) card.append(el('span', 'timeline-missing', 'missing'));
      } else {
        card.append(el('span', 'timeline-kind', 'Note'));
        card.append(el('span', 'timeline-note-text', item.text));
      }
      if (isMissing) card.classList.add('is-missing');
      wrap.append(card);
      world.append(wrap);
    }
    hint.hidden = items.length > 0;
  }

  function showNotice(message) {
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
      document.body.removeChild(p.node);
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
    document.body.append(menu); // not needed post-openPopover; kept for x/y measuring
    menu.style.opacity = '0';
    const rect = menu.getBoundingClientRect();
    const left = clamp(x, 8, window.innerWidth - rect.width - 8);
    const top = clamp(y, 8, window.innerHeight - rect.height - 8);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    requestAnimationFrame(() => { menu.style.opacity = '1'; });
  }

  // ---- commits ----
  async function commit() {
    const result = await ctx.onCommit(items.map((i) => ({ ...i })));
    if (result && result.ok) {
      committedItems = items.map((i) => ({ ...i }));
      hideNotice();
      render();
      return result;
    }
    if (result && result.reason === 'stale-mtime') {
      items = committedItems.map((i) => ({ ...i }));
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
    const path = ctx.scenePathFor ? ctx.scenePathFor(item.title) : null;
    if (missingTitles.has(item.title.toLowerCase())) {
      ctx.setStatus(`"${item.title}" is missing from the vault — cannot open it.`);
      return;
    }
    if (path) ctx.onOpenScene(path);
  }

  function editNoteItem(item) {
    const card = world.querySelector(`.timeline-item[data-id="${CSS.escape(item.id)}"]`);
    const rect = card ? card.getBoundingClientRect() : { left: 100, top: 100, width: 200 };
    const pop = el('div', 'timeline-note-popover');
    const heading = el('div', 'timeline-note-popover-title', 'Edit note');
    const textarea = el('textarea', 'timeline-note-input');
    textarea.maxLength = 500;
    textarea.value = item.text;
    textarea.setAttribute('aria-label', 'Note text');
    const actions = el('div', 'timeline-note-actions');
    const doneBtn = el('button', 'btn primary small', 'Done');
    doneBtn.type = 'button';
    const cancelBtn = el('button', 'btn small', 'Cancel');
    cancelBtn.type = 'button';
    let committed = false;
    function commitNote() {
      const text = textarea.value.trim();
      if (!text) { closePopover(); return; }
      item.text = text;
      committed = true;
      closePopover();
      commit();
    }
    doneBtn.addEventListener('click', commitNote);
    cancelBtn.addEventListener('click', () => { committed = true; closePopover(); });
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitNote(); }
    });
    textarea.addEventListener('blur', () => { if (!committed) commitNote(); });
    actions.append(doneBtn, cancelBtn);
    pop.append(heading, textarea, actions);
    pop.style.position = 'fixed';
    pop.style.left = `${clamp(rect.left, 8, window.innerWidth - 264)}px`;
    pop.style.top = `${clamp(rect.bottom + 8, 8, window.innerHeight - 200)}px`;
    openPopover(pop);
    requestAnimationFrame(() => textarea.focus());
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
        x: clampNewX(x, 'above'),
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

    // Existing scenes not already on the line — click to add the scene to the
    // canvas (never creates a file). Missing scenes stay listed: the item
    // renders dimmed exactly as a seeded missing scene does.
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
            x: clampNewX(x, 'above'),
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

    // New scene — the title prompt creates the scene file first (existing path).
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
        x: clampNewX(x, 'above'),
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

  let clickTimer = null;
  function handleItemClick(item) {
    if (Date.now() < suppressClickUntil) return;
    if (item.kind === 'scene') openSceneItem(item);
    else editNoteItem(item);
  }

  function scheduleItemOpen(item) {
    if (Date.now() < suppressClickUntil) return;
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      clickTimer = null;
      if (Date.now() < suppressClickUntil) return;
      if (!items.some((i) => i.id === item.id)) return;
      handleItemClick(item);
    }, 240);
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
      const { prev, next } = sameSideNeighbors(item);
      let min = -Infinity;
      let max = Infinity;
      if (prev) min = prev.x + MIN_GAP;
      if (next) max = next.x - MIN_GAP;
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
    panning = { startX: e.clientX, startY: e.clientY, startPan: { ...refs.pan } };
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
        // canvas wrapper and kills the click-to-open path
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
      refs.pan.x = panning.startPan.x + (e.clientX - panning.startX);
      refs.pan.y = panning.startPan.y + (e.clientY - panning.startY);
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
      panning = null;
      canvas.classList.remove('is-panning');
      applyTransform();
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) return;
    const card = e.target.closest('.timeline-item');
    if (!card) return;
    const item = items.find((i) => i.id === card.dataset.id);
    if (item) scheduleItemOpen(item);
  });

  canvas.addEventListener('dblclick', (e) => {
    const card = e.target.closest('.timeline-item');
    if (!card) return;
    const item = items.find((i) => i.id === card.dataset.id);
    if (!item) return;
    lastDblClickAt = Date.now();
    if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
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
    const worldY = (cursorY - refs.pan.y) / refs.zoom;
    refs.zoom = clamp(refs.zoom * Math.exp(-e.deltaY * WHEEL_K), MIN_ZOOM, MAX_ZOOM);
    refs.pan.x = cursorX - worldX * refs.zoom;
    refs.pan.y = cursorY - worldY * refs.zoom;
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

  function openMenuAtLocal(x, y, build) {
    openMenuAt(x, y, build);
  }

  // ---- boot ----
  render();
  applyTransform();

  return {
    canvas,
    destroy() {
      closePopovers();
      canvas.remove();
      container.innerHTML = '';
    },
    getItems: () => items.map((i) => ({ ...i })),
    refresh() { render(); },
    setItems(fresh) {
      items = fresh.map((i) => ({ ...i }));
      committedItems = items.map((i) => ({ ...i }));
      render();
    },
    refs,
  };
}
