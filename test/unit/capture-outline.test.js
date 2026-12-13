'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const geom = require(path.resolve(__dirname, '../../src/shared/region-geometry.js'));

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
