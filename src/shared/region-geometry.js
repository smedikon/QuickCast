(function (global, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.QuickCastRegionGeometry = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN_REGION_SIZE = 64;
  const MIN_SLICE_CROP = 2;

  function snapEven(value, min = 2) {
    const rounded = Math.round(Number(value) || 0);
    const even = Math.round(rounded / 2) * 2;
    return Math.max(min, even);
  }

  function snapEvenFloor(value) {
    const floored = Math.floor(Number(value) || 0);
    return Math.max(0, floored - (floored % 2));
  }

  function normalizeDisplay(d, idx = 0) {
    const b = (d && d.bounds) || {};
    const wa = (d && d.workArea) || b;
    const width = Math.max(2, Math.round(Number(b.width) || 1920));
    const height = Math.max(2, Math.round(Number(b.height) || 1080));
    const x = Math.round(Number(b.x) || 0);
    const y = Math.round(Number(b.y) || 0);
    return {
      id: d && d.id != null ? String(d.id) : String(idx + 1),
      isPrimary: Boolean(d && d.isPrimary),
      label: (d && d.label) || `Display ${idx + 1}`,
      bounds: { x, y, width, height },
      workArea: {
        x: Math.round(Number(wa.x ?? x)),
        y: Math.round(Number(wa.y ?? y)),
        width: Math.max(2, Math.round(Number(wa.width ?? width))),
        height: Math.max(2, Math.round(Number(wa.height ?? height)))
      },
      scaleFactor:
        d && Number.isFinite(Number(d.scaleFactor)) && Number(d.scaleFactor) > 0
          ? Number(d.scaleFactor)
          : 1
    };
  }

  function normalizeDisplays(displays) {
    if (!Array.isArray(displays) || displays.length === 0) {
      return [normalizeDisplay({ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }, 0)];
    }
    return displays.map((d, idx) => normalizeDisplay(d, idx));
  }

  function computeVirtualDesktopBounds(displays) {
    const list = normalizeDisplays(displays);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const d of list) {
      minX = Math.min(minX, d.bounds.x);
      minY = Math.min(minY, d.bounds.y);
      maxX = Math.max(maxX, d.bounds.x + d.bounds.width);
      maxY = Math.max(maxY, d.bounds.y + d.bounds.height);
    }
    return {
      x: minX,
      y: minY,
      width: Math.max(2, maxX - minX),
      height: Math.max(2, maxY - minY)
    };
  }

  function intersectRects(a, b) {
    if (!a || !b) return null;
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.width, b.x + b.width);
    const y2 = Math.min(a.y + a.height, b.y + b.height);
    const width = x2 - x1;
    const height = y2 - y1;
    if (width <= 0 || height <= 0) return null;
    return { x: x1, y: y1, width, height };
  }

  function intersectRegionWithDisplays(region, displays) {
    if (!region || !Number.isFinite(Number(region.width)) || !Number.isFinite(Number(region.height))) {
      return [];
    }
    const normList = normalizeDisplays(displays);
    const r = {
      x: Math.round(Number(region.x) || 0),
      y: Math.round(Number(region.y) || 0),
      width: Math.round(Number(region.width) || 0),
      height: Math.round(Number(region.height) || 0)
    };
    if (r.width <= 0 || r.height <= 0) return [];

    const slices = [];
    for (const d of normList) {
      const inter = intersectRects(r, d.bounds);
      if (!inter) continue;
      slices.push({
        displayId: d.id,
        scaleFactor: d.scaleFactor,
        isPrimary: d.isPrimary,
        displayBounds: { ...d.bounds },
        workArea: { ...d.workArea },
        area: inter.width * inter.height,
        globalDip: inter,
        displayLocalDip: {
          x: inter.x - d.bounds.x,
          y: inter.y - d.bounds.y,
          width: inter.width,
          height: inter.height
        },
        regionOffsetDip: {
          x: inter.x - r.x,
          y: inter.y - r.y,
          width: inter.width,
          height: inter.height
        }
      });
    }
    return slices;
  }

  function findAnchorSlice(slices) {
    if (!Array.isArray(slices) || slices.length === 0) return null;
    let best = slices[0];
    for (let i = 1; i < slices.length; i += 1) {
      const s = slices[i];
      if (s.area > best.area || (s.area === best.area && s.isPrimary && !best.isPrimary)) {
        best = s;
      }
    }
    return best;
  }

  function findNearestDisplay(rect, displays) {
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    let best = displays[0];
    let bestDist = Infinity;
    for (const d of displays) {
      const nx = Math.max(d.bounds.x, Math.min(cx, d.bounds.x + d.bounds.width));
      const ny = Math.max(d.bounds.y, Math.min(cy, d.bounds.y + d.bounds.height));
      const dist = (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny);
      if (dist < bestDist || (dist === bestDist && d.isPrimary && !best.isPrimary)) {
        best = d;
        bestDist = dist;
      }
    }
    return best;
  }

  function clampRectToBounds(rect, bounds, minSize = MIN_REGION_SIZE) {
    const bw = Math.max(2, Math.floor(bounds.width));
    const bh = Math.max(2, Math.floor(bounds.height));
    const minW = Math.min(minSize, snapEvenFloor(bw));
    const minH = Math.min(minSize, snapEvenFloor(bh));
    const maxW = Math.max(minW, snapEvenFloor(bw));
    const maxH = Math.max(minH, snapEvenFloor(bh));

    const width = Math.min(maxW, snapEven(rect && rect.width != null ? rect.width : minW, minW));
    const height = Math.min(maxH, snapEven(rect && rect.height != null ? rect.height : minH, minH));
    const rawX = Number(rect && rect.x);
    const rawY = Number(rect && rect.y);
    const xVal = Number.isFinite(rawX) ? rawX : bounds.x;
    const yVal = Number.isFinite(rawY) ? rawY : bounds.y;
    const x = Math.round(Math.max(bounds.x, Math.min(xVal, bounds.x + bw - width)));
    const y = Math.round(Math.max(bounds.y, Math.min(yVal, bounds.y + bh - height)));
    return { x, y, width, height };
  }

  function normalizeRegion(rect, displays, opts = {}) {
    const normList = normalizeDisplays(displays);
    const vb = computeVirtualDesktopBounds(normList);
    const minSize = opts.minSize ?? MIN_REGION_SIZE;

    let clamped = clampRectToBounds(rect || { x: vb.x, y: vb.y, width: minSize, height: minSize }, vb, minSize);
    let slices = intersectRegionWithDisplays(clamped, normList);

    if (slices.length === 0) {
      const nearest = findNearestDisplay(clamped, normList);
      clamped = clampRectToBounds(clamped, nearest.bounds, minSize);
      slices = intersectRegionWithDisplays(clamped, normList);
    }

    const anchor = findAnchorSlice(slices);
    const anchorDisplay = anchor
      ? normList.find((d) => d.id === anchor.displayId) || normList[0]
      : normList[0];

    return {
      x: clamped.x,
      y: clamped.y,
      width: clamped.width,
      height: clamped.height,
      displayId: anchor ? anchor.displayId : anchorDisplay.id,
      displayIds: slices.map((s) => s.displayId),
      scaleFactor: anchor ? anchor.scaleFactor : anchorDisplay.scaleFactor
    };
  }

  function computeStreamCropForSlice(slice, streamWidth, streamHeight) {
    const rawW = Math.max(MIN_SLICE_CROP, Math.round(Number(streamWidth) || 0));
    const rawH = Math.max(MIN_SLICE_CROP, Math.round(Number(streamHeight) || 0));
    const db = slice.displayBounds || { x: 0, y: 0, width: rawW, height: rawH };
    const sf = Number.isFinite(slice.scaleFactor) && slice.scaleFactor > 0 ? slice.scaleFactor : 1;
    const scaleX = db.width > 0 ? rawW / db.width : sf;
    const scaleY = db.height > 0 ? rawH / db.height : sf;
    const local = slice.displayLocalDip || { x: 0, y: 0, width: db.width, height: db.height };

    const sx = Math.max(0, Math.min(rawW - MIN_SLICE_CROP, Math.round(local.x * scaleX)));
    const sy = Math.max(0, Math.min(rawH - MIN_SLICE_CROP, Math.round(local.y * scaleY)));
    const maxSw = Math.max(MIN_SLICE_CROP, (rawW - sx) & ~1);
    const maxSh = Math.max(MIN_SLICE_CROP, (rawH - sy) & ~1);
    const sw = Math.max(MIN_SLICE_CROP, Math.min(maxSw, snapEven(local.width * scaleX, MIN_SLICE_CROP)));
    const sh = Math.max(MIN_SLICE_CROP, Math.min(maxSh, snapEven(local.height * scaleY, MIN_SLICE_CROP)));

    return {
      sx,
      sy,
      sw: Math.min(sw, rawW - sx),
      sh: Math.min(sh, rawH - sy),
      scaleX,
      scaleY
    };
  }

  function computeCanvasLayoutForRegion(region, slices, quality = '1080p') {
    const maxW = quality === '720p' ? 1280 : 1920;
    const maxH = quality === '720p' ? 720 : 1080;
    const rw = Math.max(MIN_REGION_SIZE, Math.round(Number(region && region.width) || MIN_REGION_SIZE));
    const rh = Math.max(MIN_REGION_SIZE, Math.round(Number(region && region.height) || MIN_REGION_SIZE));

    const sliceList = Array.isArray(slices) ? slices : [];
    const baseScale = sliceList.reduce((acc, s) => Math.max(acc, Number(s.scaleFactor) || 1), 1);
    const outputScale = Math.min(baseScale, maxW / rw, maxH / rh);

    const canvasW = Math.max(MIN_REGION_SIZE, Math.min(maxW, Math.round(rw * outputScale) & ~1));
    const canvasH = Math.max(MIN_REGION_SIZE, Math.min(maxH, Math.round(rh * outputScale) & ~1));

    const placements = sliceList.map((s) => {
      const off = s.regionOffsetDip || { x: 0, y: 0, width: rw, height: rh };
      const dx = Math.max(0, Math.min(canvasW - 1, Math.round(off.x * outputScale)));
      const dy = Math.max(0, Math.min(canvasH - 1, Math.round(off.y * outputScale)));
      const dx2 = Math.max(dx + 1, Math.min(canvasW, Math.round((off.x + off.width) * outputScale)));
      const dy2 = Math.max(dy + 1, Math.min(canvasH, Math.round((off.y + off.height) * outputScale)));
      return {
        displayId: s.displayId,
        slice: s,
        dx,
        dy,
        dw: dx2 - dx,
        dh: dy2 - dy
      };
    });

    return {
      canvasW,
      canvasH,
      outputScale,
      placements
    };
  }

  function computeLocalRegionBox(draftRect, displayBounds) {
    if (!draftRect || !displayBounds) return null;
    const inter = intersectRects(draftRect, displayBounds);
    if (!inter) return null;

    const rLeft = draftRect.x;
    const rTop = draftRect.y;
    const rRight = draftRect.x + draftRect.width;
    const rBottom = draftRect.y + draftRect.height;

    const dLeft = displayBounds.x;
    const dTop = displayBounds.y;
    const dRight = displayBounds.x + displayBounds.width;
    const dBottom = displayBounds.y + displayBounds.height;

    const edges = {
      left: rLeft >= dLeft,
      right: rRight <= dRight,
      top: rTop >= dTop,
      bottom: rBottom <= dBottom
    };

    const containsPoint = (px, py) => px >= dLeft && px <= dRight && py >= dTop && py <= dBottom;
    const midX = (rLeft + rRight) / 2;
    const midY = (rTop + rBottom) / 2;
    const handles = [];
    if (containsPoint(rLeft, rTop)) handles.push('nw');
    if (containsPoint(midX, rTop)) handles.push('n');
    if (containsPoint(rRight, rTop)) handles.push('ne');
    if (containsPoint(rRight, midY)) handles.push('e');
    if (containsPoint(rRight, rBottom)) handles.push('se');
    if (containsPoint(midX, rBottom)) handles.push('s');
    if (containsPoint(rLeft, rBottom)) handles.push('sw');
    if (containsPoint(rLeft, midY)) handles.push('w');

    return {
      localRect: {
        x: inter.x - dLeft,
        y: inter.y - dTop,
        width: inter.width,
        height: inter.height
      },
      edges,
      handles
    };
  }

  function resizeVirtualRegionByHandle(startRect, handle, dx, dy, displays, opts = {}) {
    const vb = computeVirtualDesktopBounds(displays);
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

    if (hasW) left = Math.max(vb.x, Math.min(startRect.x + dx, right - minSize));
    if (hasE) right = Math.min(vb.x + vb.width, Math.max(startRect.x + startRect.width + dx, left + minSize));
    if (hasN) top = Math.max(vb.y, Math.min(startRect.y + dy, bottom - minSize));
    if (hasS) bottom = Math.min(vb.y + vb.height, Math.max(startRect.y + startRect.height + dy, top + minSize));

    let width = snapEven(right - left, minSize);
    let height = snapEven(bottom - top, minSize);

    if (ratio) {
      if (hasW || hasE) {
        height = snapEven(width / ratio, minSize);
        if (hasN) {
          top = Math.max(vb.y, bottom - height);
        } else if (hasS) {
          bottom = Math.min(vb.y + vb.height, top + height);
        } else {
          const cy = (top + bottom) / 2;
          top = Math.max(vb.y, Math.round(cy - height / 2));
          bottom = top + height;
        }
        if (top + height > vb.y + vb.height) {
          height = snapEvenFloor(vb.y + vb.height - top);
          width = snapEven(height * ratio, minSize);
        }
      } else {
        width = snapEven(height * ratio, minSize);
        const cx = (left + right) / 2;
        left = Math.max(vb.x, Math.round(cx - width / 2));
        if (left + width > vb.x + vb.width) {
          width = snapEvenFloor(vb.x + vb.width - left);
          height = snapEven(width / ratio, minSize);
        }
      }
      if (hasW) left = Math.max(vb.x, right - width);
      if (hasN) top = Math.max(vb.y, bottom - height);
    } else {
      if (hasW) left = Math.max(vb.x, right - width);
      if (hasN) top = Math.max(vb.y, bottom - height);
    }

    return normalizeRegion({ x: left, y: top, width, height }, displays, { minSize });
  }

  function applyAspectPresetInVirtualDesktop(rect, ratio, displays, opts = {}) {
    if (!ratio || ratio <= 0) {
      return normalizeRegion(rect, displays, opts);
    }
    const normList = normalizeDisplays(displays);
    const slices = intersectRegionWithDisplays(rect, normList);
    const anchor = findAnchorSlice(slices);
    const bounds = anchor ? anchor.displayBounds : normList[0].bounds;
    const minSize = opts.minSize ?? MIN_REGION_SIZE;
    const bw = Math.max(minSize, snapEvenFloor(bounds.width));
    const bh = Math.max(minSize, snapEvenFloor(bounds.height));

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
    return normalizeRegion(
      { x: Math.round(cx - width / 2), y: Math.round(cy - height / 2), width, height },
      normList,
      { minSize }
    );
  }

  function reconcileRegionAfterDisplayChange(draftRect, newDisplays, minSize = MIN_REGION_SIZE) {
    if (!draftRect) {
      return { action: 'reset', region: null };
    }
    const normList = normalizeDisplays(newDisplays);
    const slices = intersectRegionWithDisplays(draftRect, normList);
    if (slices.length === 0) {
      return { action: 'reset', region: null };
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of slices) {
      minX = Math.min(minX, s.globalDip.x);
      minY = Math.min(minY, s.globalDip.y);
      maxX = Math.max(maxX, s.globalDip.x + s.globalDip.width);
      maxY = Math.max(maxY, s.globalDip.y + s.globalDip.height);
    }
    const bboxW = maxX - minX;
    const bboxH = maxY - minY;
    if (bboxW < minSize || bboxH < minSize) {
      return { action: 'reset', region: null };
    }

    return {
      action: 'adjusted',
      region: normalizeRegion({ x: minX, y: minY, width: bboxW, height: bboxH }, normList, { minSize })
    };
  }

  function matchDisplaySources(displays, sources) {
    const normList = normalizeDisplays(displays);
    const screenSources = Array.isArray(sources)
      ? sources.filter((s) => s && typeof s.id === 'string' && s.id.startsWith('screen:'))
      : [];
    const byDisplayId = new Map();
    const usedSourceIds = new Set();

    for (const d of normList) {
      const exact = screenSources.find((s) => s.display_id != null && String(s.display_id) !== '' && String(s.display_id) === d.id);
      if (exact) {
        byDisplayId.set(d.id, exact);
        usedSourceIds.add(exact.id);
      }
    }

    const unmatchedSources = screenSources.filter((s) => !usedSourceIds.has(s.id));
    let fallbackIdx = 0;
    for (const d of normList) {
      if (byDisplayId.has(d.id)) continue;
      if (fallbackIdx < unmatchedSources.length) {
        byDisplayId.set(d.id, unmatchedSources[fallbackIdx]);
        fallbackIdx += 1;
      }
    }

    return byDisplayId;
  }

  function computeCaptureTargetBounds({ targetType = 'screen', region = null, display = null, windowBounds = null, displays = [] } = {}) {
    const normList = normalizeDisplays(displays);
    if (targetType === 'region') {
      if (!region || !Number.isFinite(Number(region.width)) || !Number.isFinite(Number(region.height))) {
        return null;
      }
      if (Number(region.width) < MIN_REGION_SIZE || Number(region.height) < MIN_REGION_SIZE) {
        return null;
      }
      const normalized = normalizeRegion(region, normList);
      return {
        x: normalized.x,
        y: normalized.y,
        width: normalized.width,
        height: normalized.height
      };
    }
    if (targetType === 'window') {
      if (!windowBounds || windowBounds.exists === false || windowBounds.isMinimized === true || windowBounds.isOnScreen === false) {
        return null;
      }
      const w = Math.round(Number(windowBounds.width) || 0);
      const h = Math.round(Number(windowBounds.height) || 0);
      if (w < 2 || h < 2) return null;
      return {
        x: Math.round(Number(windowBounds.x) || 0),
        y: Math.round(Number(windowBounds.y) || 0),
        width: w,
        height: h
      };
    }
    const targetDisp = display
      ? normalizeDisplay(display, 0)
      : (normList.find((d) => d.isPrimary) || normList[0]);
    return targetDisp ? { ...targetDisp.bounds } : null;
  }

  function computeOutlineLayout({
    targetType = 'screen',
    region = null,
    display = null,
    windowBounds = null,
    displays = [],
    strokeWidth = 3,
    phase = 'preview',
    label = ''
  } = {}) {
    const normList = normalizeDisplays(displays);
    const targetBounds = computeCaptureTargetBounds({
      targetType,
      region,
      display,
      windowBounds,
      displays: normList
    });

    if (!targetBounds) {
      return {
        visible: false,
        targetType,
        phase,
        targetBounds: null,
        strokeWidth,
        slices: []
      };
    }

    const s = Math.max(1, Math.round(Number(strokeWidth) || 3));

    if (targetType === 'screen') {
      const targetDisp = display
        ? normalizeDisplay(display, 0)
        : (normList.find((d) => d.bounds.x === targetBounds.x && d.bounds.y === targetBounds.y) || normList[0]);
      const db = targetDisp.bounds;
      const showPill = phase === 'preview' || phase === 'countdown';
      const pillText = showPill ? (label || `${targetDisp.label} · ${db.width}×${db.height}`) : '';
      return {
        visible: true,
        targetType,
        phase,
        targetBounds,
        strokeWidth: s,
        slices: [
          {
            displayId: targetDisp.id,
            displayBounds: { ...db },
            captureLocal: { x: 0, y: 0, width: db.width, height: db.height },
            outlineBoxLocal: { x: 0, y: 0, width: db.width, height: db.height },
            edges: { left: true, right: true, top: true, bottom: true },
            corners: ['nw', 'ne', 'se', 'sw'],
            placement: 'inset',
            pillText
          }
        ]
      };
    }

    const intersected = intersectRegionWithDisplays(targetBounds, normList);
    const slices = intersected.map((sl) => {
      const db = sl.displayBounds;
      const localBox = computeLocalRegionBox(targetBounds, db);
      const cap = localBox ? localBox.localRect : sl.displayLocalDip;
      const edges = localBox ? localBox.edges : { left: true, right: true, top: true, bottom: true };

      const left = edges.left ? Math.max(0, cap.x - s) : 0;
      const top = edges.top ? Math.max(0, cap.y - s) : 0;
      const right = edges.right ? Math.min(db.width, cap.x + cap.width + s) : db.width;
      const bottom = edges.bottom ? Math.min(db.height, cap.y + cap.height + s) : db.height;

      const corners = [];
      if (edges.left && edges.top) corners.push('nw');
      if (edges.right && edges.top) corners.push('ne');
      if (edges.right && edges.bottom) corners.push('se');
      if (edges.left && edges.bottom) corners.push('sw');

      return {
        displayId: sl.displayId,
        displayBounds: { ...db },
        captureLocal: cap,
        outlineBoxLocal: {
          x: left,
          y: top,
          width: Math.max(2, right - left),
          height: Math.max(2, bottom - top)
        },
        edges,
        corners,
        placement: 'outset',
        pillText: ''
      };
    });

    return {
      visible: slices.length > 0,
      targetType,
      phase,
      targetBounds,
      strokeWidth: s,
      slices
    };
  }

  function hasBoundsChanged(prev, next, thresholdDip = 1) {
    if (!prev && !next) return false;
    if (!prev || !next) return true;
    if (Boolean(prev.isMinimized) !== Boolean(next.isMinimized)) return true;
    if (Boolean(prev.isOnScreen) !== Boolean(next.isOnScreen)) return true;
    const t = Number(thresholdDip) || 1;
    return (
      Math.abs((Number(prev.x) || 0) - (Number(next.x) || 0)) >= t ||
      Math.abs((Number(prev.y) || 0) - (Number(next.y) || 0)) >= t ||
      Math.abs((Number(prev.width) || 0) - (Number(next.width) || 0)) >= t ||
      Math.abs((Number(prev.height) || 0) - (Number(next.height) || 0)) >= t
    );
  }

  return {
    MIN_REGION_SIZE,
    MIN_SLICE_CROP,
    snapEven,
    snapEvenFloor,
    normalizeDisplays,
    computeVirtualDesktopBounds,
    intersectRegionWithDisplays,
    findAnchorSlice,
    normalizeRegion,
    computeStreamCropForSlice,
    computeCanvasLayoutForRegion,
    computeLocalRegionBox,
    resizeVirtualRegionByHandle,
    applyAspectPresetInVirtualDesktop,
    reconcileRegionAfterDisplayChange,
    matchDisplaySources,
    computeCaptureTargetBounds,
    computeOutlineLayout,
    hasBoundsChanged
  };
});
