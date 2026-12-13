'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const geom = require(path.resolve(__dirname, '../../src/shared/region-geometry.js'));

test('E1 geometry: side-by-side displays ([0,0,1920,1080]@1x + [1920,0,2560,1440]@1x)', () => {
  const displays = [
    { id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: '2', isPrimary: false, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, scaleFactor: 1 }
  ];
  const vb = geom.computeVirtualDesktopBounds(displays);
  assert.deepEqual(vb, { x: 0, y: 0, width: 4480, height: 1440 });

  const region = geom.normalizeRegion({ x: 2100, y: 120, width: 801, height: 601 }, displays);
  assert.equal(region.x, 2100);
  assert.equal(region.y, 120);
  assert.equal(region.width, 802);
  assert.equal(region.height, 602);
  assert.equal(region.displayId, '2');
  assert.deepEqual(region.displayIds, ['2']);

  const slices = geom.intersectRegionWithDisplays(region, displays);
  assert.equal(slices.length, 1);
  assert.deepEqual(slices[0].displayLocalDip, { x: 180, y: 120, width: 802, height: 602 });
  assert.deepEqual(slices[0].regionOffsetDip, { x: 0, y: 0, width: 802, height: 602 });
});

test('E1 geometry: vertically stacked displays ([0,-1080,1920,1080]@1x above [0,0,1920,1080]@1x)', () => {
  const displays = [
    { id: 'top', isPrimary: false, bounds: { x: 0, y: -1080, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 'main', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }
  ];
  const vb = geom.computeVirtualDesktopBounds(displays);
  assert.deepEqual(vb, { x: 0, y: -1080, width: 1920, height: 2160 });

  const region = geom.normalizeRegion({ x: 400, y: -600, width: 800, height: 900 }, displays);
  assert.equal(region.y, -600);
  assert.deepEqual(region.displayIds, ['top', 'main']);
  assert.equal(region.displayId, 'top'); // 600px height > 300px height

  const slices = geom.intersectRegionWithDisplays(region, displays);
  assert.equal(slices.length, 2);
  assert.deepEqual(slices[0].displayLocalDip, { x: 400, y: 480, width: 800, height: 600 });
  assert.deepEqual(slices[0].regionOffsetDip, { x: 0, y: 0, width: 800, height: 600 });
  assert.deepEqual(slices[1].displayLocalDip, { x: 400, y: 0, width: 800, height: 300 });
  assert.deepEqual(slices[1].regionOffsetDip, { x: 0, y: 600, width: 800, height: 300 });
});

test('E1 geometry: negative-origin left monitor ([-1920,0,1920,1080]@1x + [0,0,1920,1080]@1x)', () => {
  const displays = [
    { id: 'left', isPrimary: false, bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 'right', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }
  ];
  const region = geom.normalizeRegion({ x: -1600, y: 100, width: 1000, height: 700 }, displays);
  assert.equal(region.x, -1600);
  assert.equal(region.displayId, 'left');
  assert.deepEqual(region.displayIds, ['left']);

  const slices = geom.intersectRegionWithDisplays(region, displays);
  assert.equal(slices.length, 1);
  assert.deepEqual(slices[0].displayLocalDip, { x: 320, y: 100, width: 1000, height: 700 });
  const crop = geom.computeStreamCropForSlice(slices[0], 1920, 1080);
  assert.deepEqual({ sx: crop.sx, sy: crop.sy, sw: crop.sw, sh: crop.sh }, { sx: 320, sy: 100, sw: 1000, sh: 700 });
});

test('E1 geometry: 150% scaling and mixed 1.0 + 1.5 spanning region', () => {
  const displays = [
    { id: 'p1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 's2', isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }
  ];

  // Entirely on 150% display
  const single = geom.normalizeRegion({ x: 2020, y: 120, width: 642, height: 362 }, displays);
  const singleSlices = geom.intersectRegionWithDisplays(single, displays);
  const singleCrop = geom.computeStreamCropForSlice(singleSlices[0], 2880, 1620);
  assert.equal(singleCrop.sx, 150);
  assert.equal(singleCrop.sy, 180);
  assert.equal(singleCrop.sw % 2, 0);
  assert.equal(singleCrop.sh % 2, 0);
  assert.ok(singleCrop.sx + singleCrop.sw <= 2880);
  assert.ok(singleCrop.sy + singleCrop.sh <= 1620);

  // Spanning 1.0x and 1.5x displays
  const span = geom.normalizeRegion({ x: 1420, y: 100, width: 1000, height: 600 }, displays);
  assert.deepEqual(span.displayIds, ['p1', 's2']);
  const slices = geom.intersectRegionWithDisplays(span, displays);
  assert.equal(slices.length, 2);

  const crop1 = geom.computeStreamCropForSlice(slices[0], 1920, 1080);
  const crop2 = geom.computeStreamCropForSlice(slices[1], 2880, 1620);
  assert.deepEqual({ sx: crop1.sx, sy: crop1.sy, sw: crop1.sw, sh: crop1.sh }, { sx: 1420, sy: 100, sw: 500, sh: 600 });
  assert.deepEqual({ sx: crop2.sx, sy: crop2.sy, sw: crop2.sw, sh: crop2.sh }, { sx: 0, sy: 150, sw: 750, sh: 900 });

  const layout = geom.computeCanvasLayoutForRegion(span, slices, '1080p');
  assert.equal(layout.canvasW % 2, 0);
  assert.equal(layout.canvasH % 2, 0);
  assert.ok(layout.canvasW <= 1920 && layout.canvasH <= 1080);
  assert.equal(layout.placements.length, 2);
  // Adjacent slices meet cleanly with zero gap across monitor seam
  assert.equal(layout.placements[0].dx + layout.placements[0].dw, layout.placements[1].dx);
  assert.equal(layout.placements[1].dx + layout.placements[1].dw, layout.canvasW);
});

test('E1 geometry: computeLocalRegionBox suppresses internal monitor seam borders and handles', () => {
  const displays = [
    { id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: '2', isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }
  ];
  const draft = { x: 1520, y: 200, width: 800, height: 500 };

  const leftBox = geom.computeLocalRegionBox(draft, displays[0].bounds);
  assert.deepEqual(leftBox.localRect, { x: 1520, y: 200, width: 400, height: 500 });
  assert.deepEqual(leftBox.edges, { left: true, right: false, top: true, bottom: true });
  assert.equal(leftBox.handles.includes('nw'), true);
  assert.equal(leftBox.handles.includes('ne'), false);
  assert.equal(leftBox.handles.includes('e'), false);

  const rightBox = geom.computeLocalRegionBox(draft, displays[1].bounds);
  assert.deepEqual(rightBox.localRect, { x: 0, y: 200, width: 400, height: 500 });
  assert.deepEqual(rightBox.edges, { left: false, right: true, top: true, bottom: true });
  assert.equal(rightBox.handles.includes('ne'), true);
  assert.equal(rightBox.handles.includes('nw'), false);
  assert.equal(rightBox.handles.includes('w'), false);
});

test('E1 geometry: display removal/metrics change clamps surviving >= 64x64 or resets when < 64x64', () => {
  const disp1 = { id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 };
  const disp2 = { id: '2', isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 };

  // Spanning region where 200px survives on disp1 when disp2 disconnects -> adjusted
  const surviving = geom.reconcileRegionAfterDisplayChange(
    { x: 1720, y: 100, width: 600, height: 400 },
    [disp1]
  );
  assert.equal(surviving.action, 'adjusted');
  assert.deepEqual(surviving.region, {
    x: 1720,
    y: 100,
    width: 200,
    height: 400,
    displayId: '1',
    displayIds: ['1'],
    scaleFactor: 1
  });

  // Region mostly on disp2 (only 20px on disp1) when disp2 disconnects -> reset
  const lost = geom.reconcileRegionAfterDisplayChange(
    { x: 1900, y: 100, width: 600, height: 400 },
    [disp1]
  );
  assert.equal(lost.action, 'reset');
  assert.equal(lost.region, null);
});

test('E1 geometry: matchDisplaySources correlates by display_id with index fallback when empty', () => {
  const displays = [
    { id: '10', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    { id: '20', isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } }
  ];
  const matched = geom.matchDisplaySources(displays, [
    { id: 'screen:20:0', display_id: '20' },
    { id: 'screen:10:0', display_id: '10' }
  ]);
  assert.equal(matched.get('10').id, 'screen:10:0');
  assert.equal(matched.get('20').id, 'screen:20:0');

  const fallback = geom.matchDisplaySources(displays, [
    { id: 'screen:0:0', display_id: '' },
    { id: 'screen:1:0', display_id: '' }
  ]);
  assert.equal(fallback.get('10').id, 'screen:0:0');
  assert.equal(fallback.get('20').id, 'screen:1:0');
});
