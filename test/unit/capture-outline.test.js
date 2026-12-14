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

// --- Fix 1 (v2.0.3): Capture Outline Visibility State Machine (Audit A-OUT-1..5) ---

test('Fix 1 regression (A-OUT-1, A-OUT-2): decideOutlineVisibility hides outline at idle regardless of focus or selection', () => {
  assert.equal(typeof geom.decideOutlineVisibility, 'function', 'decideOutlineVisibility must be exported from region-geometry.js');

  const screenTarget = { targetType: 'screen', sourceId: 'screen:1:0', displayId: '1' };
  const windowTarget = { targetType: 'window', sourceId: 'window:500:0', ownerPid: 9999 };
  const regionTarget = { targetType: 'region', region: { x: 100, y: 100, width: 400, height: 300 } };

  for (const target of [screenTarget, windowTarget, regionTarget]) {
    for (const focused of [true, false]) {
      const res = geom.decideOutlineVisibility({
        recordingStatus: 'idle',
        regionSelectorOpen: false,
        hoverTarget: null,
        previewToggleOn: false,
        selectedTarget: target,
        recordingTarget: null,
        mainWindowFocused: focused,
        ownPid: 1234
      });
      assert.equal(res.visible, false, `Idle outline must be hidden (targetType=${target.targetType}, focused=${focused})`);
      assert.equal(res.phase, null);
      assert.equal(res.trackWindow, false);
    }
  }
});

test('Fix 1 (A-OUT-4): decideOutlineVisibility shows outline on picker hover or explicit Preview toggle and hides when cleared', () => {
  const hoveredWin = { targetType: 'window', sourceId: 'window:777:0', ownerPid: 8888 };
  const hoveredDisp = { targetType: 'screen', sourceId: 'screen:1:0', displayId: '1' };
  const selectedRegion = { targetType: 'region', region: { x: 100, y: 100, width: 500, height: 400 } };

  // Hovering a window thumbnail in picker -> preview shown with tracking
  const onHoverWin = geom.decideOutlineVisibility({
    recordingStatus: 'idle',
    hoverTarget: hoveredWin,
    previewToggleOn: false,
    selectedTarget: hoveredDisp,
    ownPid: 1234
  });
  assert.equal(onHoverWin.visible, true);
  assert.equal(onHoverWin.phase, 'preview');
  assert.equal(onHoverWin.reason, 'hover');
  assert.equal(onHoverWin.target.sourceId, 'window:777:0');
  assert.equal(onHoverWin.trackWindow, true);

  // Hovering a display thumbnail -> preview shown without window tracking
  const onHoverDisp = geom.decideOutlineVisibility({
    recordingStatus: 'idle',
    hoverTarget: hoveredDisp,
    previewToggleOn: false,
    ownPid: 1234
  });
  assert.equal(onHoverDisp.visible, true);
  assert.equal(onHoverDisp.phase, 'preview');
  assert.equal(onHoverDisp.trackWindow, false);

  // Pointer leaves -> hidden
  const onLeave = geom.decideOutlineVisibility({
    recordingStatus: 'idle',
    hoverTarget: null,
    previewToggleOn: false,
    selectedTarget: hoveredDisp,
    ownPid: 1234
  });
  assert.equal(onLeave.visible, false);

  // Explicit Preview toggle ON -> preview shown for selected target
  const onToggle = geom.decideOutlineVisibility({
    recordingStatus: 'idle',
    hoverTarget: null,
    previewToggleOn: true,
    selectedTarget: selectedRegion,
    ownPid: 1234
  });
  assert.equal(onToggle.visible, true);
  assert.equal(onToggle.phase, 'preview');
  assert.equal(onToggle.reason, 'preview-toggle');
  assert.deepEqual(onToggle.target.region, selectedRegion.region);

  // Region mode with Preview toggle ON but no region selected -> hidden
  const onToggleEmptyRegion = geom.decideOutlineVisibility({
    recordingStatus: 'idle',
    previewToggleOn: true,
    selectedTarget: { targetType: 'region', region: null },
    ownPid: 1234
  });
  assert.equal(onToggleEmptyRegion.visible, false);

  // Hover overrides Preview toggle target while hovering
  const hoverOverToggle = geom.decideOutlineVisibility({
    recordingStatus: 'idle',
    hoverTarget: hoveredWin,
    previewToggleOn: true,
    selectedTarget: hoveredDisp,
    ownPid: 1234
  });
  assert.equal(hoverOverToggle.visible, true);
  assert.equal(hoverOverToggle.reason, 'hover');
  assert.equal(hoverOverToggle.target.sourceId, 'window:777:0');
});

test('Fix 1 (A-OUT-3): decideOutlineVisibility hides outline while region selector is open', () => {
  const res = geom.decideOutlineVisibility({
    recordingStatus: 'idle',
    regionSelectorOpen: true,
    hoverTarget: { targetType: 'screen', sourceId: 'screen:1:0' },
    previewToggleOn: true,
    selectedTarget: { targetType: 'region', region: { x: 0, y: 0, width: 400, height: 300 } },
    ownPid: 1234
  });
  assert.equal(res.visible, false);
  assert.equal(res.reason, 'region-selector-open');
});

test('Fix 1 (A-OUT-4): decideOutlineVisibility governs countdown, recording, paused, and stop/finalizing states', () => {
  const recWin = { targetType: 'window', sourceId: 'window:555:0', ownerPid: 7777 };

  const countdown = geom.decideOutlineVisibility({
    recordingStatus: 'countdown',
    recordingTarget: recWin,
    ownPid: 1234
  });
  assert.equal(countdown.visible, true);
  assert.equal(countdown.phase, 'countdown');
  assert.equal(countdown.trackWindow, true);

  const recording = geom.decideOutlineVisibility({
    recordingStatus: 'recording',
    recordingTarget: recWin,
    ownPid: 1234
  });
  assert.equal(recording.visible, true);
  assert.equal(recording.phase, 'recording');
  assert.equal(recording.trackWindow, true);

  const paused = geom.decideOutlineVisibility({
    recordingStatus: 'paused',
    recordingTarget: recWin,
    ownPid: 1234
  });
  assert.equal(paused.visible, true);
  assert.equal(paused.phase, 'paused');
  assert.equal(paused.trackWindow, true);

  const finalizing = geom.decideOutlineVisibility({
    recordingStatus: 'finalizing',
    recordingTarget: recWin,
    previewToggleOn: true,
    ownPid: 1234
  });
  assert.equal(finalizing.visible, false);
  assert.equal(finalizing.phase, null);

  const stoppedIdle = geom.decideOutlineVisibility({
    recordingStatus: 'idle',
    recordingTarget: null,
    previewToggleOn: false,
    selectedTarget: recWin,
    ownPid: 1234
  });
  assert.equal(stoppedIdle.visible, false);
});

test('Fix 1 regression (A-OUT-5): decideOutlineVisibility never outlines QuickCast-owned windows in any state', () => {
  const ownPid = 4242;
  const ownWindowIds = new Set(['window:9001:0', '9001']);

  const ownTargets = [
    { targetType: 'window', sourceId: 'window:8001:0', ownerPid: ownPid },
    { targetType: 'window', sourceId: 'window:9001:0', ownerPid: null },
    { targetType: 'window', sourceId: 'window:8002:0', isOwnWindow: true },
    { targetType: 'window', sourceId: 'window:8003:0', windowBounds: { ownerPid: ownPid } },
    { targetType: 'window', sourceId: 'window:8004:0', title: 'QuickCast: Local Screen Recorder' },
    { targetType: 'window', sourceId: 'window:8005:0', title: 'QuickCast Capture Outline' }
  ];

  for (const target of ownTargets) {
    for (const cfg of [
      { recordingStatus: 'idle', hoverTarget: target },
      { recordingStatus: 'idle', previewToggleOn: true, selectedTarget: target },
      { recordingStatus: 'countdown', recordingTarget: target },
      { recordingStatus: 'recording', recordingTarget: target },
      { recordingStatus: 'paused', recordingTarget: target }
    ]) {
      const res = geom.decideOutlineVisibility({ ...cfg, ownPid, ownWindowIds });
      assert.equal(res.visible, false, `QuickCast window ${target.sourceId} must never be outlined in ${cfg.recordingStatus}`);
      assert.equal(res.reason, 'own-window');
    }
  }

  // Third-party window with a DIFFERENT PID whose title mentions QuickCast MUST still be allowed
  const thirdParty = {
    targetType: 'window',
    sourceId: 'window:7777:0',
    ownerPid: 9999,
    title: 'QuickCast — GitHub - Google Chrome'
  };
  const allowed = geom.decideOutlineVisibility({
    recordingStatus: 'recording',
    recordingTarget: thirdParty,
    ownPid,
    ownWindowIds
  });
  assert.equal(allowed.visible, true);
  assert.equal(allowed.phase, 'recording');
});

test('Fix 1 regression (A-OUT-1, A-OUT-2, A-OUT-3): main.js has no focus-triggered outline path and index.html exposes Preview toggle', () => {
  const mainJs = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');
  assert.doesNotMatch(
    mainJs,
    /mainWindow\.on\(\s*['"]focus['"][\s\S]{0,240}(?:refreshCaptureOutline|syncOutline)/,
    'main.js must not re-show capture outline on mainWindow focus'
  );
  assert.doesNotMatch(
    mainJs,
    /mainWindow\.isFocused\(\)[\s\S]{0,160}refreshCaptureOutline/,
    'main.js must not couple capture outline visibility to mainWindow.isFocused()'
  );
  assert.match(mainJs, /decideOutlineVisibility/, 'main.js must route outline visibility through decideOutlineVisibility');

  const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
  assert.match(indexHtml, /id="previewOutlineBtn"/, 'index.html must include explicit #previewOutlineBtn in Capture source panel');
});

test('Fix 1 regression (A-OUT-1..4): app.js stays outline-free at idle/focus/settings-change/region-confirm, previews only on hover or Preview toggle', async () => {
  const vm = require('node:vm');
  const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');
  const readR = (f) => fs.readFileSync(path.join(RENDERER_DIR, f), 'utf8');

  const elements = new Map();
  const winListeners = {};
  const makeEl = (tag = 'div', id = '') => {
    const listeners = {};
    const classes = new Set();
    const attrs = {};
    const el = {
      tagName: tag.toUpperCase(),
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      checked: false,
      disabled: false,
      children: [],
      dataset: {},
      style: {},
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : f ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k] ?? null,
      addEventListener: (ev, cb) => { (listeners[ev] = listeners[ev] || []).push(cb); },
      dispatchEvent: async (ev) => {
        const e = typeof ev === 'string' ? { type: ev } : { ...ev };
        e.target = e.target || el;
        e.preventDefault = e.preventDefault || (() => {});
        e.stopPropagation = e.stopPropagation || (() => {});
        for (const cb of listeners[e.type] || []) await cb(e);
      },
      click: async () => el.dispatchEvent({ type: 'click', target: el }),
      closest: () => null,
      querySelector: () => makeEl('div'),
      querySelectorAll: () => [],
      appendChild: (ch) => { el.children.push(ch); return ch; }
    };
    return el;
  };
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl('div', id));
    return elements.get(id);
  };
  ['editorView', 'libraryEmpty', 'librarySearchEmpty', 'audioWarningBanner', 'recordingProgressCard',
    'settingsModal', 'permissionsModal', 'welcomeModal', 'selfTestModal', 'recoveryModal',
    'postRecordBanner', 'permWarningBanner', 'toastBar', 'regionSummaryRow'].forEach((id) => getEl(id).classList.add('hidden'));

  const outlineCalls = [];
  let settings = {
    saveFolder: '/tmp',
    firstRunCompleted: true,
    bubbleSize: 'M',
    bubbleCorner: 'bottom-right',
    bubbleMirrored: true,
    fps: 30,
    lastUsed: {
      captureMode: 'screen',
      sourceId: 'screen:1:0',
      sourceName: 'Display 1',
      quality: '1080p',
      cameraEnabled: false,
      micEnabled: false,
      computerAudio: false,
      countdown: false,
      regionsByDisplay: {}
    }
  };
  const api = {
    getBootstrap: async () => ({
      version: '2.0.3',
      platform: 'darwin',
      settings,
      presets: [],
      library: [],
      permissions: { screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }
    }),
    getPermissionsStatus: async () => ({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }),
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true }),
    getDisplays: async () => [{ id: '1', isPrimary: true, label: 'Display 1', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 2 }],
    getDesktopSources: async () => [
      { id: 'screen:1:0', name: 'Display 1', display_id: '1', thumbnailDataUrl: '' },
      { id: 'screen:2:0', name: 'Display 2', display_id: '2', thumbnailDataUrl: '' }
    ],
    updateSettings: async (patch) => {
      settings = { ...settings, ...patch, lastUsed: { ...settings.lastUsed, ...(patch.lastUsed || {}) } };
      return settings;
    },
    selectRegion: async () => ({ x: 100, y: 100, width: 640, height: 480, displayId: '1' }),
    setCaptureOutlinePreview: async (cfg) => { outlineCalls.push(cfg); return true; },
    listLibrary: async () => [],
    syncLibraryFolder: async () => [],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    onProgress: () => () => {},
    onControlCommand: () => () => {},
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  let recInst = null;
  class StubRec {
    constructor() { this.state = 'idle'; this.onStateChange = () => {}; recInst = this; }
    async start() { this.state = 'recording'; this.onStateChange('recording'); }
    async stop() { this.state = 'idle'; this.onStateChange('idle'); return null; }
  }
  class StubEd { pause() {} }

  const document = {
    body: { dataset: {} },
    hasFocus: () => true,
    getElementById: getEl,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (t) => makeEl(t)
  };
  const windowObj = {
    document,
    quickcast: api,
    QuickCastRegionGeometry: geom,
    RecorderEngine: StubRec,
    QuickCastEditor: StubEd,
    addEventListener: (ev, cb) => { (winListeners[ev] = winListeners[ev] || []).push(cb); },
    removeEventListener: () => {},
    dispatchEvent: async (ev) => {
      const type = typeof ev === 'string' ? ev : ev.type;
      for (const cb of winListeners[type] || []) await cb(typeof ev === 'string' ? { type } : ev);
    }
  };
  windowObj.window = windowObj;

  vm.runInNewContext(readR('app.js'), {
    window: windowObj,
    document,
    RecorderEngine: StubRec,
    QuickCastEditor: StubEd,
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout, clearTimeout,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    console
  });

  await windowObj.dispatchEvent('DOMContentLoaded');
  // 1. Fresh app launch MUST NOT show any preview outline
  assert.equal(outlineCalls.some((c) => c && c.visible === true), false, `Fresh launch showed outline: ${JSON.stringify(outlineCalls)}`);

  // 2. Focus event at idle MUST NOT show outline
  await windowObj.dispatchEvent('focus');
  assert.equal(outlineCalls.some((c) => c && c.visible === true), false, 'Focus event at idle must not show outline');

  // 3. Changing quality / fps MUST NOT show outline
  const qBtn = makeEl('button');
  qBtn.dataset.quality = '720p';
  getEl('qualitySeg').dispatchEvent({ type: 'click', target: { closest: () => qBtn } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(outlineCalls.some((c) => c && c.visible === true), false, 'Changing quality must not show outline');

  // 4. Hovering a source card previews on mouseenter and hides on mouseleave
  const grid = getEl('sourcesGrid');
  assert.ok(grid.children.length >= 2, 'Expected 2 source cards');
  outlineCalls.length = 0;
  await grid.children[1].dispatchEvent('mouseenter');
  assert.equal(outlineCalls.length, 1);
  assert.equal(outlineCalls[0].visible, true);
  assert.equal(outlineCalls[0].reason, 'hover');
  assert.equal(outlineCalls[0].sourceId, 'screen:2:0');
  await grid.children[1].dispatchEvent('mouseleave');
  assert.equal(outlineCalls.at(-1).visible, false);
  assert.equal(outlineCalls.at(-1).reason, 'hover');

  // 5. Explicit Preview toggle turns ON and turns OFF on toggle-off, selection change, and recording start
  outlineCalls.length = 0;
  const previewBtn = getEl('previewOutlineBtn');
  await previewBtn.click();
  assert.equal(previewBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(outlineCalls.at(-1).visible, true);
  assert.equal(outlineCalls.at(-1).reason, 'toggle');

  // Toggle off
  await previewBtn.click();
  assert.equal(previewBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(outlineCalls.at(-1).visible, false);
  assert.equal(outlineCalls.at(-1).reason, 'toggle');

  // Toggle on, then select a different source -> turns toggle off
  await previewBtn.click();
  assert.equal(previewBtn.getAttribute('aria-pressed'), 'true');
  outlineCalls.length = 0;
  await grid.children[1].click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(previewBtn.getAttribute('aria-pressed'), 'false', 'Selecting a source must turn Preview toggle off');
  assert.equal(outlineCalls.some((c) => c && c.visible === true), false, 'Selecting a source must not show outline');

  // Toggle on, then recording starts -> turns toggle off
  await previewBtn.click();
  assert.equal(previewBtn.getAttribute('aria-pressed'), 'true');
  recInst.state = 'countdown';
  recInst.onStateChange('countdown');
  assert.equal(previewBtn.getAttribute('aria-pressed'), 'false', 'Starting recording must reset Preview toggle');
  recInst.state = 'idle';
  recInst.onStateChange('idle');

  // 6. Confirming a region MUST NOT leave a persistent outline back home
  outlineCalls.length = 0;
  const regModeBtn = makeEl('button');
  regModeBtn.dataset.mode = 'region';
  await getEl('captureModeSeg').dispatchEvent({ type: 'click', target: { closest: () => regModeBtn } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(outlineCalls.some((c) => c && c.visible === true), false, 'Confirming a region must not show persistent outline back home');
});

test('Review regression (B1, B5): recording:setState guards outline resync to status transitions and startOutlineWindowTracking snapshots seq/sourceId and updates recordingTarget.windowBounds', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');
  assert.match(
    mainSrc,
    /ipcMain\.handle\('recording:setState'[\s\S]*?const prevStatus = recordingState\.status;[\s\S]*?recordingState\.status !== prevStatus/,
    'recording:setState must only resync active outline when recordingState.status changes (preventing 250ms ping-pong during recording)'
  );
  assert.match(
    mainSrc,
    /function startOutlineWindowTracking[\s\S]*?const seq = outlineRefreshSeq;[\s\S]*?const trackedSourceId = lastOutlineSpec\.sourceId;[\s\S]*?seq !== outlineRefreshSeq[\s\S]*?outlineState\.recordingTarget\.windowBounds\s*=/,
    'startOutlineWindowTracking must guard async poll against stale seq/sourceId and keep outlineState.recordingTarget.windowBounds updated'
  );
});
