'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../..');
const backendHelpers = require(path.join(ROOT, 'src', 'main', 'backend-helpers.js'));
const darwin = require(path.join(ROOT, 'src', 'main', 'platform', 'darwin.js'));
const win32 = require(path.join(ROOT, 'src', 'main', 'platform', 'win32.js'));

test('Fix 2 regression (A-PICK-1, A-PICK-2, A-PICK-3): mergeNativeWindowsWithDesktopSources matches native metadata by window id on macOS & Windows', () => {
  assert.equal(typeof backendHelpers.mergeNativeWindowsWithDesktopSources, 'function', 'mergeNativeWindowsWithDesktopSources must be exported');

  const nativeWindows = [
    {
      windowId: '11800',
      ownerName: 'System Settings',
      ownerPid: 501,
      bundleId: 'com.apple.systempreferences',
      title: 'Accessibility',
      bounds: { x: 19, y: 138, width: 723, height: 904 },
      appIconDataUrl: 'data:image/png;base64,AAA='
    },
    {
      windowId: '14346',
      ownerName: 'Finder',
      ownerPid: 220,
      bundleId: 'com.apple.finder',
      title: 'Downloads',
      bounds: { x: 42, y: 557, width: 920, height: 464 },
      appIconDataUrl: 'data:image/png;base64,BBB='
    },
    {
      // Same appName and title (e.g. Calculator)
      windowId: '1169',
      ownerName: 'Calculator',
      ownerPid: 610,
      bundleId: 'com.apple.calculator',
      title: 'Calculator',
      bounds: { x: 1118, y: 191, width: 674, height: 408 },
      appIconDataUrl: 'data:image/png;base64,CCC='
    },
    {
      // Native window not in desktopCapturer -> must not appear as uncapturable ghost
      windowId: '99999',
      ownerName: 'WindowServer',
      ownerPid: 88,
      title: 'Hidden Helper',
      bounds: { x: 0, y: 0, width: 100, height: 100 }
    }
  ];

  const desktopSources = [
    { id: 'window:14346:0', name: 'Downloads', display_id: '', thumbnailDataUrl: 'data:image/png;base64,T2', appIconDataUrl: '' },
    { id: 'window:11800:0', name: 'Accessibility', display_id: '', thumbnailDataUrl: 'data:image/png;base64,T1', appIconDataUrl: '' },
    { id: 'window:1169:0', name: 'Calculator', display_id: '', thumbnailDataUrl: 'data:image/png;base64,T3', appIconDataUrl: '' }
  ];

  const merged = backendHelpers.mergeNativeWindowsWithDesktopSources({
    nativeWindows,
    desktopSources,
    ownPid: 9999,
    ownWindowIds: new Set()
  });

  // Follows native z-order and attaches owner app name, PID, bundleId, bounds, icon, and live thumbnail
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'window:11800:0');
  assert.equal(merged[0].appName, 'System Settings');
  assert.equal(merged[0].windowTitle, 'Accessibility');
  assert.equal(merged[0].name, 'System Settings — Accessibility');
  assert.equal(merged[0].ownerPid, 501);
  assert.equal(merged[0].bundleId, 'com.apple.systempreferences');
  assert.equal(merged[0].appIconDataUrl, 'data:image/png;base64,AAA=');
  assert.equal(merged[0].thumbnailDataUrl, 'data:image/png;base64,T1');
  assert.deepEqual(merged[0].bounds, { x: 19, y: 138, width: 723, height: 904 });

  assert.equal(merged[1].id, 'window:14346:0');
  assert.equal(merged[1].appName, 'Finder');
  assert.equal(merged[1].windowTitle, 'Downloads');

  assert.equal(merged[2].id, 'window:1169:0');
  assert.equal(merged[2].appName, 'Calculator');
  assert.equal(merged[2].name, 'Calculator');
});

test('Fix 2 regression (A-PICK-4): mergeNativeWindowsWithDesktopSources excludes QuickCast own windows by PID, native handle, and fallback title', () => {
  const ownPid = 4242;
  const ownWindowIds = new Set(['window:3001:0', '3001']);

  const nativeWindows = [
    { windowId: '3001', ownerName: 'QuickCast', ownerPid: ownPid, title: 'QuickCast: Local Screen Recorder', bounds: { x: 0, y: 0, width: 1180, height: 800 } },
    { windowId: '3002', ownerName: 'Electron', ownerPid: ownPid, title: 'QuickCast Annotator', bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    { windowId: '4001', ownerName: 'Visual Studio Code', ownerPid: 7000, title: 'QuickCast — main.js', bounds: { x: 50, y: 50, width: 1200, height: 800 } }
  ];
  const desktopSources = [
    { id: 'window:3001:0', name: 'QuickCast: Local Screen Recorder', thumbnailDataUrl: 'data:t0', appIconDataUrl: '' },
    { id: 'window:3002:0', name: 'QuickCast Annotator', thumbnailDataUrl: 'data:t1', appIconDataUrl: '' },
    { id: 'window:3003:0', name: 'Select Capture Region', thumbnailDataUrl: 'data:t2', appIconDataUrl: '' },
    { id: 'window:4001:0', name: 'QuickCast — main.js', thumbnailDataUrl: 'data:t3', appIconDataUrl: '' }
  ];

  const merged = backendHelpers.mergeNativeWindowsWithDesktopSources({
    nativeWindows,
    desktopSources,
    ownPid,
    ownWindowIds
  });

  // Only VS Code survives; QuickCast's main window, annotator, and region selector are excluded
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'window:4001:0');
  assert.equal(merged[0].appName, 'Visual Studio Code');
});

test('Fix 2 regression (A-PICK-1): helper unavailable or failing falls back to Electron-only list without crashing or emptying picker', () => {
  const desktopSources = [
    { id: 'window:101:0', name: 'QuickCast: Local Screen Recorder', thumbnailDataUrl: 'data:q', appIconDataUrl: '' },
    { id: 'window:202:0', name: 'README.md - Notepad', thumbnailDataUrl: 'data:n', appIconDataUrl: 'data:icon-n' },
    { id: 'window:303:0', name: 'GitHub - Google Chrome', thumbnailDataUrl: 'data:c', appIconDataUrl: 'data:icon-c' }
  ];

  for (const badNative of [null, undefined, []]) {
    const fallback = backendHelpers.mergeNativeWindowsWithDesktopSources({
      nativeWindows: badNative,
      desktopSources,
      ownPid: 1111,
      ownWindowIds: new Set(['101'])
    });
    assert.equal(fallback.length, 2, 'Fallback must preserve all non-QuickCast desktopCapturer windows');
    assert.equal(fallback[0].id, 'window:202:0');
    assert.equal(fallback[0].appName, 'README.md - Notepad');
    assert.equal(fallback[0].appIconDataUrl, 'data:icon-n');
    assert.equal(fallback[1].id, 'window:303:0');
  }
});

test('Fix 2 (A-PICK-2, A-PICK-3): darwin.listWindows and win32.listWindows normalize native helper output and return null on failure', async () => {
  assert.equal(typeof darwin.listWindows, 'function', 'darwin.listWindows must be a function');
  assert.equal(typeof win32.listWindows, 'function', 'win32.listWindows must be a function');

  const macList = await darwin.listWindows({
    runHelper: async (args) => {
      assert.deepEqual(args, ['list-windows']);
      return {
        windows: [
          { windowId: 55, ownerName: 'Safari', ownerPid: 900, bundleId: 'com.apple.Safari', title: 'Docs', x: 10, y: 20, width: 1000, height: 700, isOnScreen: true, appIconDataUrl: 'data:image/png;base64,S' }
        ]
      };
    }
  });
  assert.equal(macList.length, 1);
  assert.equal(macList[0].windowId, '55');
  assert.equal(macList[0].ownerName, 'Safari');
  assert.equal(macList[0].ownerPid, 900);
  assert.equal(macList[0].bundleId, 'com.apple.Safari');
  assert.deepEqual(macList[0].bounds, { x: 10, y: 20, width: 1000, height: 700 });
  assert.equal(macList[0].appIconDataUrl, 'data:image/png;base64,S');

  const macFail = await darwin.listWindows({
    runHelper: async () => { throw new Error('helper missing'); }
  });
  assert.equal(macFail, null, 'darwin.listWindows must return null on error for graceful fallback');

  const winList = await win32.listWindows({
    runListWindowsHelper: async () => ({
      windows: [
        {
          windowId: '197524',
          ownerName: 'Microsoft Edge',
          processName: 'msedge',
          ownerPid: 3210,
          title: 'QuickCast Docs',
          isMinimized: false,
          isOnScreen: true,
          physX: 150,
          physY: 75,
          physWidth: 1500,
          physHeight: 900,
          outerPhysX: 140,
          outerPhysY: 75,
          outerPhysWidth: 1520,
          outerPhysHeight: 910,
          appIconDataUrl: 'data:image/png;base64,E'
        }
      ]
    }),
    displays: [
      { id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, physBounds: { x: 0, y: 0, width: 2880, height: 1620 }, scaleFactor: 1.5 }
    ]
  });
  assert.equal(winList.length, 1);
  assert.equal(winList[0].windowId, '197524');
  assert.equal(winList[0].ownerName, 'Microsoft Edge');
  assert.equal(winList[0].processName, 'msedge');
  assert.equal(winList[0].ownerPid, 3210);
  assert.equal(winList[0].title, 'QuickCast Docs');
  assert.deepEqual(winList[0].bounds, { x: 100, y: 50, width: 1000, height: 600 });
  assert.equal(winList[0].appIconDataUrl, 'data:image/png;base64,E');

  const winFail = await win32.listWindows({
    runListWindowsHelper: async () => { throw new Error('csc blocked'); }
  });
  assert.equal(winFail, null, 'win32.listWindows must return null on error for graceful fallback');
});

test('Fix 2 regression (A-PICK-5): app.js window picker card renders app icon, primary app name, secondary window title, and live thumbnail', async () => {
  const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');
  const readR = (f) => fs.readFileSync(path.join(RENDERER_DIR, f), 'utf8');
  const elements = new Map();
  const winListeners = {};
  const makeEl = (tag = 'div', id = '') => {
    const listeners = {};
    const classes = new Set();
    const attrs = {};
    const el = {
      tagName: tag.toUpperCase(), id, value: '', textContent: '', innerHTML: '', checked: false, disabled: false,
      children: [], dataset: {}, style: {},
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
        for (const cb of listeners[e.type] || []) await cb(e);
      },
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

  const settings = {
    saveFolder: '/tmp', firstRunCompleted: true, bubbleSize: 'M', bubbleCorner: 'bottom-right',
    bubbleMirrored: true, fps: 30,
    lastUsed: { captureMode: 'window', sourceId: 'window:11800:0', sourceName: 'System Settings — Accessibility', quality: '1080p', cameraEnabled: false, micEnabled: false, computerAudio: false, countdown: false, regionsByDisplay: {} }
  };
  const api = {
    getBootstrap: async () => ({
      version: '2.0.3', platform: 'darwin', settings, presets: [], library: [],
      permissions: { screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }
    }),
    getPermissionsStatus: async () => ({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }),
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true }),
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1792, height: 1120 }, scaleFactor: 2 }],
    getDesktopSources: async () => [
      {
        id: 'window:11800:0',
        appName: 'System Settings',
        windowTitle: 'Accessibility',
        name: 'System Settings — Accessibility',
        ownerPid: 501,
        thumbnailDataUrl: 'data:image/png;base64,THUMB1',
        appIconDataUrl: 'data:image/png;base64,ICON1'
      },
      {
        id: 'window:1169:0',
        appName: 'Calculator',
        windowTitle: 'Calculator',
        name: 'Calculator',
        ownerPid: 610,
        thumbnailDataUrl: 'data:image/png;base64,THUMB2',
        appIconDataUrl: ''
      },
      {
        id: 'window:2200:0',
        appName: 'Terminal',
        windowTitle: 'zsh',
        name: 'Terminal — zsh',
        ownerPid: 720,
        thumbnailDataUrl: '',
        appIconDataUrl: 'data:image/png;base64,ICON3'
      }
    ],
    updateSettings: async () => settings,
    setCaptureOutlinePreview: async () => true,
    listLibrary: async () => [],
    syncLibraryFolder: async () => [],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    onProgress: () => () => {},
    onControlCommand: () => () => {},
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  const document = { body: { dataset: {} }, getElementById: getEl, querySelector: () => null, querySelectorAll: () => [], createElement: (t) => makeEl(t) };
  const windowObj = {
    document, quickcast: api,
    addEventListener: (ev, cb) => { (winListeners[ev] = winListeners[ev] || []).push(cb); },
    removeEventListener: () => {},
    dispatchEvent: async (ev) => { for (const cb of winListeners[typeof ev === 'string' ? ev : ev.type] || []) await cb(ev); }
  };
  windowObj.window = windowObj;

  vm.runInNewContext(readR('app.js'), {
    window: windowObj, document,
    RecorderEngine: class { constructor() { this.state = 'idle'; } },
    QuickCastEditor: class { pause() {} },
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout, clearTimeout, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}, console
  });

  await windowObj.dispatchEvent('DOMContentLoaded');
  const cards = getEl('sourcesGrid').children;
  assert.equal(cards.length, 3);

  // First card: icon + primary app name + secondary window title + live thumbnail
  assert.match(cards[0].innerHTML, /class="source-thumb"[^>]*src="data:image\/png;base64,THUMB1"/);
  assert.match(cards[0].innerHTML, /class="source-app-icon"[^>]*src="data:image\/png;base64,ICON1"/);
  assert.match(cards[0].innerHTML, /class="source-app-name"[^>]*>System Settings</);
  assert.match(cards[0].innerHTML, /class="source-window-title"[^>]*>Accessibility</);

  // Second card: identical appName/title does not duplicate secondary title, and omits empty icon cleanly
  assert.match(cards[1].innerHTML, /class="source-app-name"[^>]*>Calculator</);
  assert.doesNotMatch(cards[1].innerHTML, /class="source-window-title"/);
  assert.doesNotMatch(cards[1].innerHTML, /class="source-app-icon"/);

  // Third card: minimized/off-space window with empty thumbnail renders clean placeholder (never broken <img>)
  assert.match(cards[2].innerHTML, /source-thumb-empty/);
  assert.doesNotMatch(cards[2].innerHTML, /<img class="source-thumb"/);
});
