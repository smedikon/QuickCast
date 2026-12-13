'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../..');
const REGION_HTML_PATH = path.join(ROOT, 'src', 'renderer', 'region-selector.html');
const REGION_JS_PATH = path.join(ROOT, 'src', 'renderer', 'region-selector.js');

function createMockElement(tag = 'div', id = '') {
  const listeners = {};
  const classes = new Set();
  const children = [];
  const dataset = {};
  const attributes = {};
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    textContent: '',
    disabled: false,
    checked: false,
    style: {},
    dataset,
    children,
    classList: {
      add: (...cls) => cls.forEach((c) => classes.add(c)),
      remove: (...cls) => cls.forEach((c) => classes.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c)
    },
    setAttribute: (k, v) => { attributes[k] = String(v); },
    getAttribute: (k) => attributes[k] ?? null,
    addEventListener: (ev, cb) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    removeEventListener: (ev, cb) => {
      if (!listeners[ev]) return;
      listeners[ev] = listeners[ev].filter((fn) => fn !== cb);
    },
    dispatchEvent: async (ev) => {
      const eventObj = {
        preventDefault: () => {},
        stopPropagation: () => {},
        target: el,
        currentTarget: el,
        ...ev
      };
      for (const fn of listeners[ev.type] || []) {
        await fn(eventObj);
      }
    },
    blur: () => {},
    focus: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 480, height: 80 })
  };
  return el;
}

function loadRegionSelectorDom() {
  const code = fs.readFileSync(REGION_JS_PATH, 'utf8');
  const elements = new Map();
  const bySelector = new Map();
  const winListeners = {};
  let confirmed = null;
  let cancelled = false;
  let initCb = null;

  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, createMockElement('div', id));
    return elements.get(id);
  };

  // Pre-seed handle elements and preset buttons so querySelectorAll finds them
  const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((dir) => {
    const h = createMockElement('div');
    h.dataset.handle = dir;
    return h;
  });
  bySelector.set('[data-handle]', handles);

  const aspectBtns = ['free', '16:9', '4:3', '1:1'].map((aspect) => {
    const b = createMockElement('button');
    b.dataset.aspect = aspect;
    return b;
  });
  bySelector.set('[data-aspect]', aspectBtns);

  const resBtns = ['1280x720', '1920x1080'].map((res) => {
    const b = createMockElement('button');
    b.dataset.resolution = res;
    return b;
  });
  bySelector.set('[data-resolution]', resBtns);

  const ctx = {
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    parseInt,
    parseFloat,
    isFinite,
    document: {
      activeElement: null,
      getElementById: getEl,
      querySelectorAll: (sel) => bySelector.get(sel) || []
    },
    window: {
      innerWidth: 1920,
      innerHeight: 1080,
      addEventListener: (ev, cb) => {
        winListeners[ev] = winListeners[ev] || [];
        winListeners[ev].push(cb);
      },
      regionSelectorApi: {
        onInit: (cb) => { initCb = cb; },
        confirm: (rect) => { confirmed = rect; },
        cancel: () => { cancelled = true; }
      }
    }
  };
  ctx.window.document = ctx.document;
  vm.runInNewContext(code, ctx);

  return {
    getEl,
    handles,
    aspectBtns,
    resBtns,
    winListeners,
    init: (payload) => initCb && initCb(payload),
    getConfirmed: () => confirmed,
    isCancelled: () => cancelled,
    dispatchWin: async (type, ev = {}) => {
      const eventObj = { preventDefault: () => {}, stopPropagation: () => {}, ...ev };
      for (const fn of winListeners[type] || []) {
        await fn(eventObj);
      }
    }
  };
}

test('pure geometry: snapEven enforces even integers and minimum', () => {
  const { snapEven } = require(REGION_JS_PATH);
  assert.equal(snapEven(100), 100);
  assert.equal(snapEven(101), 102);
  assert.equal(snapEven(99.2), 100);
  assert.equal(snapEven(10, 64), 64);
  assert.equal(snapEven(65, 64), 66);
});

test('pure geometry: clampRegion clamps to display bounds and enforces even >= 64', () => {
  const { clampRegion } = require(REGION_JS_PATH);
  const bounds = { width: 1920, height: 1080 };

  assert.deepEqual(
    clampRegion({ x: -20, y: -10, width: 30, height: 41 }, bounds),
    { x: 0, y: 0, width: 64, height: 64 }
  );

  assert.deepEqual(
    clampRegion({ x: 1800, y: 1000, width: 301, height: 201 }, bounds),
    { x: 1618, y: 878, width: 302, height: 202 }
  );

  // Oversized width/height clamps to display bounds
  const full = clampRegion({ x: 0, y: 0, width: 2500, height: 1500 }, bounds);
  assert.equal(full.x, 0);
  assert.equal(full.y, 0);
  assert.equal(full.width, 1920);
  assert.equal(full.height, 1080);
});

test('pure geometry: resizeRegionByHandle handles all 8 handles and clamps', () => {
  const { resizeRegionByHandle } = require(REGION_JS_PATH);
  const bounds = { width: 1920, height: 1080 };
  const start = { x: 200, y: 200, width: 400, height: 300 };

  assert.deepEqual(resizeRegionByHandle(start, 'se', 50, 40, bounds), { x: 200, y: 200, width: 450, height: 340 });
  assert.deepEqual(resizeRegionByHandle(start, 'nw', -40, -20, bounds), { x: 160, y: 180, width: 440, height: 320 });
  assert.deepEqual(resizeRegionByHandle(start, 'ne', 40, -20, bounds), { x: 200, y: 180, width: 440, height: 320 });
  assert.deepEqual(resizeRegionByHandle(start, 'sw', -40, 20, bounds), { x: 160, y: 200, width: 440, height: 320 });
  assert.deepEqual(resizeRegionByHandle(start, 'n', 99, -50, bounds), { x: 200, y: 150, width: 400, height: 350 });
  assert.deepEqual(resizeRegionByHandle(start, 's', 99, 50, bounds), { x: 200, y: 200, width: 400, height: 350 });
  assert.deepEqual(resizeRegionByHandle(start, 'e', 50, 99, bounds), { x: 200, y: 200, width: 450, height: 300 });
  assert.deepEqual(resizeRegionByHandle(start, 'w', -50, 99, bounds), { x: 150, y: 200, width: 450, height: 300 });

  // Minimum size guard: dragging nw past opposite corner stops at minSize 64
  const minClamped = resizeRegionByHandle(start, 'nw', 500, 500, bounds);
  assert.equal(minClamped.width, 64);
  assert.equal(minClamped.height, 64);
  assert.equal(minClamped.x, 200 + 400 - 64);
  assert.equal(minClamped.y, 200 + 300 - 64);

  // Aspect-locked resize
  const locked = resizeRegionByHandle(start, 'se', 160, 10, bounds, { aspectRatio: 16 / 9 });
  assert.equal(locked.width, 560);
  assert.equal(locked.height % 2, 0);
  assert.ok(Math.abs(locked.width / locked.height - 16 / 9) < 0.05);
});

test('pure geometry: applyAspectPreset fits ratio within bounds and enforces even >= 64', () => {
  const { applyAspectPreset } = require(REGION_JS_PATH);
  const bounds = { width: 1920, height: 1080 };
  const base = { x: 100, y: 100, width: 640, height: 480 };

  const wide = applyAspectPreset(base, 16 / 9, bounds);
  assert.equal(wide.width % 2, 0);
  assert.equal(wide.height % 2, 0);
  assert.ok(Math.abs(wide.width / wide.height - 16 / 9) < 0.03);

  const square = applyAspectPreset(base, 1, bounds);
  assert.equal(square.width, square.height);
  assert.equal(square.width % 2, 0);

  const free = applyAspectPreset(base, null, bounds);
  assert.deepEqual(free, base);
});

test('region-selector.html: zero literal hex colors, strict CSP, mono font, and HUD controls', () => {
  const html = fs.readFileSync(REGION_HTML_PATH, 'utf8');
  const hexMatches = html.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  assert.equal(hexMatches.length, 0, `region-selector.html must have zero literal hex colors, found: ${hexMatches.join(', ')}`);
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /--font-mono|Atkinson Hyperlegible Mono/);

  for (const dir of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
    assert.match(html, new RegExp(`data-handle="${dir}"`), `Missing resize handle ${dir}`);
  }
  for (const id of ['regionHud', 'regionXInput', 'regionYInput', 'regionWInput', 'regionHInput', 'lockAspectBtn', 'confirmRegionBtn', 'redrawRegionBtn', 'cancelRegionBtn']) {
    assert.match(html, new RegExp(`id="${id}"`), `Missing HUD element #${id}`);
  }
  for (const aspect of ['free', '16:9', '4:3', '1:1']) {
    assert.match(html, new RegExp(`data-aspect="${aspect}"`), `Missing aspect preset ${aspect}`);
  }
  for (const res of ['1280x720', '1920x1080']) {
    assert.match(html, new RegExp(`data-resolution="${res}"`), `Missing resolution preset ${res}`);
  }
  assert.doesNotMatch(html, /id="regionXInput"[^>]*\bmin="0"/, 'regionXInput must allow negative origins');
  assert.doesNotMatch(html, /id="regionYInput"[^>]*\bmin="0"/, 'regionYInput must allow negative origins');
});

test('two-phase Draw -> Adjust Mode -> Confirm flow, nudge, presets, and initialRegion', async () => {
  const dom = loadRegionSelectorDom();
  dom.init({ displayId: '2', bounds: { x: 100, y: 50, width: 1920, height: 1080 }, scaleFactor: 2 });

  const overlay = dom.getEl('regionOverlay');
  await overlay.dispatchEvent({ type: 'mousedown', clientX: 120, clientY: 80 });
  await dom.dispatchWin('mousemove', { clientX: 520, clientY: 380 });
  await dom.dispatchWin('mouseup', { clientX: 520, clientY: 380 });

  // Mouse-up enters Adjust Mode and does NOT auto-confirm
  assert.equal(dom.getConfirmed(), null, 'Mouse-up must enter Adjust Mode, not auto-confirm');
  assert.equal(dom.getEl('regionBox').classList.contains('adjusting'), true);
  assert.equal(dom.getEl('regionHud').classList.contains('active'), true);
  assert.equal(dom.getEl('regionXInput').value, '120');
  assert.equal(dom.getEl('regionYInput').value, '80');
  assert.equal(dom.getEl('regionWInput').value, '400');
  assert.equal(dom.getEl('regionHInput').value, '300');

  // Keyboard nudge: ArrowRight (+1px), Shift+ArrowDown (+10px)
  await dom.dispatchWin('keydown', { key: 'ArrowRight', shiftKey: false });
  await dom.dispatchWin('keydown', { key: 'ArrowDown', shiftKey: true });
  assert.equal(dom.getEl('regionXInput').value, '121');
  assert.equal(dom.getEl('regionYInput').value, '90');

  // Enter confirms with screen coordinates
  await dom.dispatchWin('keydown', { key: 'Enter' });
  assert.deepEqual({ ...dom.getConfirmed() }, {
    x: 221,
    y: 140,
    width: 400,
    height: 300,
    displayId: '2',
    scaleFactor: 2
  });
});

test('region:init with initialRegion pre-populates Adjust Mode in display-local coords', async () => {
  const dom = loadRegionSelectorDom();
  dom.init({
    displayId: '3',
    bounds: { x: 1920, y: 0, width: 1440, height: 900 },
    scaleFactor: 1.5,
    initialRegion: { x: 2020, y: 120, width: 801, height: 601 }
  });

  assert.equal(dom.getEl('regionBox').classList.contains('adjusting'), true);
  assert.equal(dom.getEl('regionHud').classList.contains('active'), true);
  assert.equal(dom.getEl('regionXInput').value, '100');
  assert.equal(dom.getEl('regionYInput').value, '120');
  assert.equal(dom.getEl('regionWInput').value, '802');
  assert.equal(dom.getEl('regionHInput').value, '602');

  // Applying 1920x1080 preset clamps to 1440x900 display bounds
  const btn1080 = dom.resBtns.find((b) => b.dataset.resolution === '1920x1080');
  await btn1080.dispatchEvent({ type: 'click' });
  assert.equal(dom.getEl('regionWInput').value, '1440');
  assert.equal(dom.getEl('regionHInput').value, '900');

  // Redraw clears Adjust Mode
  await dom.getEl('redrawRegionBtn').dispatchEvent({ type: 'click' });
  assert.equal(dom.getEl('regionBox').classList.contains('adjusting'), false);
  assert.equal(dom.getEl('regionHud').classList.contains('active'), false);

  // Escape cancels
  await dom.dispatchWin('keydown', { key: 'Escape' });
  assert.equal(dom.isCancelled(), true);
});

test('E1 coordinated multi-monitor: negative origin, seam suppression, anchor-only HUD, and virtual-DIP pointer events', async () => {
  const geom = require(path.join(ROOT, 'src', 'shared', 'region-geometry.js'));
  const code = fs.readFileSync(REGION_JS_PATH, 'utf8');

  function createCoordinatedOverlay(display) {
    const elements = new Map();
    const bySelector = new Map();
    const winListeners = {};
    const sentPointerEvents = [];
    const sentUpdates = [];
    let confirmed = null;
    let initCb = null;
    let syncCb = null;

    const getEl = (id) => {
      if (!elements.has(id)) elements.set(id, createMockElement('div', id));
      return elements.get(id);
    };
    const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((dir) => {
      const h = createMockElement('div');
      h.dataset.handle = dir;
      return h;
    });
    bySelector.set('[data-handle]', handles);
    bySelector.set('[data-aspect]', []);
    bySelector.set('[data-resolution]', []);

    const ctx = {
      Math, Number, String, Boolean, Array, Object, Set, parseInt, parseFloat, isFinite,
      document: {
        activeElement: null,
        getElementById: getEl,
        querySelectorAll: (sel) => bySelector.get(sel) || []
      },
      window: {
        innerWidth: display.bounds.width,
        innerHeight: display.bounds.height,
        QuickCastRegionGeometry: geom,
        addEventListener: (ev, cb) => {
          winListeners[ev] = winListeners[ev] || [];
          winListeners[ev].push(cb);
        },
        regionSelectorApi: {
          onInit: (cb) => { initCb = cb; },
          onSyncDraft: (cb) => { syncCb = cb; },
          sendPointerEvent: (ev) => sentPointerEvents.push(ev),
          sendUpdateDraft: (msg) => sentUpdates.push(msg),
          confirm: (rect) => { confirmed = rect; },
          cancel: () => {}
        }
      }
    };
    ctx.window.document = ctx.document;
    vm.runInNewContext(code, ctx);
    return {
      getEl, handles, sentPointerEvents, sentUpdates,
      getConfirmed: () => confirmed,
      init: (p) => initCb(p),
      sync: (s) => syncCb(s),
      dispatchWin: async (type, ev = {}) => {
        for (const fn of winListeners[type] || []) {
          await fn({ preventDefault: () => {}, stopPropagation: () => {}, ...ev });
        }
      }
    };
  }

  const leftDisp = { id: 'left', bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, workArea: { x: -1920, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 };
  const rightDisp = { id: 'right', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1.5 };
  const left = createCoordinatedOverlay(leftDisp);
  const right = createCoordinatedOverlay(rightDisp);

  const syncPayload = {
    mode: 'adjust',
    draftRect: { x: -300, y: 120, width: 800, height: 500 },
    anchorDisplayId: 'right',
    hintText: 'Adjust'
  };

  left.init({ ...leftDisp, displayId: 'left', coordinated: true, sync: syncPayload });
  right.init({ ...rightDisp, displayId: 'right', coordinated: true, sync: syncPayload });

  // Left overlay renders [-300..0] -> local x=1620, w=300, suppresses right seam & right handles
  assert.equal(left.getEl('regionBox').style.left, '1620px');
  assert.equal(left.getEl('regionBox').style.width, '300px');
  assert.equal(left.getEl('regionBox').classList.contains('seam-right'), true);
  assert.equal(left.getEl('regionBox').classList.contains('seam-left'), false);
  assert.equal(left.getEl('regionHud').classList.contains('active'), false, 'HUD hidden on non-anchor display');
  assert.equal(left.handles.find((h) => h.dataset.handle === 'ne').classList.contains('hidden-handle'), true);

  // Right overlay renders [0..500] -> local x=0, w=500, suppresses left seam, shows HUD with negative X=-300
  assert.equal(right.getEl('regionBox').style.left, '0px');
  assert.equal(right.getEl('regionBox').style.width, '500px');
  assert.equal(right.getEl('regionBox').classList.contains('seam-left'), true);
  assert.equal(right.getEl('regionHud').classList.contains('active'), true, 'HUD shown on anchor display');
  assert.equal(right.getEl('regionXInput').value, '-300');
  assert.equal(right.getEl('regionYInput').value, '120');

  // Pointer drag on left monitor translates clientX to virtual-desktop DIPs
  await left.getEl('regionBox').dispatchEvent({ type: 'mousedown', clientX: 1700, clientY: 200 });
  await left.dispatchWin('mousemove', { clientX: 1800, clientY: 220 });
  assert.equal(left.sentPointerEvents[0].x, -220);
  assert.equal(left.sentPointerEvents[0].y, 200);
  assert.equal(left.sentPointerEvents[1].x, -120);
  assert.equal(left.sentPointerEvents[1].y, 220);

  // Releasing mouseup on the OTHER display overlay still dispatches { type: 'up' } in virtual DIPs
  await right.dispatchWin('mouseup', { clientX: 150, clientY: 240 });
  assert.deepEqual({ ...right.sentPointerEvents.at(-1) }, { type: 'up', x: 150, y: 240 });

  // Enter confirms canonical globalDraftRect
  await right.dispatchWin('keydown', { key: 'Enter' });
  assert.deepEqual(right.getConfirmed(), { x: -300, y: 120, width: 800, height: 500 });
});
