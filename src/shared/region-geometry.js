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
    const scaleFactor =
      d && Number.isFinite(Number(d.scaleFactor)) && Number(d.scaleFactor) > 0
        ? Number(d.scaleFactor)
        : 1;
    const pbRaw = d && d.physBounds;
    const physBounds =
      pbRaw &&
      Number.isFinite(Number(pbRaw.width)) &&
      Number.isFinite(Number(pbRaw.height)) &&
      Number(pbRaw.width) > 0 &&
      Number(pbRaw.height) > 0
        ? {
            x: Math.round(Number(pbRaw.x) || 0),
            y: Math.round(Number(pbRaw.y) || 0),
            width: Math.max(2, Math.round(Number(pbRaw.width))),
            height: Math.max(2, Math.round(Number(pbRaw.height)))
          }
        : null;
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
      scaleFactor,
      ...(physBounds ? { physBounds } : {})
    };
  }

  /**
   * Ensure every normalized display carries exact physical pixel bounds (`physBounds`).
   * Preserves OS-supplied `physBounds` when present; otherwise derives edge-aligned
   * physical topology anchored at the primary display so mixed-DPI and negative-origin
   * conversions stay origin-accurate without dividing global coordinates by scaleFactor.
   */
  function deriveDisplayPhysicalBounds(displays) {
    const list = normalizeDisplays(displays);
    const resolved = new Map();

    for (const d of list) {
      if (d.physBounds) {
        resolved.set(d.id, { ...d.physBounds });
      }
    }

    const primary = list.find((d) => d.isPrimary) || list[0];
    if (primary && !resolved.has(primary.id)) {
      const sf = primary.scaleFactor;
      resolved.set(primary.id, {
        x: Math.round(primary.bounds.x * sf),
        y: Math.round(primary.bounds.y * sf),
        width: Math.max(2, Math.round(primary.bounds.width * sf)),
        height: Math.max(2, Math.round(primary.bounds.height * sf))
      });
    }

    let progress = true;
    while (progress && resolved.size < list.length) {
      progress = false;
      for (const d of list) {
        if (resolved.has(d.id)) continue;
        const pw = Math.max(2, Math.round(d.bounds.width * d.scaleFactor));
        const ph = Math.max(2, Math.round(d.bounds.height * d.scaleFactor));
        let placed = null;
        for (const ref of list) {
          const refPhys = resolved.get(ref.id);
          if (!refPhys) continue;
          const rb = ref.bounds;
          const db = d.bounds;
          const vOverlap = Math.min(db.y + db.height, rb.y + rb.height) > Math.max(db.y, rb.y);
          const hOverlap = Math.min(db.x + db.width, rb.x + rb.width) > Math.max(db.x, rb.x);
          if (Math.abs(db.x - (rb.x + rb.width)) <= 2 && vOverlap) {
            placed = {
              x: refPhys.x + refPhys.width,
              y: Math.round(refPhys.y + (db.y - rb.y) * ref.scaleFactor),
              width: pw,
              height: ph
            };
            break;
          }
          if (Math.abs((db.x + db.width) - rb.x) <= 2 && vOverlap) {
            placed = {
              x: refPhys.x - pw,
              y: Math.round(refPhys.y + (db.y - rb.y) * ref.scaleFactor),
              width: pw,
              height: ph
            };
            break;
          }
          if (Math.abs(db.y - (rb.y + rb.height)) <= 2 && hOverlap) {
            placed = {
              x: Math.round(refPhys.x + (db.x - rb.x) * ref.scaleFactor),
              y: refPhys.y + refPhys.height,
              width: pw,
              height: ph
            };
            break;
          }
          if (Math.abs((db.y + db.height) - rb.y) <= 2 && hOverlap) {
            placed = {
              x: Math.round(refPhys.x + (db.x - rb.x) * ref.scaleFactor),
              y: refPhys.y - ph,
              width: pw,
              height: ph
            };
            break;
          }
        }
        if (placed) {
          resolved.set(d.id, placed);
          progress = true;
        }
      }
    }

    return list.map((d) => {
      const pb = resolved.get(d.id) || {
        x: Math.round(d.bounds.x * d.scaleFactor),
        y: Math.round(d.bounds.y * d.scaleFactor),
        width: Math.max(2, Math.round(d.bounds.width * d.scaleFactor)),
        height: Math.max(2, Math.round(d.bounds.height * d.scaleFactor))
      };
      return { ...d, physBounds: pb };
    });
  }

  function resolveDisplayForRect(rect, displays) {
    const list = deriveDisplayPhysicalBounds(displays);
    if (!rect || !Number.isFinite(Number(rect.width)) || !Number.isFinite(Number(rect.height))) {
      return list.find((d) => d.isPrimary) || list[0];
    }
    const r = {
      x: Number(rect.x) || 0,
      y: Number(rect.y) || 0,
      width: Math.max(1, Number(rect.width) || 1),
      height: Math.max(1, Number(rect.height) || 1)
    };
    let best = null;
    let bestArea = 0;
    for (const d of list) {
      const inter = intersectRects(r, d.bounds);
      const area = inter ? inter.width * inter.height : 0;
      if (area > bestArea || (area > 0 && area === bestArea && d.isPrimary && (!best || !best.isPrimary))) {
        best = d;
        bestArea = area;
      }
    }
    return best || findNearestDisplay(r, list);
  }

  /**
   * Convert a physical-pixel rectangle to logical virtual-desktop DIPs using the
   * anchor display's physical origin and scaleFactor (Audit A-GEOM-1).
   */
  function physicalRectToDip(physRect, displays) {
    if (!physRect || typeof physRect !== 'object') return null;
    const rawW = physRect.physWidth !== undefined ? physRect.physWidth : physRect.width;
    const rawH = physRect.physHeight !== undefined ? physRect.physHeight : physRect.height;
    if (!Number.isFinite(Number(rawW)) || !Number.isFinite(Number(rawH))) return null;
    const pr = {
      x: Math.round(Number(physRect.physX !== undefined ? physRect.physX : physRect.x) || 0),
      y: Math.round(Number(physRect.physY !== undefined ? physRect.physY : physRect.y) || 0),
      width: Math.max(0, Math.round(Number(rawW) || 0)),
      height: Math.max(0, Math.round(Number(rawH) || 0))
    };
    const list = deriveDisplayPhysicalBounds(displays);
    let anchor = null;
    let bestArea = 0;
    for (const d of list) {
      const inter = intersectRects(
        { x: pr.x, y: pr.y, width: Math.max(1, pr.width), height: Math.max(1, pr.height) },
        d.physBounds
      );
      const area = inter ? inter.width * inter.height : 0;
      if (area > bestArea || (area > 0 && area === bestArea && d.isPrimary && (!anchor || !anchor.isPrimary))) {
        anchor = d;
        bestArea = area;
      }
    }
    if (!anchor) {
      const cx = pr.x + pr.width / 2;
      const cy = pr.y + pr.height / 2;
      let bestDist = Infinity;
      for (const d of list) {
        const pb = d.physBounds;
        const nx = Math.max(pb.x, Math.min(cx, pb.x + pb.width));
        const ny = Math.max(pb.y, Math.min(cy, pb.y + pb.height));
        const dist = (cx - nx) * (cx - nx) + (cy - ny) * (cy - ny);
        if (dist < bestDist || (dist === bestDist && d.isPrimary && (!anchor || !anchor.isPrimary))) {
          anchor = d;
          bestDist = dist;
        }
      }
    }
    const sf = anchor.scaleFactor || 1;
    return {
      x: Math.round(anchor.bounds.x + (pr.x - anchor.physBounds.x) / sf),
      y: Math.round(anchor.bounds.y + (pr.y - anchor.physBounds.y) / sf),
      width: Math.max(0, Math.round(pr.width / sf)),
      height: Math.max(0, Math.round(pr.height / sf)),
      displayId: anchor.id,
      scaleFactor: sf
    };
  }

  /**
   * Convert a logical virtual-desktop DIP rectangle to physical screen pixels
   * using the anchor display's physical origin and scaleFactor (Audit A-GEOM-1).
   */
  function dipRectToPhysical(dipRect, displays) {
    if (!dipRect || typeof dipRect !== 'object') return null;
    if (!Number.isFinite(Number(dipRect.width)) || !Number.isFinite(Number(dipRect.height))) return null;
    const dr = {
      x: Number(dipRect.x) || 0,
      y: Number(dipRect.y) || 0,
      width: Math.max(0, Number(dipRect.width) || 0),
      height: Math.max(0, Number(dipRect.height) || 0)
    };
    const anchor = resolveDisplayForRect(dr, displays);
    const sf = anchor.scaleFactor || 1;
    return {
      x: Math.round(anchor.physBounds.x + (dr.x - anchor.bounds.x) * sf),
      y: Math.round(anchor.physBounds.y + (dr.y - anchor.bounds.y) * sf),
      width: Math.max(0, Math.round(dr.width * sf)),
      height: Math.max(0, Math.round(dr.height * sf)),
      displayId: anchor.id,
      scaleFactor: sf
    };
  }

  function computeDefaultRegionForDisplay(display, displays) {
    const list = normalizeDisplays(displays);
    const target = display ? normalizeDisplay(display, 0) : (list.find((d) => d.isPrimary) || list[0]);
    const ref = target.workArea || target.bounds;
    const width = Math.min(1280, ref.width);
    const height = Math.min(720, ref.height);
    const x = Math.round(ref.x + (ref.width - width) / 2);
    const y = Math.round(ref.y + (ref.height - height) / 2);
    return normalizeRegion({ x, y, width, height }, list);
  }

  function computeCanvasSizeForFrame(frameWidth, frameHeight, quality = '1080p', minSize = MIN_REGION_SIZE) {
    const maxW = quality === '720p' ? 1280 : 1920;
    const maxH = quality === '720p' ? 720 : 1080;
    const fw = Math.max(2, Number(frameWidth) || minSize);
    const fh = Math.max(2, Number(frameHeight) || minSize);
    const scale = Math.min(1, maxW / fw, maxH / fh);
    const canvasW = Math.min(maxW, snapEven(fw * scale, Math.min(minSize, maxW)));
    const canvasH = Math.min(maxH, snapEven(fh * scale, Math.min(minSize, maxH)));
    return { canvasW, canvasH, scale };
  }

  /**
   * Compute the exact capture crop for an app window stream from native true-frame bounds
   * (shadow excluded) so capture rect == outline rect == true frame within 2 px on macOS
   * and Windows alike (Audit A-GEOM-2, A-GEOM-3).
   */
  function computeWindowCaptureCrop({ windowBounds, displays = [], streamWidth, streamHeight } = {}) {
    const rawW = Math.max(2, Math.round(Number(streamWidth) || 0));
    const rawH = Math.max(2, Math.round(Number(streamHeight) || 0));
    if (!windowBounds || !Number.isFinite(Number(windowBounds.width)) || !Number.isFinite(Number(windowBounds.height))) {
      return {
        sx: 0,
        sy: 0,
        sw: rawW,
        sh: rawH,
        trueFrameDip: null,
        trueFramePhys: { x: 0, y: 0, width: rawW, height: rawH },
        displayId: null,
        scaleFactor: 1,
        cropped: false
      };
    }

    const trueFrameDip = {
      x: Math.round(Number(windowBounds.x) || 0),
      y: Math.round(Number(windowBounds.y) || 0),
      width: Math.max(2, Math.round(Number(windowBounds.width) || 2)),
      height: Math.max(2, Math.round(Number(windowBounds.height) || 2))
    };
    const anchor = resolveDisplayForRect(trueFrameDip, displays);
    const sf = anchor.scaleFactor || 1;
    const hasExplicitPhys =
      windowBounds.physBounds &&
      Number.isFinite(Number(windowBounds.physBounds.width)) &&
      Number.isFinite(Number(windowBounds.physBounds.height)) &&
      Number(windowBounds.physBounds.width) >= 2 &&
      Number(windowBounds.physBounds.height) >= 2;
    const trueFramePhys = hasExplicitPhys
      ? {
          x: Math.round(Number(windowBounds.physBounds.x) || 0),
          y: Math.round(Number(windowBounds.physBounds.y) || 0),
          width: Math.round(Number(windowBounds.physBounds.width)),
          height: Math.round(Number(windowBounds.physBounds.height))
        }
      : dipRectToPhysical(trueFrameDip, [anchor]);

    const expectedW = Math.max(2, trueFramePhys.width);
    const expectedH = Math.max(2, trueFramePhys.height);

    let insets = null;
    if (windowBounds.shadowInsets && typeof windowBounds.shadowInsets === 'object') {
      insets = {
        left: Math.max(0, Math.round(Number(windowBounds.shadowInsets.left) || 0)),
        top: Math.max(0, Math.round(Number(windowBounds.shadowInsets.top) || 0)),
        right: Math.max(0, Math.round(Number(windowBounds.shadowInsets.right) || 0)),
        bottom: Math.max(0, Math.round(Number(windowBounds.shadowInsets.bottom) || 0))
      };
    } else if (
      windowBounds.outerPhysBounds &&
      Number.isFinite(Number(windowBounds.outerPhysBounds.width)) &&
      Number.isFinite(Number(windowBounds.outerPhysBounds.height))
    ) {
      const op = windowBounds.outerPhysBounds;
      insets = {
        left: Math.max(0, Math.round(trueFramePhys.x - Number(op.x))),
        top: Math.max(0, Math.round(trueFramePhys.y - Number(op.y))),
        right: Math.max(0, Math.round((Number(op.x) + Number(op.width)) - (trueFramePhys.x + expectedW))),
        bottom: Math.max(0, Math.round((Number(op.y) + Number(op.height)) - (trueFramePhys.y + expectedH)))
      };
    }

    // Case A: Stream already matches the true shadow-excluded frame within 2px (e.g. macOS SCK or frameless Win32)
    if (Math.abs(rawW - expectedW) <= 2 && Math.abs(rawH - expectedH) <= 2) {
      return {
        sx: 0,
        sy: 0,
        sw: rawW,
        sh: rawH,
        trueFrameDip,
        trueFramePhys,
        displayId: anchor.id,
        scaleFactor: sf,
        cropped: false
      };
    }

    // Case B: Stream includes known OS/DWM outer shadow borders (e.g. Windows GetWindowRect vs DWMWA_EXTENDED_FRAME_BOUNDS)
    if (insets && (insets.left + insets.right > 0 || insets.top + insets.bottom > 0)) {
      const outerW = expectedW + insets.left + insets.right;
      const outerH = expectedH + insets.top + insets.bottom;
      if (Math.abs(rawW - outerW) <= 2 && Math.abs(rawH - outerH) <= 2) {
        const sx = Math.max(0, Math.min(rawW - 2, insets.left));
        const sy = Math.max(0, Math.min(rawH - 2, insets.top));
        const sw = Math.max(2, Math.min(rawW - sx, expectedW));
        const sh = Math.max(2, Math.min(rawH - sy, expectedH));
        return {
          sx,
          sy,
          sw,
          sh,
          trueFrameDip,
          trueFramePhys,
          displayId: anchor.id,
          scaleFactor: sf,
          cropped: sx > 0 || sy > 0 || sw < rawW || sh < rawH
        };
      }
      // Scaled outer frame (stream proportionally scaled vs outerPhysBounds).
      // Only strip scaled shadow insets when the stream aspect ratio matches outerW/outerH
      // strictly better than shadow-free expectedW/expectedH AND does not already match
      // exact logical DIP dimensions (prevents over-cropping shadow-free scaled WGC streams).
      if (outerW > 0 && outerH > 0) {
        const rx = rawW / outerW;
        const ry = rawH / outerH;
        const streamAspect = rawW / Math.max(1, rawH);
        const outerAspect = outerW / Math.max(1, outerH);
        const frameAspect = expectedW / Math.max(1, expectedH);
        const outerAspectDiff = Math.abs(streamAspect - outerAspect);
        const frameAspectDiff = Math.abs(streamAspect - frameAspect);
        const matchesDipFrame =
          Math.abs(rawW - trueFrameDip.width) <= 2 && Math.abs(rawH - trueFrameDip.height) <= 2;
        if (
          !matchesDipFrame &&
          Math.abs(rx - ry) <= 0.015 &&
          outerAspectDiff <= 0.015 &&
          outerAspectDiff < frameAspectDiff
        ) {
          const sx = Math.max(0, Math.min(rawW - 2, Math.round(insets.left * rx)));
          const sy = Math.max(0, Math.min(rawH - 2, Math.round(insets.top * ry)));
          const sw = Math.max(2, Math.min(rawW - sx, Math.round(expectedW * rx)));
          const sh = Math.max(2, Math.min(rawH - sy, Math.round(expectedH * ry)));
          return {
            sx,
            sy,
            sw,
            sh,
            trueFrameDip,
            trueFramePhys,
            displayId: anchor.id,
            scaleFactor: sf,
            cropped: sx > 0 || sy > 0 || sw < rawW || sh < rawH
          };
        }
      }
    }

    // Case C: Modest unlabelled shadow/framing padding around expected true frame (e.g. legacy CGWindow shadow)
    const padX = rawW - expectedW;
    const padY = rawH - expectedH;
    if (padX >= 0 && padY >= 0 && (padX > 2 || padY > 2) && padX <= 200 && padY <= 200) {
      const sx = Math.max(0, Math.min(rawW - 2, Math.round(padX / 2)));
      const sy = Math.max(0, Math.min(rawH - 2, Math.round(padY / 2)));
      const sw = Math.max(2, Math.min(rawW - sx, expectedW));
      const sh = Math.max(2, Math.min(rawH - sy, expectedH));
      return {
        sx,
        sy,
        sw,
        sh,
        trueFrameDip,
        trueFramePhys,
        displayId: anchor.id,
        scaleFactor: sf,
        cropped: true
      };
    }

    // Case D: Unmatched / mid-resize stream — pass through uncropped
    return {
      sx: 0,
      sy: 0,
      sw: rawW,
      sh: rawH,
      trueFrameDip,
      trueFramePhys,
      displayId: anchor.id,
      scaleFactor: sf,
      cropped: false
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

    const canvasW = Math.min(maxW, snapEven(rw * outputScale, MIN_REGION_SIZE));
    const canvasH = Math.min(maxH, snapEven(rh * outputScale, MIN_REGION_SIZE));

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

  const QUICKCAST_OWN_WINDOW_TITLES = new Set([
    'quickcast',
    'quickcast: local screen recorder',
    'quickcast camera',
    'quickcast controls',
    'quickcast countdown',
    'quickcast capture outline',
    'quickcast annotator',
    'select capture region'
  ]);

  function extractCanonicalWindowId(val) {
    if (val === null || val === undefined) return '';
    const raw = String(val).trim();
    if (!raw) return '';
    if (raw.startsWith('window:')) {
      const part = raw.split(':')[1] || '';
      return /^\d+$/.test(part) ? part : '';
    }
    return /^\d+$/.test(raw) ? raw : '';
  }

  function isQuickCastOwnWindow(target, ownPid = null, ownWindowIds = null) {
    if (!target || typeof target !== 'object') return false;
    if (target.targetType && target.targetType !== 'window') return false;
    if (target.isOwnWindow === true) return true;
    const bundleId = String(target.bundleId || (target.windowBounds && target.windowBounds.bundleId) || '').trim().toLowerCase();
    if (bundleId === 'com.quickcast.mac') return true;

    const idSet = ownWindowIds instanceof Set
      ? ownWindowIds
      : Array.isArray(ownWindowIds)
        ? new Set(ownWindowIds.map(String))
        : null;
    const rawId = target.sourceId != null ? String(target.sourceId) : (target.id != null ? String(target.id) : '');
    const canonId = extractCanonicalWindowId(target.windowId != null ? target.windowId : rawId);
    if (idSet && ((rawId && idSet.has(rawId)) || (canonId && idSet.has(canonId)))) {
      return true;
    }

    const candidatePid =
      target.ownerPid != null
        ? Number(target.ownerPid)
        : (target.windowBounds && target.windowBounds.ownerPid != null ? Number(target.windowBounds.ownerPid) : null);
    if (ownPid != null && Number.isFinite(Number(ownPid)) && candidatePid != null && Number.isFinite(candidatePid)) {
      return candidatePid === Number(ownPid);
    }

    // Fallback only when PID and native window ID are unavailable
    const title = String(target.title || target.name || (target.windowBounds && target.windowBounds.title) || '').trim().toLowerCase();
    if (title && QUICKCAST_OWN_WINDOW_TITLES.has(title)) {
      return true;
    }
    return false;
  }

  /**
   * Pure capture-outline visibility state machine (Audit A-OUT-1..5).
   * Focus never controls outline visibility: idle is always hidden unless the user
   * hovers a picker source card or explicitly enables the Preview toggle.
   */
  function decideOutlineVisibility({
    recordingStatus = 'idle',
    regionSelectorOpen = false,
    hoverTarget = null,
    previewToggleOn = false,
    selectedTarget = null,
    recordingTarget = null,
    ownPid = null,
    ownWindowIds = null
  } = {}) {
    if (regionSelectorOpen) {
      return { visible: false, phase: null, reason: 'region-selector-open', target: null, trackWindow: false };
    }
    if (recordingStatus === 'finalizing') {
      return { visible: false, phase: null, reason: 'finalizing', target: null, trackWindow: false };
    }
    if (recordingStatus === 'countdown' || recordingStatus === 'recording' || recordingStatus === 'paused') {
      const target = recordingTarget || selectedTarget || null;
      if (!target) {
        return { visible: false, phase: null, reason: 'no-target', target: null, trackWindow: false };
      }
      if (target.targetType === 'window' && isQuickCastOwnWindow(target, ownPid, ownWindowIds)) {
        return { visible: false, phase: null, reason: 'own-window', target: null, trackWindow: false };
      }
      if (target.targetType === 'region' && !target.region) {
        return { visible: false, phase: null, reason: 'no-region', target: null, trackWindow: false };
      }
      return {
        visible: true,
        phase: recordingStatus,
        reason: recordingStatus,
        target,
        trackWindow: target.targetType === 'window'
      };
    }

    // Idle state: ONLY picker hover or explicit Preview toggle may show preview outline.
    if (hoverTarget) {
      if (hoverTarget.targetType === 'window' && isQuickCastOwnWindow(hoverTarget, ownPid, ownWindowIds)) {
        return { visible: false, phase: null, reason: 'own-window', target: null, trackWindow: false };
      }
      if (hoverTarget.targetType === 'region' && !hoverTarget.region) {
        return { visible: false, phase: null, reason: 'no-region', target: null, trackWindow: false };
      }
      return {
        visible: true,
        phase: 'preview',
        reason: 'hover',
        target: hoverTarget,
        trackWindow: hoverTarget.targetType === 'window'
      };
    }

    if (previewToggleOn && selectedTarget) {
      if (selectedTarget.targetType === 'window' && isQuickCastOwnWindow(selectedTarget, ownPid, ownWindowIds)) {
        return { visible: false, phase: null, reason: 'own-window', target: null, trackWindow: false };
      }
      if (selectedTarget.targetType === 'region' && !selectedTarget.region) {
        return { visible: false, phase: null, reason: 'no-region', target: null, trackWindow: false };
      }
      return {
        visible: true,
        phase: 'preview',
        reason: 'preview-toggle',
        target: selectedTarget,
        trackWindow: selectedTarget.targetType === 'window'
      };
    }

    return { visible: false, phase: null, reason: 'idle', target: null, trackWindow: false };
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
    QUICKCAST_OWN_WINDOW_TITLES,
    snapEven,
    snapEvenFloor,
    extractCanonicalWindowId,
    isQuickCastOwnWindow,
    decideOutlineVisibility,
    normalizeDisplays,
    deriveDisplayPhysicalBounds,
    resolveDisplayForRect,
    physicalRectToDip,
    dipRectToPhysical,
    computeDefaultRegionForDisplay,
    computeCanvasSizeForFrame,
    computeWindowCaptureCrop,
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
