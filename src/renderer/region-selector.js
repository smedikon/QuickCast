(function () {
  const MIN_REGION_SIZE = 64;
  const MIN_DRAG_SIZE = 16;

  function snapEven(value, min = 2) {
    const rounded = Math.round(Number(value) || 0);
    const even = Math.round(rounded / 2) * 2;
    return Math.max(min, even);
  }

  function snapEvenFloor(value) {
    const floored = Math.floor(Number(value) || 0);
    return Math.max(0, floored - (floored % 2));
  }

  function clampRegion(rect, bounds, opts = {}) {
    const bw = Math.max(2, Math.floor(bounds?.width || 1920));
    const bh = Math.max(2, Math.floor(bounds?.height || 1080));
    const minW = Math.min(opts.minSize ?? MIN_REGION_SIZE, snapEvenFloor(bw));
    const minH = Math.min(opts.minSize ?? MIN_REGION_SIZE, snapEvenFloor(bh));
    const maxW = Math.max(minW, snapEvenFloor(bw));
    const maxH = Math.max(minH, snapEvenFloor(bh));

    const width = Math.min(maxW, snapEven(rect?.width ?? minW, minW));
    const height = Math.min(maxH, snapEven(rect?.height ?? minH, minH));
    const x = Math.round(Math.max(0, Math.min(Number(rect?.x) || 0, Math.max(0, bw - width))));
    const y = Math.round(Math.max(0, Math.min(Number(rect?.y) || 0, Math.max(0, bh - height))));

    return { x, y, width, height };
  }

  function resizeRegionByHandle(startRect, handle, dx, dy, bounds, opts = {}) {
    const bw = Math.max(2, Math.floor(bounds?.width || 1920));
    const bh = Math.max(2, Math.floor(bounds?.height || 1080));
    const minSize = opts.minSize ?? MIN_REGION_SIZE;
    const ratio = opts.aspectRatio && opts.aspectRatio > 0 ? opts.aspectRatio : null;

    let left = startRect.x;
    let top = startRect.y;
    let right = startRect.x + startRect.width;
    let bottom = startRect.y + startRect.height;

    const hasW = handle.includes('w');
    const hasE = handle.includes('e');
    const hasN = handle.includes('n');
    const hasS = handle.includes('s');

    if (hasW) left = Math.max(0, Math.min(startRect.x + dx, right - minSize));
    if (hasE) right = Math.min(bw, Math.max(startRect.x + startRect.width + dx, left + minSize));
    if (hasN) top = Math.max(0, Math.min(startRect.y + dy, bottom - minSize));
    if (hasS) bottom = Math.min(bh, Math.max(startRect.y + startRect.height + dy, top + minSize));

    let width = snapEven(right - left, minSize);
    let height = snapEven(bottom - top, minSize);

    if (ratio) {
      if (hasW || hasE) {
        height = snapEven(width / ratio, minSize);
        if (hasN) {
          top = Math.max(0, bottom - height);
        } else if (hasS) {
          bottom = Math.min(bh, top + height);
        } else {
          const cy = (top + bottom) / 2;
          top = Math.max(0, Math.round(cy - height / 2));
          bottom = top + height;
        }
        if (top + height > bh) {
          height = snapEvenFloor(bh - top);
          width = snapEven(height * ratio, minSize);
        }
      } else {
        width = snapEven(height * ratio, minSize);
        const cx = (left + right) / 2;
        left = Math.max(0, Math.round(cx - width / 2));
        if (left + width > bw) {
          width = snapEvenFloor(bw - left);
          height = snapEven(width / ratio, minSize);
        }
      }
      if (hasW) left = Math.max(0, right - width);
      if (hasN) top = Math.max(0, bottom - height);
    } else {
      if (hasW) left = Math.max(0, right - width);
      if (hasN) top = Math.max(0, bottom - height);
    }

    return clampRegion({ x: left, y: top, width, height }, bounds, { minSize });
  }

  function applyAspectPreset(rect, ratio, bounds, opts = {}) {
    if (!ratio || ratio <= 0) {
      return clampRegion(rect, bounds, opts);
    }
    const minSize = opts.minSize ?? MIN_REGION_SIZE;
    const bw = Math.max(minSize, snapEvenFloor(bounds?.width || 1920));
    const bh = Math.max(minSize, snapEvenFloor(bounds?.height || 1080));

    let width = snapEven(rect.width, minSize);
    let height = snapEven(width / ratio, minSize);

    if (height > bh) {
      height = bh;
      width = snapEven(height * ratio, minSize);
    }
    if (width > bw) {
      width = bw;
      height = snapEven(width / ratio, minSize);
    }

    const cx = (rect.x || 0) + (rect.width || width) / 2;
    const cy = (rect.y || 0) + (rect.height || height) / 2;
    return clampRegion(
      { x: Math.round(cx - width / 2), y: Math.round(cy - height / 2), width, height },
      bounds,
      { minSize }
    );
  }

  function toDisplayLocalRegion(screenRect, bounds) {
    const bx = bounds?.x || 0;
    const by = bounds?.y || 0;
    return clampRegion(
      {
        x: (screenRect.x || 0) - bx,
        y: (screenRect.y || 0) - by,
        width: screenRect.width || MIN_REGION_SIZE,
        height: screenRect.height || MIN_REGION_SIZE
      },
      bounds
    );
  }

  function toScreenRegion(localRect, bounds) {
    const clamped = clampRegion(localRect, bounds);
    return {
      x: Math.round((bounds?.x || 0) + clamped.x),
      y: Math.round((bounds?.y || 0) + clamped.y),
      width: clamped.width,
      height: clamped.height
    };
  }

  function parseAspectValue(label) {
    if (!label || label === 'free') return null;
    const parts = String(label).split(':').map(Number);
    if (parts.length === 2 && parts[0] > 0 && parts[1] > 0) {
      return parts[0] / parts[1];
    }
    return null;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      MIN_REGION_SIZE,
      snapEven,
      clampRegion,
      resizeRegionByHandle,
      applyAspectPreset,
      toDisplayLocalRegion,
      toScreenRegion
    };
  }

  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') {
    return;
  }

  const overlay = document.getElementById('regionOverlay');
  const hintPill = document.getElementById('regionHintPill');
  const box = document.getElementById('regionBox');
  const dims = document.getElementById('regionDims');
  const hud = document.getElementById('regionHud');
  const xInput = document.getElementById('regionXInput');
  const yInput = document.getElementById('regionYInput');
  const wInput = document.getElementById('regionWInput');
  const hInput = document.getElementById('regionHInput');
  const lockAspectBtn = document.getElementById('lockAspectBtn');
  const confirmBtn = document.getElementById('confirmRegionBtn');
  const redrawBtn = document.getElementById('redrawRegionBtn');
  const cancelBtn = document.getElementById('cancelRegionBtn');

  const queryAll = (sel) => (typeof document.querySelectorAll === 'function' ? Array.from(document.querySelectorAll(sel)) : []);
  const handleEls = queryAll('[data-handle]');
  const aspectBtns = queryAll('[data-aspect]');
  const resBtns = queryAll('[data-resolution]');

  let initData = {
    displayId: null,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1080 },
    scaleFactor: 1,
    coordinated: false
  };
  let mode = 'draw';
  let interaction = null;
  let currentRect = null;
  let globalDraftRect = null;
  let activeAspectRatio = null;
  let aspectLocked = false;
  let activeCoordinatedDrag = false;

  const geomApi = typeof window !== 'undefined' ? window.QuickCastRegionGeometry : null;

  function toVirtualPoint(clientX, clientY) {
    return {
      x: Math.round((initData.bounds?.x || 0) + clientX),
      y: Math.round((initData.bounds?.y || 0) + clientY)
    };
  }

  function computeLocalBoxFallback(draftRect, bounds) {
    if (!draftRect || !bounds) return null;
    const x1 = Math.max(draftRect.x, bounds.x);
    const y1 = Math.max(draftRect.y, bounds.y);
    const x2 = Math.min(draftRect.x + draftRect.width, bounds.x + bounds.width);
    const y2 = Math.min(draftRect.y + draftRect.height, bounds.y + bounds.height);
    if (x2 <= x1 || y2 <= y1) return null;
    return {
      localRect: { x: x1 - bounds.x, y: y1 - bounds.y, width: x2 - x1, height: y2 - y1 },
      edges: {
        left: draftRect.x >= bounds.x,
        right: draftRect.x + draftRect.width <= bounds.x + bounds.width,
        top: draftRect.y >= bounds.y,
        bottom: draftRect.y + draftRect.height <= bounds.y + bounds.height
      },
      handles: ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
    };
  }

  function applySeamAndHandles(edges, visibleHandles) {
    box.classList.toggle('seam-left', edges ? !edges.left : false);
    box.classList.toggle('seam-right', edges ? !edges.right : false);
    box.classList.toggle('seam-top', edges ? !edges.top : false);
    box.classList.toggle('seam-bottom', edges ? !edges.bottom : false);
    const allowed = Array.isArray(visibleHandles) ? new Set(visibleHandles) : null;
    for (const hEl of handleEls) {
      const dir = hEl.dataset && hEl.dataset.handle;
      hEl.classList.toggle('hidden-handle', Boolean(allowed && dir && !allowed.has(dir)));
    }
  }

  function renderBox(rect, labelRect) {
    const dimSrc = labelRect || rect;
    box.style.left = `${rect.x}px`;
    box.style.top = `${rect.y}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    box.classList.add('active');
    dims.textContent = `${Math.round(dimSrc.width)} × ${Math.round(dimSrc.height)}`;
  }

  function syncHudInputs(rect) {
    if (!rect) return;
    xInput.value = String(rect.x);
    yInput.value = String(rect.y);
    wInput.value = String(rect.width);
    hInput.value = String(rect.height);
  }

  function positionHud(rect) {
    if (!hud || !rect) return;
    const db = initData.bounds || { x: 0, y: 0, width: window.innerWidth || 1920, height: window.innerHeight || 1080 };
    const wa = initData.workArea || db;
    const minLeft = Math.max(12, wa.x - db.x + 12);
    const minTop = Math.max(12, wa.y - db.y + 12);
    const maxRight = Math.min(db.width - 12, (wa.x - db.x) + wa.width - 12);
    const maxBottom = Math.min(db.height - 12, (wa.y - db.y) + wa.height - 12);

    const measured = typeof hud.getBoundingClientRect === 'function' ? hud.getBoundingClientRect() : { width: 520, height: 48 };
    const hudW = measured.width || 520;
    const hudH = measured.height || 48;
    const margin = 12;

    let left = Math.max(minLeft, Math.min(rect.x, maxRight - hudW));
    let top = rect.y + rect.height + margin;
    if (top + hudH > maxBottom) {
      top = rect.y - hudH - margin;
    }
    if (top < minTop) {
      top = Math.max(minTop, maxBottom - hudH);
    }

    hud.style.left = `${Math.round(left)}px`;
    hud.style.top = `${Math.round(top)}px`;
  }

  function enterAdjustMode(rect) {
    mode = 'adjust';
    currentRect = clampRegion(rect, initData.bounds);
    overlay.classList.add('adjusting');
    box.classList.add('adjusting');
    hud.classList.add('active');
    if (hintPill) {
      hintPill.textContent = 'Drag handles to resize · Drag box to move · Arrows nudge · Enter to confirm · Esc to cancel';
    }
    renderBox(currentRect);
    syncHudInputs(currentRect);
    positionHud(currentRect);
  }

  function enterDrawMode() {
    mode = 'draw';
    interaction = null;
    currentRect = null;
    overlay.classList.remove('adjusting');
    box.classList.remove('active');
    box.classList.remove('adjusting');
    hud.classList.remove('active');
    if (hintPill) {
      hintPill.textContent = 'Drag to select capture area · Esc to cancel';
    }
  }

  function updateAspectUi(activeLabel) {
    for (const btn of aspectBtns) {
      btn.classList.toggle('active', btn.dataset.aspect === activeLabel);
    }
    if (lockAspectBtn) {
      lockAspectBtn.setAttribute('aria-pressed', aspectLocked ? 'true' : 'false');
      lockAspectBtn.classList.toggle('active', aspectLocked);
    }
  }

  function applyInputs() {
    if (initData.coordinated) {
      if (!globalDraftRect) return;
      window.regionSelectorApi?.sendUpdateDraft?.({
        type: 'setRect',
        rect: {
          x: Number(xInput.value),
          y: Number(yInput.value),
          width: Number(wInput.value),
          height: Number(hInput.value)
        }
      });
      return;
    }
    if (!currentRect) return;
    const next = clampRegion(
      {
        x: Number(xInput.value),
        y: Number(yInput.value),
        width: Number(wInput.value),
        height: Number(hInput.value)
      },
      initData.bounds
    );
    enterAdjustMode(next);
  }

  function confirmSelection() {
    if (initData.coordinated) {
      if (!globalDraftRect || globalDraftRect.width < MIN_DRAG_SIZE || globalDraftRect.height < MIN_DRAG_SIZE) return;
      window.regionSelectorApi?.confirm(globalDraftRect);
      return;
    }
    if (!currentRect) return;
    const screenRect = toScreenRegion(currentRect, initData.bounds);
    if (screenRect.width < MIN_DRAG_SIZE || screenRect.height < MIN_DRAG_SIZE) return;
    window.regionSelectorApi?.confirm({
      ...screenRect,
      displayId: initData.displayId,
      scaleFactor: initData.scaleFactor || 1
    });
  }

  function applyCoordinatedSync(sync) {
    if (!sync) return;
    mode = sync.mode || 'draw';
    globalDraftRect = sync.draftRect || null;
    if (mode === 'adjust' || (mode === 'draw' && !globalDraftRect)) {
      activeCoordinatedDrag = false;
    }
    if (sync.activeAspectLabel !== undefined) {
      activeAspectRatio = parseAspectValue(sync.activeAspectLabel);
    }
    if (sync.aspectLocked !== undefined) {
      aspectLocked = Boolean(sync.aspectLocked);
    }
    if (sync.activeAspectLabel !== undefined || sync.aspectLocked !== undefined) {
      updateAspectUi(sync.activeAspectLabel ?? (aspectLocked ? '' : 'free'));
    }

    if (hintPill && sync.hintText) {
      hintPill.textContent = sync.hintText;
    }

    const isAdjust = mode === 'adjust' && Boolean(globalDraftRect);
    overlay.classList.toggle('adjusting', isAdjust);
    box.classList.toggle('adjusting', isAdjust);

    const localBox = globalDraftRect
      ? (geomApi && typeof geomApi.computeLocalRegionBox === 'function'
          ? geomApi.computeLocalRegionBox(globalDraftRect, initData.bounds)
          : computeLocalBoxFallback(globalDraftRect, initData.bounds))
      : null;

    if (localBox) {
      currentRect = localBox.localRect;
      applySeamAndHandles(localBox.edges, localBox.handles);
      renderBox(localBox.localRect, globalDraftRect);
    } else {
      currentRect = null;
      applySeamAndHandles(null, null);
      box.classList.remove('active');
    }

    const isAnchor = Boolean(isAdjust && localBox && String(sync.anchorDisplayId) === String(initData.displayId));
    hud.classList.toggle('active', isAnchor);
    if (isAnchor && globalDraftRect) {
      syncHudInputs(globalDraftRect);
      positionHud(localBox.localRect);
    }
  }

  if (window.regionSelectorApi && window.regionSelectorApi.onInit) {
    window.regionSelectorApi.onInit((payload) => {
      if (!payload) return;
      initData = {
        displayId: payload.displayId ?? null,
        bounds: payload.bounds || initData.bounds,
        workArea: payload.workArea || payload.bounds || initData.bounds,
        scaleFactor: payload.scaleFactor || 1,
        coordinated: Boolean(payload.coordinated)
      };
      if (initData.coordinated) {
        if (payload.sync) {
          applyCoordinatedSync(payload.sync);
        } else {
          enterDrawMode();
        }
        return;
      }
      applySeamAndHandles(null, null);
      if (payload.initialRegion) {
        enterAdjustMode(toDisplayLocalRegion(payload.initialRegion, initData.bounds));
      } else {
        enterDrawMode();
      }
    });
  }

  if (window.regionSelectorApi && typeof window.regionSelectorApi.onSyncDraft === 'function') {
    window.regionSelectorApi.onSyncDraft((sync) => {
      if (initData.coordinated) {
        applyCoordinatedSync(sync);
      }
    });
  }

  overlay.addEventListener('mousedown', (e) => {
    if (mode !== 'draw') return;
    if (initData.coordinated) {
      activeCoordinatedDrag = true;
      const pt = toVirtualPoint(e.clientX, e.clientY);
      window.regionSelectorApi?.sendPointerEvent?.({ type: 'down', mode: 'draw', x: pt.x, y: pt.y });
      return;
    }
    interaction = { type: 'draw', startX: e.clientX, startY: e.clientY };
    const rect = { x: e.clientX, y: e.clientY, width: 0, height: 0 };
    currentRect = rect;
    renderBox(rect);
  });

  box.addEventListener('mousedown', (e) => {
    if (mode !== 'adjust' || !currentRect) return;
    if (e.target && e.target.dataset && e.target.dataset.handle) return;
    e.stopPropagation();
    if (initData.coordinated) {
      activeCoordinatedDrag = true;
      const pt = toVirtualPoint(e.clientX, e.clientY);
      window.regionSelectorApi?.sendPointerEvent?.({ type: 'down', mode: 'move', x: pt.x, y: pt.y });
      return;
    }
    interaction = {
      type: 'move',
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...currentRect }
    };
  });

  for (const handleEl of handleEls) {
    handleEl.addEventListener('mousedown', (e) => {
      if (mode !== 'adjust' || !currentRect) return;
      e.stopPropagation();
      if (initData.coordinated) {
        activeCoordinatedDrag = true;
        const pt = toVirtualPoint(e.clientX, e.clientY);
        window.regionSelectorApi?.sendPointerEvent?.({
          type: 'down',
          mode: 'resize',
          handle: handleEl.dataset.handle,
          x: pt.x,
          y: pt.y
        });
        return;
      }
      interaction = {
        type: 'resize',
        handle: handleEl.dataset.handle,
        startX: e.clientX,
        startY: e.clientY,
        startRect: { ...currentRect }
      };
    });
  }

  if (hud && typeof hud.addEventListener === 'function') {
    hud.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  window.addEventListener('mousemove', (e) => {
    if (initData.coordinated) {
      if (!activeCoordinatedDrag) return;
      const pt = toVirtualPoint(e.clientX, e.clientY);
      window.regionSelectorApi?.sendPointerEvent?.({ type: 'move', x: pt.x, y: pt.y });
      return;
    }
    if (!interaction) return;
    if (interaction.type === 'draw') {
      const left = Math.min(interaction.startX, e.clientX);
      const top = Math.min(interaction.startY, e.clientY);
      const width = Math.abs(e.clientX - interaction.startX);
      const height = Math.abs(e.clientY - interaction.startY);
      currentRect = { x: left, y: top, width, height };
      renderBox(currentRect);
    } else if (interaction.type === 'move') {
      const dx = e.clientX - interaction.startX;
      const dy = e.clientY - interaction.startY;
      currentRect = clampRegion(
        {
          ...interaction.startRect,
          x: interaction.startRect.x + dx,
          y: interaction.startRect.y + dy
        },
        initData.bounds
      );
      renderBox(currentRect);
      syncHudInputs(currentRect);
      positionHud(currentRect);
    } else if (interaction.type === 'resize') {
      const dx = e.clientX - interaction.startX;
      const dy = e.clientY - interaction.startY;
      const ratio = aspectLocked ? (activeAspectRatio || (interaction.startRect.width / interaction.startRect.height)) : null;
      currentRect = resizeRegionByHandle(interaction.startRect, interaction.handle, dx, dy, initData.bounds, { aspectRatio: ratio });
      renderBox(currentRect);
      syncHudInputs(currentRect);
      positionHud(currentRect);
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (initData.coordinated) {
      activeCoordinatedDrag = false;
      const pt = toVirtualPoint(e.clientX, e.clientY);
      window.regionSelectorApi?.sendPointerEvent?.({ type: 'up', x: pt.x, y: pt.y });
      return;
    }
    if (!interaction) return;
    const type = interaction.type;
    if (type === 'draw') {
      const left = Math.min(interaction.startX, e.clientX);
      const top = Math.min(interaction.startY, e.clientY);
      const width = Math.abs(e.clientX - interaction.startX);
      const height = Math.abs(e.clientY - interaction.startY);
      interaction = null;
      if (width >= MIN_DRAG_SIZE && height >= MIN_DRAG_SIZE) {
        enterAdjustMode({ x: left, y: top, width, height });
      } else {
        enterDrawMode();
      }
      return;
    }
    interaction = null;
  });

  for (const input of [xInput, yInput, wInput, hInput]) {
    if (!input) continue;
    input.addEventListener('change', applyInputs);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        applyInputs();
        input.blur?.();
      }
    });
  }

  for (const btn of aspectBtns) {
    btn.addEventListener('click', () => {
      const label = btn.dataset.aspect;
      if (initData.coordinated) {
        window.regionSelectorApi?.sendUpdateDraft?.({ type: 'aspectPreset', label });
        return;
      }
      activeAspectRatio = parseAspectValue(label);
      aspectLocked = Boolean(activeAspectRatio);
      updateAspectUi(label);
      if (currentRect && activeAspectRatio) {
        enterAdjustMode(applyAspectPreset(currentRect, activeAspectRatio, initData.bounds));
      }
    });
  }

  if (lockAspectBtn) {
    lockAspectBtn.addEventListener('click', () => {
      if (initData.coordinated) {
        window.regionSelectorApi?.sendUpdateDraft?.({ type: 'toggleLock' });
        return;
      }
      aspectLocked = !aspectLocked;
      if (aspectLocked && !activeAspectRatio && currentRect && currentRect.height > 0) {
        activeAspectRatio = currentRect.width / currentRect.height;
      } else if (!aspectLocked) {
        activeAspectRatio = null;
      }
      updateAspectUi(activeAspectRatio ? '' : 'free');
    });
  }

  for (const btn of resBtns) {
    btn.addEventListener('click', () => {
      const [rw, rh] = String(btn.dataset.resolution || '').split('x').map(Number);
      if (!rw || !rh) return;
      if (initData.coordinated) {
        window.regionSelectorApi?.sendUpdateDraft?.({ type: 'resolutionPreset', width: rw, height: rh });
        return;
      }
      const base = currentRect || { x: 0, y: 0, width: rw, height: rh };
      enterAdjustMode({ x: base.x, y: base.y, width: rw, height: rh });
    });
  }

  if (confirmBtn) confirmBtn.addEventListener('click', confirmSelection);
  if (redrawBtn) {
    redrawBtn.addEventListener('click', () => {
      if (initData.coordinated) {
        window.regionSelectorApi?.sendUpdateDraft?.({ type: 'redraw' });
        return;
      }
      enterDrawMode();
    });
  }
  if (cancelBtn) cancelBtn.addEventListener('click', () => window.regionSelectorApi?.cancel());

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      window.regionSelectorApi?.cancel();
      return;
    }
    if (mode !== 'adjust' || (!currentRect && !globalDraftRect)) return;
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT') return;

    if (e.key === 'Enter') {
      e.preventDefault();
      confirmSelection();
      return;
    }

    const step = e.shiftKey ? 10 : 1;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    if (initData.coordinated) {
      window.regionSelectorApi?.sendUpdateDraft?.({ type: 'nudge', dx, dy });
      return;
    }
    enterAdjustMode({ ...currentRect, x: currentRect.x + dx, y: currentRect.y + dy });
  });
})();
