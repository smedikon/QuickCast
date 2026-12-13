'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const geom = require(path.join(ROOT, 'src', 'shared', 'region-geometry.js'));
const { applyOutlineUpdateToDom } = require(path.join(ROOT, 'src', 'renderer', 'capture-outline.js'));

const DUAL_DISPLAYS = [
  { id: 'left', isPrimary: false, label: 'Display 2', bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
  { id: 'main', isPrimary: true, label: 'Display 1', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }
];

test('E2 outline geometry: region target bounds equal capture bounds across single and spanning displays', () => {
  // 1. Single secondary display with negative origin
  const secRegion = { x: -1600, y: 120, width: 800, height: 500 };
  const secLayout = geom.computeOutlineLayout({
    targetType: 'region',
    region: secRegion,
    displays: DUAL_DISPLAYS,
    phase: 'preview'
  });
  assert.equal(secLayout.visible, true);
  assert.deepEqual(secLayout.targetBounds, secRegion);
  assert.equal(secLayout.slices.length, 1);
  assert.deepEqual(secLayout.slices[0].captureLocal, { x: 320, y: 120, width: 800, height: 500 });
  // Outset by 3px
  assert.deepEqual(secLayout.slices[0].outlineBoxLocal, { x: 317, y: 117, width: 806, height: 506 });
  assert.deepEqual(secLayout.slices[0].edges, { left: true, right: true, top: true, bottom: true });

  // 2. Spanning two displays: internal seam suppressed, outer edges outset & clamped
  const spanRegion = { x: -400, y: 0, width: 1000, height: 600 };
  const spanLayout = geom.computeOutlineLayout({
    targetType: 'region',
    region: spanRegion,
    displays: DUAL_DISPLAYS,
    phase: 'recording'
  });
  assert.equal(spanLayout.visible, true);
  assert.deepEqual(spanLayout.targetBounds, spanRegion);
  assert.equal(spanLayout.slices.length, 2);

  const leftSlice = spanLayout.slices.find((s) => s.displayId === 'left');
  const mainSlice = spanLayout.slices.find((s) => s.displayId === 'main');
  assert.equal(leftSlice.edges.right, false, 'Internal right seam must be suppressed');
  assert.equal(mainSlice.edges.left, false, 'Internal left seam must be suppressed');
  // Top edge is flush at y=0, so clamped to 0 (not -3)
  assert.equal(leftSlice.outlineBoxLocal.y, 0);
  assert.equal(mainSlice.outlineBoxLocal.y, 0);
});

test('E2 outline geometry: whole screen target uses inset outline and shows corner pill only in preview/countdown', () => {
  const preview = geom.computeOutlineLayout({
    targetType: 'screen',
    display: DUAL_DISPLAYS[0],
    displays: DUAL_DISPLAYS,
    phase: 'preview'
  });
  assert.equal(preview.visible, true);
  assert.deepEqual(preview.targetBounds, DUAL_DISPLAYS[0].bounds);
  assert.equal(preview.slices[0].placement, 'inset');
  assert.deepEqual(preview.slices[0].outlineBoxLocal, { x: 0, y: 0, width: 1920, height: 1080 });
  assert.match(preview.slices[0].pillText, /Display 2.*1920×1080/);

  const recording = geom.computeOutlineLayout({
    targetType: 'screen',
    display: DUAL_DISPLAYS[0],
    displays: DUAL_DISPLAYS,
    phase: 'recording'
  });
  assert.equal(recording.slices[0].pillText, '', 'Corner pill must be hidden once recording begins');
});

test('E2 outline geometry: app window target outset, flush-edge clamp, cross-display split, and minimized hide', () => {
  // Normal window on secondary display
  const winLayout = geom.computeOutlineLayout({
    targetType: 'window',
    windowBounds: { exists: true, isOnScreen: true, isMinimized: false, x: -1200, y: 100, width: 900, height: 600 },
    displays: DUAL_DISPLAYS,
    phase: 'recording'
  });
  assert.equal(winLayout.visible, true);
  assert.deepEqual(winLayout.targetBounds, { x: -1200, y: 100, width: 900, height: 600 });
  assert.deepEqual(winLayout.slices[0].outlineBoxLocal, { x: 717, y: 97, width: 906, height: 606 });

  // Maximized window clamped inside display edges
  const maxLayout = geom.computeOutlineLayout({
    targetType: 'window',
    windowBounds: { exists: true, isOnScreen: true, isMinimized: false, x: 0, y: 0, width: 1920, height: 1080 },
    displays: DUAL_DISPLAYS,
    phase: 'recording'
  });
  assert.deepEqual(maxLayout.slices[0].outlineBoxLocal, { x: 0, y: 0, width: 1920, height: 1080 });

  // Minimized or off-screen window hides outline
  const minLayout = geom.computeOutlineLayout({
    targetType: 'window',
    windowBounds: { exists: true, isOnScreen: false, isMinimized: true, x: 100, y: 100, width: 800, height: 600 },
    displays: DUAL_DISPLAYS,
    phase: 'recording'
  });
  assert.equal(minLayout.visible, false);
  assert.equal(minLayout.slices.length, 0);
});

test('E2 outline geometry: hasBoundsChanged enforces 1-DIP threshold and visibility transitions', () => {
  const a = { x: 100, y: 200, width: 800, height: 600, isMinimized: false, isOnScreen: true };
  assert.equal(geom.hasBoundsChanged(a, { ...a, x: 100.4 }), false);
  assert.equal(geom.hasBoundsChanged(a, { ...a, x: 101 }), true);
  assert.equal(geom.hasBoundsChanged(a, { ...a, isMinimized: true }), true);
  assert.equal(geom.hasBoundsChanged(null, a), true);
  assert.equal(geom.hasBoundsChanged(null, null), false);
});

test('E2 capture-outline.html: zero literal hex colors, strict CSP, tokens.css import', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'capture-outline.html'), 'utf8');
  const hexMatches = html.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  assert.equal(hexMatches.length, 0, `capture-outline.html must have zero literal hex colors, found: ${hexMatches.join(', ')}`);
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /@import url\("\.\/tokens\.css"\)/);
});

test('E2 capture-outline.js: applyOutlineUpdateToDom updates phase, seams, corners, and screen pill', () => {
  const makeEl = () => {
    const classes = new Set();
    const attrs = {};
    return {
      style: {},
      dataset: {},
      textContent: '',
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k] ?? null
    };
  };

  const frame = makeEl();
  const pill = makeEl();
  const corners = ['nw', 'ne', 'se', 'sw'].map((dir) => {
    const c = makeEl();
    c.dataset.corner = dir;
    return c;
  });
  const doc = {
    getElementById: (id) => (id === 'outlineFrame' ? frame : id === 'outlinePill' ? pill : null),
    querySelectorAll: (sel) => (sel === '.corner-tick' ? corners : [])
  };

  applyOutlineUpdateToDom(doc, {
    visible: true,
    phase: 'preview',
    slice: {
      outlineBoxLocal: { x: 10, y: 20, width: 300, height: 200 },
      edges: { left: true, right: false, top: true, bottom: true },
      corners: ['nw', 'sw'],
      pillText: 'Display 1 · 1920×1080'
    }
  });
  assert.equal(frame.classList.contains('visible'), true);
  assert.equal(frame.getAttribute('data-phase'), 'preview');
  assert.equal(frame.style.left, '10px');
  assert.equal(frame.style.width, '300px');
  assert.equal(frame.classList.contains('seam-right'), true);
  assert.equal(frame.classList.contains('seam-left'), false);
  assert.equal(corners[0].classList.contains('active'), true);
  assert.equal(corners[1].classList.contains('active'), false);
  assert.equal(pill.classList.contains('visible'), true);
  assert.equal(pill.textContent, 'Display 1 · 1920×1080');

  applyOutlineUpdateToDom(doc, {
    visible: true,
    phase: 'recording',
    slice: {
      outlineBoxLocal: { x: 10, y: 20, width: 300, height: 200 },
      edges: { left: true, right: true, top: true, bottom: true },
      corners: [],
      pillText: ''
    }
  });
  assert.equal(frame.getAttribute('data-phase'), 'recording');
  assert.equal(pill.classList.contains('visible'), false);

  applyOutlineUpdateToDom(doc, { visible: false });
  assert.equal(frame.classList.contains('visible'), false);
});
