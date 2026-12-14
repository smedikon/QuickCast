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

// --- Fix 3 (v2.0.3): Unified Geometry, Coordinate Conversions, Shadow Exclusion & One-Rect Identity (Audit A-GEOM-1..7) ---

test('Fix 3 regression (A-GEOM-1): physicalRectToDip & dipRectToPhysical round-trip within 1px across scaleFactors 1, 1.25, 1.5, and 2', () => {
  assert.equal(typeof geom.physicalRectToDip, 'function', 'physicalRectToDip must be exported');
  assert.equal(typeof geom.dipRectToPhysical, 'function', 'dipRectToPhysical must be exported');

  for (const sf of [1, 1.25, 1.5, 2]) {
    const displays = [
      {
        id: `d-${sf}`,
        isPrimary: true,
        bounds: { x: 0, y: 0, width: Math.round(1920 / sf), height: Math.round(1080 / sf) },
        scaleFactor: sf
      }
    ];
    const trueDip = { x: 120, y: 80, width: 400, height: 300 };
    const phys = geom.dipRectToPhysical(trueDip, displays);
    assert.equal(phys.x, Math.round(120 * sf));
    assert.equal(phys.y, Math.round(80 * sf));
    assert.equal(phys.width, Math.round(400 * sf));
    assert.equal(phys.height, Math.round(300 * sf));

    const roundTrip = geom.physicalRectToDip(phys, displays);
    assert.ok(Math.abs(roundTrip.x - trueDip.x) <= 1, `scale ${sf}: x drift ${roundTrip.x} vs ${trueDip.x}`);
    assert.ok(Math.abs(roundTrip.y - trueDip.y) <= 1, `scale ${sf}: y drift ${roundTrip.y} vs ${trueDip.y}`);
    assert.ok(Math.abs(roundTrip.width - trueDip.width) <= 1, `scale ${sf}: width drift`);
    assert.ok(Math.abs(roundTrip.height - trueDip.height) <= 1, `scale ${sf}: height drift`);
  }
});

test('Fix 3 regression (A-GEOM-1): physicalRectToDip handles mixed-DPI multi-display and negative-origin layouts without origin drift', () => {
  // Primary [0,0,1920,1080]@1x; Right [1920,0,1920,1080]@1.5x (phys [1920,0,2880,1620]);
  // Left [-2048,0,2048,1152]@1.25x (phys [-2560,0,2560,1440]); Top [0,-900,1440,900]@2x (phys [0,-1800,2880,1800])
  const displays = [
    { id: 'left', isPrimary: false, bounds: { x: -2048, y: 0, width: 2048, height: 1152 }, scaleFactor: 1.25 },
    { id: 'primary', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 'right', isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 },
    { id: 'top', isPrimary: false, bounds: { x: 0, y: -900, width: 1440, height: 900 }, scaleFactor: 2 }
  ];

  // Window on Right 1.5x monitor at DIP (2020, 100, 800, 600) -> phys (1920 + 150 = 2070, 150, 1200, 900)
  // Old win32.js bug divided global 2070/1.5 = 1380 (640 DIP error!).
  const rightDip = geom.physicalRectToDip({ physX: 2070, physY: 150, physWidth: 1200, physHeight: 900 }, displays);
  assert.deepEqual(
    { x: rightDip.x, y: rightDip.y, width: rightDip.width, height: rightDip.height, displayId: rightDip.displayId },
    { x: 2020, y: 100, width: 800, height: 600, displayId: 'right' }
  );

  // Window on Left negative-origin 1.25x monitor at DIP (-1848, 100, 800, 600) -> phys (-2560 + 250 = -2310, 125, 1000, 750)
  const leftDip = geom.physicalRectToDip({ physX: -2310, physY: 125, physWidth: 1000, physHeight: 750 }, displays);
  assert.deepEqual(
    { x: leftDip.x, y: leftDip.y, width: leftDip.width, height: leftDip.height, displayId: leftDip.displayId },
    { x: -1848, y: 100, width: 800, height: 600, displayId: 'left' }
  );

  // Window on Top negative-origin 2x Retina monitor at DIP (100, -700, 600, 400) -> phys (200, -1400, 1200, 800)
  const topDip = geom.physicalRectToDip({ physX: 200, physY: -1400, physWidth: 1200, physHeight: 800 }, displays);
  assert.deepEqual(
    { x: topDip.x, y: topDip.y, width: topDip.width, height: topDip.height, displayId: topDip.displayId },
    { x: 100, y: -700, width: 600, height: 400, displayId: 'top' }
  );
});

test('Fix 3 regression (A-GEOM-2, A-GEOM-3): computeWindowCaptureCrop strips Windows DWM shadow borders and keeps macOS SCK 1:1', () => {
  assert.equal(typeof geom.computeWindowCaptureCrop, 'function', 'computeWindowCaptureCrop must be exported');

  // 1. Windows 150% display: true frame (DWMWA_EXTENDED_FRAME_BOUNDS) is 1200x900 phys,
  //    outer GetWindowRect includes 11px invisible DWM shadow border on left, right, bottom (1222x911 phys).
  const winDisplays = [
    { id: 'win1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }
  ];
  const winBounds = {
    x: 200, y: 100, width: 800, height: 600,
    physBounds: { x: 300, y: 150, width: 1200, height: 900 },
    outerPhysBounds: { x: 289, y: 150, width: 1222, height: 911 },
    shadowInsets: { left: 11, top: 0, right: 11, bottom: 11 }
  };
  const winCrop = geom.computeWindowCaptureCrop({
    windowBounds: winBounds,
    displays: winDisplays,
    streamWidth: 1222,
    streamHeight: 911
  });
  assert.equal(winCrop.cropped, true, 'Must crop DWM shadow overrun when stream matches outerPhysBounds');
  assert.equal(winCrop.sx, 11);
  assert.equal(winCrop.sy, 0);
  assert.equal(winCrop.sw, 1200);
  assert.equal(winCrop.sh, 900);

  // When Windows stream already matches true frame (e.g. frameless window or WGC pre-trimmed), do not double-crop
  const winNoDoubleCrop = geom.computeWindowCaptureCrop({
    windowBounds: winBounds,
    displays: winDisplays,
    streamWidth: 1200,
    streamHeight: 900
  });
  assert.equal(winNoDoubleCrop.cropped, false);
  assert.equal(winNoDoubleCrop.sx, 0);
  assert.equal(winNoDoubleCrop.sy, 0);
  assert.equal(winNoDoubleCrop.sw, 1200);
  assert.equal(winNoDoubleCrop.sh, 900);

  // 2. macOS 2x Retina: kCGWindowBounds is 400x300 DIP, SCK stream is 800x600 physical px -> exact 1:1
  const macDisplays = [
    { id: 'mac1', isPrimary: true, bounds: { x: 0, y: 0, width: 1792, height: 1120 }, scaleFactor: 2 }
  ];
  const macCrop = geom.computeWindowCaptureCrop({
    windowBounds: { x: 200, y: 150, width: 400, height: 300 },
    displays: macDisplays,
    streamWidth: 800,
    streamHeight: 600
  });
  assert.equal(macCrop.cropped, false);
  assert.equal(macCrop.sw, 800);
  assert.equal(macCrop.sh, 600);
  assert.equal(macCrop.scaleFactor, 2);

  // 3. macOS legacy shadow-padded stream (e.g. 840x640 around 800x600 true frame) -> crops to exact 800x600
  const macShadowCrop = geom.computeWindowCaptureCrop({
    windowBounds: { x: 200, y: 150, width: 400, height: 300 },
    displays: macDisplays,
    streamWidth: 840,
    streamHeight: 640
  });
  assert.equal(macShadowCrop.cropped, true);
  assert.equal(macShadowCrop.sw, 800);
  assert.equal(macShadowCrop.sh, 600);
});

test('Fix 3 one-rect identity (A-GEOM-1..6): outline rect == capture rect == region default == true frame within 2px at every scaleFactor', () => {
  assert.equal(typeof geom.computeDefaultRegionForDisplay, 'function', 'computeDefaultRegionForDisplay must be exported');

  const scenarios = [
    { label: '1x primary', displays: [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }], trueFrameDip: { x: 140, y: 90, width: 640, height: 480 }, shadow: { left: 7, top: 0, right: 7, bottom: 7 } },
    { label: '1.25x negative-origin', displays: [{ id: 'L', isPrimary: false, bounds: { x: -1536, y: 0, width: 1536, height: 864 }, scaleFactor: 1.25 }, { id: 'P', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }], trueFrameDip: { x: -1200, y: 100, width: 640, height: 480 }, shadow: { left: 9, top: 0, right: 9, bottom: 9 } },
    { label: '1.5x mixed-DPI secondary', displays: [{ id: 'P', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }, { id: 'R', isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }], trueFrameDip: { x: 2100, y: 120, width: 720, height: 500 }, shadow: { left: 11, top: 0, right: 11, bottom: 11 } },
    { label: '2x macOS Retina', displays: [{ id: 'M', isPrimary: true, bounds: { x: 0, y: 0, width: 1792, height: 1120 }, scaleFactor: 2 }], trueFrameDip: { x: 200, y: 150, width: 520, height: 360 }, shadow: { left: 0, top: 0, right: 0, bottom: 0 } }
  ];

  for (const sc of scenarios) {
    const phys = geom.dipRectToPhysical(sc.trueFrameDip, sc.displays);
    const outerPhys = {
      x: phys.x - sc.shadow.left,
      y: phys.y - sc.shadow.top,
      width: phys.width + sc.shadow.left + sc.shadow.right,
      height: phys.height + sc.shadow.top + sc.shadow.bottom
    };
    const nativeDip = geom.physicalRectToDip(phys, sc.displays);
    const windowBounds = {
      exists: true,
      isOnScreen: true,
      isMinimized: false,
      ...nativeDip,
      physBounds: { x: phys.x, y: phys.y, width: phys.width, height: phys.height },
      outerPhysBounds: outerPhys,
      shadowInsets: sc.shadow
    };

    // 1. Outline rect
    const outline = geom.computeOutlineLayout({
      targetType: 'window',
      windowBounds,
      displays: sc.displays,
      phase: 'recording'
    });
    assert.equal(outline.visible, true, `${sc.label}: outline must be visible`);

    // 2. Capture crop rect (from outer stream) converted back to DIPs
    const capCrop = geom.computeWindowCaptureCrop({
      windowBounds,
      displays: sc.displays,
      streamWidth: outerPhys.width,
      streamHeight: outerPhys.height
    });
    const capPhysRect = {
      x: outerPhys.x + capCrop.sx,
      y: outerPhys.y + capCrop.sy,
      width: capCrop.sw,
      height: capCrop.sh
    };
    const capDip = geom.physicalRectToDip(capPhysRect, sc.displays);

    // 3. Region default initialized from the same window rect
    const regDip = geom.normalizeRegion(windowBounds, sc.displays);

    for (const [name, rect] of [['outline', outline.targetBounds], ['capture', capDip], ['region', regDip]]) {
      assert.ok(Math.abs(rect.x - sc.trueFrameDip.x) <= 2, `${sc.label} ${name}.x=${rect.x} vs ${sc.trueFrameDip.x}`);
      assert.ok(Math.abs(rect.y - sc.trueFrameDip.y) <= 2, `${sc.label} ${name}.y=${rect.y} vs ${sc.trueFrameDip.y}`);
      assert.ok(Math.abs(rect.width - sc.trueFrameDip.width) <= 2, `${sc.label} ${name}.width=${rect.width} vs ${sc.trueFrameDip.width}`);
      assert.ok(Math.abs(rect.height - sc.trueFrameDip.height) <= 2, `${sc.label} ${name}.height=${rect.height} vs ${sc.trueFrameDip.height}`);
    }
  }
});

test('Fix 3 regression (A-GEOM-4): computeCanvasLayoutForRegion matches computeStreamCropForSlice even rounding at 1.25x without 2px drift', () => {
  const displays = [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1536, height: 864 }, scaleFactor: 1.25 }];
  const region = geom.normalizeRegion({ x: 100, y: 100, width: 300, height: 200 }, displays);
  const slices = geom.intersectRegionWithDisplays(region, displays);
  const crop = geom.computeStreamCropForSlice(slices[0], 1920, 1080);
  const layout = geom.computeCanvasLayoutForRegion(region, slices, '1080p');
  assert.equal(layout.canvasW, crop.sw, 'Canvas width must match cropped stream width without &~1 floor drift');
  assert.equal(layout.canvasH, crop.sh, 'Canvas height must match cropped stream height without &~1 floor drift');
});

test('Fix 3 regression (A-GEOM-2, A-GEOM-3, A-GEOM-7): RecorderEngine crops DWM shadow, resolves window display from windowBounds, and passes hwnd/windowBounds to prepareRecordingUI', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const ROOT = path.resolve(__dirname, '../..');
  const recSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'recorder-engine.js'), 'utf8');

  const drawArgs = [];
  let preparePayload = null;
  const fakeVideo = {
    muted: true,
    playsInline: true,
    srcObject: null,
    videoWidth: 1222,
    videoHeight: 911,
    readyState: 4,
    play: async () => {}
  };
  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      fillStyle: '',
      fillRect: () => {},
      drawImage: (...args) => drawArgs.push(args),
      save: () => {}, restore: () => {}, beginPath: () => {}, arc: () => {}, clip: () => {}, stroke: () => {}
    }),
    captureStream: () => ({ getVideoTracks: () => [{ kind: 'video', readyState: 'live', stop: () => {} }] })
  };

  const fakeTrack = { kind: 'video', readyState: 'live', stop: () => {}, onended: null };
  const fakeStream = { getTracks: () => [fakeTrack], getVideoTracks: () => [fakeTrack], getAudioTracks: () => [] };
  const secondaryDisplays = [
    { id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: '2', isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }
  ];
  const nativeWinInfo = {
    exists: true,
    isOnScreen: true,
    isMinimized: false,
    x: 2020,
    y: 100,
    width: 800,
    height: 600,
    physBounds: { x: 2070, y: 150, width: 1200, height: 900 },
    outerPhysBounds: { x: 2059, y: 150, width: 1222, height: 911 },
    shadowInsets: { left: 11, top: 0, right: 11, bottom: 11 },
    ownerName: 'Microsoft Edge',
    ownerPid: 5555,
    title: 'Docs'
  };

  const api = {
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {},
    getDisplays: async () => secondaryDisplays,
    getWindowInfo: async () => nativeWinInfo,
    prepareRecordingUI: async (opts) => { preparePayload = opts; return true; },
    initTempSession: async () => ({ sessionId: 's-fix3' }),
    appendTempChunk: async () => true,
    finalizeTempSession: async () => ({ id: 'r1', width: 1200, height: 900 }),
    setRecordingState: () => {}
  };

  const winObj = { QuickCastRegionGeometry: geom };
  winObj.window = winObj;
  vm.runInNewContext(recSrc, {
    window: winObj,
    document: { createElement: (t) => (t === 'video' ? fakeVideo : fakeCanvas) },
    navigator: { mediaDevices: { getUserMedia: async () => fakeStream, enumerateDevices: async () => [] } },
    Worker: class { postMessage() {} terminate() {} },
    AudioContext: class {
      createMediaStreamDestination() { return { stream: { getAudioTracks: () => [] } }; }
      createOscillator() { return { connect: () => {}, start: () => {} }; }
      createGain() { return { gain: { value: 0 }, connect: () => {} }; }
      close() { return Promise.resolve(); }
    },
    MediaRecorder: class {
      constructor() { this.state = 'inactive'; }
      static isTypeSupported() { return true; }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
    },
    MediaStream: class { constructor(t) { this.tracks = t || []; } getAudioTracks() { return []; } },
    performance: { now: () => 1000 },
    setInterval, clearInterval, console
  });

  const engine = new winObj.RecorderEngine(api);
  await engine.start({
    captureMode: 'window',
    sourceId: 'window:777:0',
    displayId: '', // desktopCapturer window sources always have empty display_id
    quality: '1080p',
    fps: 30,
    countdown: false
  });
  try {
    // 1. Secondary display scaleFactor (1.5) & bounds resolved from native windowBounds, NOT primary (1.0)
    assert.equal(engine.displayScaleFactor, 1.5, 'Window on secondary 1.5x display must resolve scaleFactor=1.5');
    assert.equal(engine.displayBounds.x, 1920);

    // 2. prepareRecordingUI receives windowBounds and hwnd
    assert.ok(preparePayload && preparePayload.windowBounds, 'prepareRecordingUI must receive resolved windowBounds');
    assert.equal(String(preparePayload.hwnd), '777', 'prepareRecordingUI must receive hwnd');

    // 3. Canvas and cropRect match shadow-excluded true frame (1200x900), stripping 11px DWM shadow borders
    assert.deepEqual({ ...engine.cropRect }, { sx: 11, sy: 0, sw: 1200, sh: 900 });
    assert.equal(fakeCanvas.width, 1200);
    assert.equal(fakeCanvas.height, 900);
    assert.equal(drawArgs.length > 0, true);
    // First 9-arg drawImage call draws cropped (11, 0, 1200, 900) full-bleed onto (0, 0, 1200, 900)
    assert.deepEqual(Array.from(drawArgs[0].slice(1)), [11, 0, 1200, 900, 0, 0, 1200, 900]);
  } finally {
    await engine.stop();
  }
});

test('Fix 3 regression (A-GEOM-5, A-GEOM-8): main.js sets enableLargerThanScreen and calls win.setBounds after setAlwaysOnTop on outline, region selector, and annotator overlays', () => {
  const fs = require('node:fs');
  const ROOT = path.resolve(__dirname, '../..');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');
  assert.match(
    mainSrc,
    /function ensureOutlineWindowForDisplay[\s\S]*?enableLargerThanScreen:\s*true[\s\S]*?win\.setAlwaysOnTop\(true,\s*'screen-saver'\)[\s\S]*?win\.setBounds\(disp\.bounds\)/,
    'ensureOutlineWindowForDisplay must set enableLargerThanScreen: true and call win.setBounds(disp.bounds) after setAlwaysOnTop'
  );
  assert.match(
    mainSrc,
    /const createOverlayForDisplay[\s\S]*?enableLargerThanScreen:\s*true[\s\S]*?win\.setAlwaysOnTop\(true,\s*'screen-saver'\)[\s\S]*?win\.setBounds\(disp\.bounds\)/,
    'openRegionSelector createOverlayForDisplay must set enableLargerThanScreen: true and call win.setBounds(disp.bounds) after setAlwaysOnTop'
  );
  assert.match(
    mainSrc,
    /function createOrShowAnnotatorWindow[\s\S]*?enableLargerThanScreen:\s*true[\s\S]*?annotatorWindow\.setAlwaysOnTop\(true,\s*'floating'\)[\s\S]*?annotatorWindow\.setBounds\(bounds\)/,
    'createOrShowAnnotatorWindow must set enableLargerThanScreen: true and call annotatorWindow.setBounds(bounds) after setAlwaysOnTop'
  );
});

test('Review regression (B6): computeWindowCaptureCrop does not over-crop scaled shadow-free Windows streams, while still stripping scaled outer frames', () => {
  const displays = [{ id: 'R', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }];
  const windowBounds = {
    x: 100,
    y: 100,
    width: 800,
    height: 600,
    physBounds: { x: 150, y: 150, width: 1200, height: 900 },
    outerPhysBounds: { x: 139, y: 150, width: 1222, height: 911 },
    shadowInsets: { left: 11, top: 0, right: 11, bottom: 11 }
  };

  // Shadow-free stream scaled down 0.5x (600x450) — MUST NOT over-crop
  const shadowFreeHalf = geom.computeWindowCaptureCrop({
    windowBounds,
    displays,
    streamWidth: 600,
    streamHeight: 450
  });
  assert.equal(shadowFreeHalf.cropped, false, 'Shadow-free 0.5x scaled stream must not be over-cropped');
  assert.equal(shadowFreeHalf.sw, 600);
  assert.equal(shadowFreeHalf.sh, 450);

  // Shadow-free DIP-sized stream (800x600) — MUST NOT over-crop
  const shadowFreeDip = geom.computeWindowCaptureCrop({
    windowBounds,
    displays,
    streamWidth: 800,
    streamHeight: 600
  });
  assert.equal(shadowFreeDip.cropped, false, 'Shadow-free DIP stream must not be over-cropped');
  assert.equal(shadowFreeDip.sw, 800);
  assert.equal(shadowFreeDip.sh, 600);

  // Outer-frame stream scaled 0.5x (611x456) — STILL strips scaled shadow insets
  const outerHalf = geom.computeWindowCaptureCrop({
    windowBounds,
    displays,
    streamWidth: 611,
    streamHeight: 456
  });
  assert.equal(outerHalf.cropped, true, 'Scaled outer-frame stream must still strip shadow insets');
  assert.ok(Math.abs(outerHalf.sw - 600) <= 2);
  assert.ok(Math.abs(outerHalf.sh - 450) <= 2);
});

test('Review regression (B2, B3): main.js converts Win32 physical click coords to DIPs in screen/region modes and RecorderEngine waits for videoWidth > 0', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const ROOT = path.resolve(__dirname, '../..');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');
  assert.match(
    mainSrc,
    /process\.platform === 'win32'[\s\S]*?ev\.type === 'click'[\s\S]*?!Number\.isFinite\(ev\.nx\)[\s\S]*?physicalRectToDip/,
    'main.js must convert Win32 physical click coordinates to DIPs for screen/region highlight rings'
  );

  // Verify RecorderEngine._waitForVideoDimensions awaits delayed videoWidth metadata
  const recSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'recorder-engine.js'), 'utf8');
  const ctx = {
    window: {},
    setTimeout,
    clearTimeout,
    Date,
    Math
  };
  ctx.global = ctx;
  ctx.QuickCastRegionGeometry = geom;
  vm.runInNewContext(recSrc, ctx);
  const engine = new ctx.window.RecorderEngine({
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {}
  });
  const delayedVideo = { videoWidth: 0, videoHeight: 0 };
  setTimeout(() => {
    delayedVideo.videoWidth = 800;
    delayedVideo.videoHeight = 600;
  }, 40);
  await engine._waitForVideoDimensions(delayedVideo, 500);
  assert.equal(delayedVideo.videoWidth, 800);
  assert.equal(delayedVideo.videoHeight, 600);
});
