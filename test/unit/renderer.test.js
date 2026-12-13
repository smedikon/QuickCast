const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../..');
const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');

function readRenderer(name) {
  return fs.readFileSync(path.join(RENDERER_DIR, name), 'utf8');
}

function createMockElement101(tag = 'div', id = '') {
  const listeners = {};
  const classSet = new Set();
  const attrs = {};
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    checked: false,
    disabled: false,
    paused: true,
    currentTime: 0,
    duration: 20,
    videoWidth: 1280,
    videoHeight: 720,
    readyState: 4,
    src: '',
    srcObject: null,
    clientWidth: 800,
    clientHeight: 450,
    width: 800,
    height: 450,
    children: [],
    dataset: {},
    style: {},
    classList: {
      add: (...cls) => cls.forEach((c) => classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) classSet.delete(c);
          else classSet.add(c);
        } else if (force) {
          classSet.add(c);
        } else {
          classSet.delete(c);
        }
      },
      contains: (c) => classSet.has(c)
    },
    setAttribute: (k, v) => {
      attrs[k] = String(v);
    },
    removeAttribute: (k) => {
      delete attrs[k];
      if (k === 'src') el.src = '';
    },
    getAttribute: (k) => attrs[k] ?? null,
    addEventListener: (ev, cb) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    dispatchEvent: async (ev) => {
      const eventObj = typeof ev === 'string' ? { type: ev } : ev;
      eventObj.preventDefault = eventObj.preventDefault || (() => {});
      eventObj.stopPropagation = eventObj.stopPropagation || (() => {});
      const list = listeners[eventObj.type] || [];
      for (const cb of list) {
        await cb(eventObj);
      }
    },
    click: async () => {
      await el.dispatchEvent({ type: 'click', target: el });
    },
    closest: () => null,
    querySelector: () => createMockElement101('div'),
    querySelectorAll: () => [],
    appendChild: (child) => {
      el.children.push(child);
      return child;
    },
    remove: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 450 }),
    getContext: () => ({
      clearRect: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      arc: () => {},
      clip: () => {},
      stroke: () => {},
      fill: () => {},
      translate: () => {},
      scale: () => {},
      setLineDash: () => {},
      measureText: () => ({ width: 40 }),
      fillText: () => {},
      moveTo: () => {},
      arcTo: () => {},
      closePath: () => {}
    }),
    captureStream: () => ({
      getVideoTracks: () => [{ kind: 'video', readyState: 'live', stop: () => {} }]
    }),
    play: async () => {
      el.paused = false;
      await el.dispatchEvent('play');
    },
    pause: () => {
      el.paused = true;
    },
    load: () => {}
  };
  return el;
}

function createDomSandbox() {
  const elements = new Map();
  const windowListeners = {};
  const docListeners = {};

  const getEl = (id) => {
    if (!elements.has(id)) {
      const tag = id.includes('Video') ? 'video' : id.includes('Canvas') ? 'canvas' : id.includes('Input') ? 'input' : 'div';
      elements.set(id, createMockElement101(tag, id));
    }
    return elements.get(id);
  };

  // Pre-seed known IDs with appropriate defaults
  getEl('editorView').classList.add('hidden');
  getEl('libraryEmpty').classList.add('hidden');
  getEl('librarySearchEmpty').classList.add('hidden');
  getEl('audioWarningBanner').classList.add('hidden');
  getEl('recordingProgressCard').classList.add('hidden');
  getEl('editorProgressCard').classList.add('hidden');
  getEl('settingsModal').classList.add('hidden');
  getEl('permissionsModal').classList.add('hidden');
  getEl('welcomeModal').classList.add('hidden');
  getEl('selfTestModal').classList.add('hidden');
  getEl('recoveryModal').classList.add('hidden');
  getEl('postRecordBanner').classList.add('hidden');
  getEl('permWarningBanner').classList.add('hidden');
  getEl('toastBar').classList.add('hidden');

  const document = {
    documentElement: createMockElement101('html'),
    activeElement: null,
    getElementById: (id) => getEl(id),
    querySelectorAll: () => [],
    createElement: (tag) => createMockElement101(tag),
    addEventListener: (ev, cb) => {
      docListeners[ev] = docListeners[ev] || [];
      docListeners[ev].push(cb);
    },
    dispatchEvent: async (ev) => {
      const list = docListeners[ev.type] || [];
      for (const cb of list) await cb(ev);
    }
  };

  const windowObj = {
    document,
    location: { href: 'file://index.html' },
    prompt: () => 'renamed-clip',
    confirm: () => true,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    addEventListener: (ev, cb) => {
      windowListeners[ev] = windowListeners[ev] || [];
      windowListeners[ev].push(cb);
    },
    removeEventListener: (ev, cb) => {
      if (!windowListeners[ev]) return;
      windowListeners[ev] = windowListeners[ev].filter((fn) => fn !== cb);
    },
    dispatchEvent: async (ev) => {
      const eventObj = typeof ev === 'string' ? { type: ev } : ev;
      eventObj.preventDefault = eventObj.preventDefault || (() => {});
      const list = windowListeners[eventObj.type] || [];
      for (const cb of list) await cb(eventObj);
    }
  };
  windowObj.window = windowObj;

  return { elements, getEl, document, windowObj };
}

test('Req 1 & 10: Strict CSP (connect-src none), zero emoji icons, vendor-neutral copy, accessible handles', () => {
  const indexHtml = readRenderer('index.html');
  const controlbarHtml = readRenderer('controlbar.html');
  const allFiles = ['index.html', 'controlbar.html', 'app.js', 'timeline-selection.js', 'editor.js', 'recorder-engine.js', 'controlbar.js'];

  assert.match(indexHtml, /Content-Security-Policy[^>]*connect-src\s+'none'/i);
  assert.match(controlbarHtml, /Content-Security-Policy[^>]*connect-src\s+'none'/i);

  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const vendorRegex = /\b(loom|obs|screenstudio|screen\s+studio|camtasia|screenflow)\b/i;

  for (const file of allFiles) {
    const text = readRenderer(file);
    assert.equal(emojiRegex.test(text), false, `Found emoji in ${file}`);
    assert.equal(vendorRegex.test(text), false, `Found third-party recorder reference in ${file}`);
  }

  assert.match(indexHtml, /id="trimStartHandle"[^>]*tabindex="0"/);
  assert.match(indexHtml, /id="trimEndHandle"[^>]*tabindex="0"/);
  assert.match(indexHtml, /id="edCancelExportBtn"/);
  assert.match(indexHtml, /id="setCheckUpdatesBtn"/);
});

test('Req 2: Safe Rename & Delete releases <video> handle before IPC and restores playback position on rename', async () => {
  const { document, windowObj, getEl } = createDomSandbox();
  const callOrder = [];
  const video = getEl('editorVideo');
  const origPause = video.pause.bind(video);
  const origLoad = video.load.bind(video);
  video.pause = () => {
    callOrder.push('pause');
    origPause();
  };
  video.load = () => {
    callOrder.push(`load:${video.src}`);
    origLoad();
  };

  const api = {
    probeVideo: async () => ({ durationSec: 25, width: 1280, height: 720, chapters: [] }),
    renameRecording: async (id, newName) => {
      callOrder.push(`rename:${video.src}`);
      return {
        id,
        fileName: `${newName}.mp4`,
        filePath: `/tmp/${newName}.mp4`,
        durationSec: 25,
        sizeBytes: 1024,
        width: 1280,
        height: 720
      };
    },
    deleteRecording: async () => {
      callOrder.push(`delete:${video.src}`);
    },
    onProgress: () => () => {}
  };

  const edSandbox = {
    window: windowObj,
    document,
    getComputedStyle: windowObj.getComputedStyle,
    console
  };
  vm.runInNewContext(readRenderer('timeline-selection.js'), edSandbox);
  vm.runInNewContext(readRenderer('editor.js'), edSandbox);

  const editor = new windowObj.QuickCastEditor(api, () => {}, () => {});
  await editor.loadRecording({
    id: 'rec-1',
    fileName: 'original.mp4',
    filePath: '/tmp/original.mp4',
    durationSec: 25,
    sizeBytes: 1024,
    width: 1280,
    height: 720
  });

  video.paused = false;
  video.currentTime = 12.4;

  await getEl('edRenameBtn').click();

  assert.equal(callOrder[0], 'pause');
  assert.equal(callOrder[1], 'load:');
  assert.equal(callOrder[2], 'rename:');
  assert.equal(video.src, 'file:///tmp/renamed-clip.mp4');
  // Simulate loadedmetadata firing after src reload
  await video.dispatchEvent('loadedmetadata');
  assert.equal(video.currentTime, 12.4);

  callOrder.length = 0;
  await getEl('edDeleteBtn').click();
  assert.equal(callOrder[0], 'pause');
  assert.equal(callOrder[1], 'load:');
  assert.equal(callOrder[2], 'delete:');
  assert.equal(editor.recording, null);
});

test('Req 3: Mid-recording Camera Toggle enables camBtn in controlbar and composites webcam onto canvas', async () => {
  // 1. Controlbar allows toggling camera even when cameraEnabled started false
  const cbDom = createDomSandbox();
  const sentActions = [];
  let stateCb = null;
  cbDom.windowObj.controlBarApi = {
    onState: (cb) => { stateCb = cb; },
    dragDelta: () => {},
    sendAction: (act) => sentActions.push(act)
  };
  vm.runInNewContext(readRenderer('controlbar.js'), {
    window: cbDom.windowObj,
    document: cbDom.document
  });
  stateCb({ elapsedSec: 5, status: 'recording', micMuted: false, cameraEnabled: false, cameraVisible: false });
  assert.equal(cbDom.getEl('camBtn').disabled, false);
  await cbDom.getEl('camBtn').click();
  assert.deepEqual(sentActions, ['toggle-camera']);

  // 2. RecorderEngine attaches camStream mid-recording and draws it onto canvas
  const recDom = createDomSandbox();
  let drawCalls = 0;
  const origCreate = recDom.document.createElement.bind(recDom.document);
  recDom.document.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      el.getContext = () => ({
        fillRect: () => {},
        drawImage: () => { drawCalls += 1; },
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        arc: () => {},
        clip: () => {},
        stroke: () => {},
        translate: () => {},
        scale: () => {}
      });
    }
    return el;
  };

  let camRequests = 0;
  const fakeTrack = { kind: 'video', readyState: 'live', stop: () => {}, onended: null };
  const fakeStream = {
    getTracks: () => [fakeTrack],
    getVideoTracks: () => [fakeTrack],
    getAudioTracks: () => []
  };

  const api = {
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {},
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    prepareRecordingUI: async () => {},
    initTempSession: async () => ({ sessionId: 's-1' }),
    appendTempChunk: async () => {},
    finalizeTempSession: async () => ({ id: 'rec-1', fileName: 'out.mp4', filePath: '/tmp/out.mp4', durationSec: 2, sizeBytes: 100, width: 1280, height: 720 }),
    setRecordingState: () => {},
    updateBubbleConfig: async () => {},
    setBubbleStreamActive: async () => {}
  };

  class FakeWorker {
    postMessage() {}
    terminate() {}
  }
  class FakeAudioContext {
    createMediaStreamDestination() { return { stream: { getAudioTracks: () => [] } }; }
    createOscillator() { return { connect: () => {}, start: () => {} }; }
    createGain() { return { gain: { value: 0 }, connect: () => {} }; }
    close() { return Promise.resolve(); }
  }
  class FakeMediaRecorder {
    constructor() { this.state = 'inactive'; }
    static isTypeSupported() { return true; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
  }

  vm.runInNewContext(readRenderer('recorder-engine.js'), {
    window: recDom.windowObj,
    document: recDom.document,
    navigator: {
      mediaDevices: {
        getUserMedia: async (c) => {
          if (c.video && !c.video.mandatory) camRequests += 1;
          return fakeStream;
        },
        enumerateDevices: async () => []
      }
    },
    Worker: FakeWorker,
    AudioContext: FakeAudioContext,
    MediaRecorder: FakeMediaRecorder,
    MediaStream: class { constructor(t) { this.tracks = t || []; } getAudioTracks() { return []; } },
    performance: { now: () => 1000 },
    setInterval,
    clearInterval,
    console
  });

  const engine = new recDom.windowObj.RecorderEngine(api);
  await engine.start({
    captureMode: 'screen',
    sourceId: 'screen:1',
    displayId: '1',
    cameraEnabled: false,
    micEnabled: false,
    computerAudio: false,
    countdown: false
  });

  assert.equal(engine.cameraEnabled, false);
  await engine.toggleCamera({ cameraDeviceId: 'cam-1' });
  assert.equal(camRequests, 1);
  assert.equal(engine.cameraEnabled, true);
  assert.equal(engine.bubbleGeometry.visible, true);

  drawCalls = 0;
  engine._drawCompositeFrame();
  assert.equal(drawCalls, 2, 'Expected both screenVideo and camVideo to be drawn onto canvas');
  await engine.stop();
});

test('Req 4, 5, 6, 8, 9: App re-entrancy guard, auto-stop progress, audio fallback warning, pause on tab switch, empty search, manual update check', async () => {
  const { document, windowObj, getEl } = createDomSandbox();
  let startCount = 0;
  let updateCheckCalls = 0;
  let progressCb = null;
  let controlCmdCb = null;
  let blockPerms = false;
  let triggerPerms = null;

  const api = {
    getBootstrap: async () => ({
      settings: {
        saveFolder: '/tmp',
        firstRunCompleted: true,
        bubbleSize: 'M',
        bubbleCorner: 'bottom-right',
        bubbleMirrored: true,
        lastUsed: {
          captureMode: 'screen',
          sourceId: 'screen:1',
          quality: '1080p',
          cameraEnabled: false,
          micEnabled: false,
          computerAudio: true,
          countdown: false
        }
      },
      presets: [],
      library: [
        { id: '1', fileName: 'demo.mp4', filePath: '/tmp/demo.mp4', createdAt: Date.now(), durationSec: 10, sizeBytes: 1000, width: 1280, height: 720 }
      ],
      permissions: {
        screen: { granted: true, needsRelaunch: false },
        camera: { granted: true },
        microphone: { granted: true }
      }
    }),
    getPermissionsStatus: () => {
      if (blockPerms) {
        blockPerms = false;
        return new Promise((resolve) => {
          triggerPerms = resolve;
        });
      }
      return Promise.resolve({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } });
    },
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: false }),
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getDesktopSources: async () => [{ id: 'screen:1', name: 'Main Display', display_id: '1' }],
    listLibrary: async () => [
      { id: '1', fileName: 'demo.mp4', filePath: '/tmp/demo.mp4', createdAt: Date.now(), durationSec: 10, sizeBytes: 1000, width: 1280, height: 720 }
    ],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    probeVideo: async () => ({ durationSec: 10, width: 1280, height: 720, chapters: [] }),
    checkForUpdates: async () => {
      updateCheckCalls += 1;
      return { upToDate: true, currentVersion: '1.0.1' };
    },
    onProgress: (cb) => { progressCb = cb; return () => {}; },
    onControlCommand: (cb) => { controlCmdCb = cb; return () => {}; },
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  let fakeRecorderInstance = null;
  class StubRecorderEngine {
    constructor() {
      this.state = 'idle';
      this.onStateChange = () => {};
      this.onElapsed = () => {};
      this.onNotice = () => {};
      this.onAudioWarning = () => {};
      this.onAutoStop = null;
      fakeRecorderInstance = this;
    }
    async start() {
      startCount += 1;
      this.state = 'recording';
      this.onStateChange('recording');
      this.onAudioWarning('Computer audio loopback is unavailable on this macOS setup and BlackHole was not detected. Recording with microphone only.');
    }
    async stop() {
      this.state = 'finalizing';
      this.onStateChange('finalizing');
      progressCb({ task: 'finalize', pct: 55 });
      const entry = { id: '2', fileName: 'auto.mp4', filePath: '/tmp/auto.mp4', durationSec: 4, sizeBytes: 500, width: 1280, height: 720 };
      this.state = 'idle';
      this.onStateChange('idle');
      return entry;
    }
    async toggleCamera() {}
  }

  let editorPausedCalls = 0;
  class StubEditor {
    constructor() {
      this.recording = null;
      this.video = { paused: false, pause: () => { editorPausedCalls += 1; this.paused = true; } };
    }
    loadRecording(entry) { this.recording = entry; }
    pause() { if (!this.video.paused) this.video.pause(); }
  }

  windowObj.quickcast = api;
  windowObj.RecorderEngine = StubRecorderEngine;
  windowObj.QuickCastEditor = StubEditor;

  vm.runInNewContext(readRenderer('app.js'), {
    window: windowObj,
    document,
    RecorderEngine: StubRecorderEngine,
    QuickCastEditor: StubEditor,
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout,
    clearTimeout,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    console
  });

  await windowObj.dispatchEvent('DOMContentLoaded');

  // Req 9: Never auto-checks for updates on startup
  assert.equal(updateCheckCalls, 0);
  await getEl('setCheckUpdatesBtn').click();
  assert.equal(updateCheckCalls, 1);

  // Req 8: Empty search shows #librarySearchEmpty, not #libraryEmpty
  getEl('librarySearchInput').value = 'nonexistent-query';
  await getEl('librarySearchInput').dispatchEvent('input');
  assert.equal(getEl('librarySearchEmpty').classList.contains('hidden'), false);
  assert.equal(getEl('libraryEmpty').classList.contains('hidden'), true);

  // Req 4: Re-entrancy guard during async permission check before start
  blockPerms = true;
  const p1 = getEl('bigRecordBtn').click();
  const p2 = getEl('bigRecordBtn').click();
  triggerPerms({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } });
  await Promise.all([p1, p2]);
  assert.equal(startCount, 1, 'Overlapping start triggers must be guarded');

  // Req 5: Explicit audio fallback warning banner visible
  assert.equal(getEl('audioWarningBanner').classList.contains('hidden'), false);
  assert.match(getEl('audioWarningText').textContent, /microphone only/i);

  // Req 4: Auto-stop triggers progress card & finalizes into editor
  await fakeRecorderInstance.onAutoStop();
  assert.equal(getEl('recordingProgressFill').style.width, '55%');
  assert.equal(getEl('recordingProgressPct').textContent, '55%');

  // Req 6: Leaving Editor pauses playback
  editorPausedCalls = 0;
  await getEl('navHomeBtn').click();
  assert.equal(editorPausedCalls, 1);

  await getEl('btnOpenSettings').click();
  assert.equal(editorPausedCalls, 2);
});

test('Req 7: Editor keyboard controls (Space, Left/Right, Shift+Arrows, Trim handle arrows, Esc) and Cancel Export', async () => {
  const { document, windowObj, getEl } = createDomSandbox();
  let cancelCalls = 0;
  const api = {
    probeVideo: async () => ({ durationSec: 30, width: 1280, height: 720, chapters: [] }),
    cancelExport: async () => { cancelCalls += 1; },
    onProgress: () => () => {}
  };

  const edSandbox = {
    window: windowObj,
    document,
    getComputedStyle: windowObj.getComputedStyle,
    console
  };
  vm.runInNewContext(readRenderer('timeline-selection.js'), edSandbox);
  vm.runInNewContext(readRenderer('editor.js'), edSandbox);

  const editor = new windowObj.QuickCastEditor(api, () => {}, () => {});
  await editor.loadRecording({
    id: 'rec-k',
    fileName: 'keys.mp4',
    filePath: '/tmp/keys.mp4',
    durationSec: 30,
    sizeBytes: 1024,
    width: 1280,
    height: 720
  });

  // Make editorView visible
  getEl('editorView').classList.remove('hidden');

  // Space toggles play/pause
  await windowObj.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', target: document.documentElement });
  assert.equal(editor.video.paused, false);
  await windowObj.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', target: document.documentElement });
  assert.equal(editor.video.paused, true);

  // ArrowRight seeks +1s, Shift+ArrowRight seeks +5s, ArrowLeft seeks -1s
  editor.video.currentTime = 10;
  await windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: document.documentElement });
  assert.equal(editor.video.currentTime, 11);
  await windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowRight', shiftKey: true, target: document.documentElement });
  assert.equal(editor.video.currentTime, 16);
  await windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', target: document.documentElement });
  assert.equal(editor.video.currentTime, 15);

  // Focused trim handle arrow adjustment
  document.activeElement = getEl('trimStartHandle');
  await windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowRight', shiftKey: true, target: getEl('trimStartHandle') });
  assert.equal(editor.trimStart, 1);
  document.activeElement = null;

  // Esc exits blur-draw mode
  await getEl('edToggleDrawBlurBtn').click();
  assert.equal(editor.isDrawingBlur, true);
  await windowObj.dispatchEvent({ type: 'keydown', key: 'Escape', target: document.documentElement });
  assert.equal(editor.isDrawingBlur, false);

  // Cancel export button
  await getEl('edCancelExportBtn').click();
  assert.equal(cancelCalls, 1);
});


// --- v1.1.0 Frontend Tests ---

function createMockElement110(tag = 'div', id = '') {
  const listeners = {};
  const classSet = new Set();
  const attrs = {};
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    checked: false,
    disabled: false,
    paused: true,
    currentTime: 0,
    duration: 20,
    videoWidth: 1920,
    videoHeight: 1080,
    readyState: 4,
    src: '',
    srcObject: null,
    clientWidth: 800,
    clientHeight: 450,
    width: 800,
    height: 450,
    children: [],
    dataset: {},
    style: {},
    classList: {
      add: (...cls) => cls.forEach((c) => classSet.add(c)),
      remove: (...cls) => cls.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) classSet.delete(c);
          else classSet.add(c);
        } else if (force) {
          classSet.add(c);
        } else {
          classSet.delete(c);
        }
      },
      contains: (c) => classSet.has(c)
    },
    setAttribute: (k, v) => {
      attrs[k] = String(v);
    },
    removeAttribute: (k) => {
      delete attrs[k];
      if (k === 'src') el.src = '';
    },
    getAttribute: (k) => attrs[k] ?? null,
    addEventListener: (ev, cb) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(cb);
    },
    dispatchEvent: async (ev) => {
      const eventObj = typeof ev === 'string' ? { type: ev } : ev;
      eventObj.preventDefault = eventObj.preventDefault || (() => {});
      eventObj.stopPropagation = eventObj.stopPropagation || (() => {});
      const list = listeners[eventObj.type] || [];
      for (const cb of list) {
        await cb(eventObj);
      }
    },
    click: async () => {
      await el.dispatchEvent({ type: 'click', target: el });
    },
    closest: () => null,
    querySelector: () => createMockElement110('div'),
    querySelectorAll: (sel) => (sel === 'input' ? [createMockElement110('input'), createMockElement110('input')] : []),
    appendChild: (child) => {
      el.children.push(child);
      return child;
    },
    remove: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 450 }),
    getContext: () => ({
      clearRect: () => {},
      fillRect: () => {},
      strokeRect: () => {},
      drawImage: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      arcTo: () => {},
      closePath: () => {},
      clip: () => {},
      stroke: () => {},
      fill: () => {},
      translate: () => {},
      scale: () => {},
      setTransform: () => {},
      setLineDash: () => {},
      measureText: () => ({ width: 40 }),
      fillText: () => {},
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      globalAlpha: 1
    }),
    captureStream: () => ({ getVideoTracks: () => [{ id: 'v1' }] }),
    play: async () => {},
    pause: () => {},
    load: () => {}
  };
  return el;
}

test('v1.1.0 Design & Security: Strict CSP, zero literal hexes outside tokens.css, zero emoji icons', () => {
  const htmlFiles = fs.readdirSync(RENDERER_DIR).filter((f) => f.endsWith('.html'));
  assert.ok(htmlFiles.includes('region-selector.html'), 'region-selector.html must exist');
  assert.ok(htmlFiles.includes('annotator.html'), 'annotator.html must exist');

  for (const file of htmlFiles) {
    const content = readRenderer(file);
    assert.match(content, /connect-src\s+'none'/, `${file} must have strict CSP connect-src 'none'`);
  }

  const styleFiles = fs.readdirSync(RENDERER_DIR).filter((f) => (f.endsWith('.html') || f.endsWith('.css')) && f !== 'tokens.css');
  for (const file of styleFiles) {
    const content = readRenderer(file);
    const hexMatches = content.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.equal(hexMatches.length, 0, `${file} must not contain literal hex colors outside tokens.css: ${hexMatches.join(', ')}`);
  }

  const allFiles = fs.readdirSync(RENDERER_DIR).filter((f) => f.endsWith('.html') || f.endsWith('.js'));
  const emojiRegex = /[\u{1F300}-\u{1FAFF}]/u;
  for (const file of allFiles) {
    const content = readRenderer(file);
    assert.equal(emojiRegex.test(content), false, `${file} must not contain emoji icons`);
  }
});

test('v1.1.0 Feature 1: Custom Region selector overlay & RecorderEngine region cropping', async () => {
  const indexHtml = readRenderer('index.html');
  assert.match(indexHtml, /data-mode="region"/, 'index.html must include Region capture mode button');

  const regHtml = readRenderer('region-selector.html');
  assert.match(regHtml, /Atkinson Hyperlegible Mono|--font-mono/, 'region-selector.html must use Atkinson Hyperlegible Mono for dimensions');
  assert.match(regHtml, /region-selector\.js/, 'region-selector.html must load region-selector.js');

  const regJs = readRenderer('region-selector.js');
  let confirmed = null;
  let cancelled = false;
  let initCb = null;
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, createMockElement110('div', id));
    return elements.get(id);
  };
  const winListeners = {};
  const ctx = {
    document: {
      getElementById: getEl,
      addEventListener: (ev, cb) => {
        winListeners[ev] = winListeners[ev] || [];
        winListeners[ev].push(cb);
      }
    },
    window: {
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
  vm.runInNewContext(regJs, ctx);
  assert.ok(initCb, 'region-selector.js must register onInit');
  initCb({ displayId: 1, bounds: { x: 100, y: 50, width: 1920, height: 1080 }, scaleFactor: 2 });

  const overlay = getEl('regionOverlay');
  await overlay.dispatchEvent({ type: 'mousedown', clientX: 120, clientY: 80 });
  await (winListeners.mousemove?.[0]?.({ clientX: 520, clientY: 380 }) || overlay.dispatchEvent({ type: 'mousemove', clientX: 520, clientY: 380 }));
  await (winListeners.mouseup?.[0]?.({ clientX: 520, clientY: 380 }) || overlay.dispatchEvent({ type: 'mouseup', clientX: 520, clientY: 380 }));
  if (!confirmed) {
    await winListeners.keydown?.[0]?.({ key: 'Enter', preventDefault: () => {} });
  }

  assert.ok(confirmed, 'Confirming selection (or Enter in Adjust Mode) should confirm region');
  assert.equal(confirmed.width, 400);
  assert.equal(confirmed.height, 300);
  assert.equal(confirmed.displayId, 1);

  await winListeners.keydown?.[0]?.({ key: 'Escape', preventDefault: () => {} });
  assert.equal(cancelled, true, 'Escape should cancel region selection');

  // Verify RecorderEngine supports region cropping & sourceType: 'region'
  const engineCode = readRenderer('recorder-engine.js');
  let preparedOpts = null;
  const drawCalls = [];
  const engCtx = {
    window: {},
    document: {
      createElement: (tag) => {
        const el = createMockElement110(tag);
        if (tag === 'canvas') {
          el.getContext = () => ({
            fillRect: () => {},
            drawImage: (...args) => drawCalls.push(args),
            save: () => {},
            restore: () => {},
            beginPath: () => {},
            arc: () => {},
            clip: () => {},
            stroke: () => {},
            fillStyle: '',
            strokeStyle: ''
          });
        }
        return el;
      }
    },
    navigator: {
      mediaDevices: {
        getUserMedia: async () => ({
          getVideoTracks: () => [{ id: 'v', onended: null }],
          getAudioTracks: () => []
        })
      }
    },
    MediaStream: function (tracks) {
      return { getVideoTracks: () => tracks || [], getAudioTracks: () => [] };
    },
    AudioContext: function () {
      return {
        createMediaStreamDestination: () => ({ stream: { getAudioTracks: () => [] } }),
        createOscillator: () => ({ connect: () => {}, start: () => {} }),
        createGain: () => ({ gain: { value: 0 }, connect: () => {} }),
        close: async () => {}
      };
    },
    MediaRecorder: Object.assign(
      function () {
        return { start: () => {}, stop: () => {}, state: 'recording' };
      },
      { isTypeSupported: () => true }
    ),
    Worker: function () {
      return { postMessage: () => {}, terminate: () => {} };
    },
    performance: { now: () => 1000 },
    setInterval: () => 1,
    clearInterval: () => {},
    Date,
    Math,
    Uint8Array
  };
  vm.runInNewContext(engineCode, engCtx);
  const engine = new engCtx.window.RecorderEngine({
    getDisplays: async () => [{ id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    prepareRecordingUI: async (o) => { preparedOpts = o; },
    initTempSession: async () => ({ sessionId: 's1' }),
    setRecordingState: async () => {},
    appendTempChunk: async () => {},
    abortTempSession: async () => {},
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {}
  });
  await engine.start({
    captureMode: 'region',
    sourceId: 'screen:1:0',
    displayId: 1,
    region: { x: 200, y: 100, width: 640, height: 480, displayId: 1, scaleFactor: 1 },
    fps: 60,
    quality: '1080p',
    cameraEnabled: false,
    micEnabled: false,
    countdown: false
  });
  assert.equal(preparedOpts.sourceType, 'region');
  assert.equal(preparedOpts.region.width, 640);
  assert.equal(engine.fps, 60);
  assert.ok(drawCalls.some((args) => args.length === 9 && args[3] === 640 && args[4] === 480), 'drawImage must crop to region 640x480');
});

test('v1.1.0 Feature 2, 3, 4: Live Camera Bubble preview, Customizable Hotkeys UI, 60fps + Encoder toggle', async () => {
  const indexHtml = readRenderer('index.html');
  assert.match(indexHtml, /id="fpsSeg"/, 'index.html must have 30/60 fps segmented toggle');
  assert.match(indexHtml, /data-fps="60"/, 'index.html must have 60 fps option');
  assert.match(indexHtml, /id="setEncoderMode"/, 'index.html must have encoder mode select in Settings');
  assert.match(indexHtml, /id="resetHotkeysBtn"/, 'index.html must have Reset Defaults button for hotkeys');
  assert.match(indexHtml, /data-hotkey-action="startStop"/, 'index.html must have startStop hotkey capture control');
  assert.match(indexHtml, /data-hotkey-action="pauseResume"/, 'index.html must have pauseResume hotkey capture control');
  assert.match(indexHtml, /data-hotkey-action="chapterMarker"/, 'index.html must have chapterMarker hotkey capture control');

  const appJs = readRenderer('app.js');
  assert.match(appJs, /setBubblePreview/, 'app.js must call setBubblePreview for live camera bubble preview');
  assert.match(appJs, /updateHotkeys/, 'app.js must call updateHotkeys');
  assert.match(appJs, /resetHotkeys/, 'app.js must call resetHotkeys');
  assert.match(appJs, /encoderMode/, 'app.js must persist encoderMode');
});

test('v1.1.0 Feature 5: On-Screen Annotations in controlbar & annotator.html', async () => {
  const cbHtml = readRenderer('controlbar.html');
  assert.match(cbHtml, /id="drawBtn"/, 'controlbar.html must have Draw toggle button');

  const cbJs = readRenderer('controlbar.js');
  const sentActions = [];
  const cbEls = new Map();
  const getCbEl = (id) => {
    if (!cbEls.has(id)) cbEls.set(id, createMockElement110('button', id));
    return cbEls.get(id);
  };
  let cbStateCb = null;
  const cbCtx = {
    document: {
      getElementById: getCbEl,
      querySelectorAll: () => []
    },
    window: {
      addEventListener: () => {},
      controlBarApi: {
        onState: (cb) => { cbStateCb = cb; },
        sendAction: (a) => sentActions.push(a),
        dragDelta: () => {}
      }
    }
  };
  vm.runInNewContext(cbJs, cbCtx);
  await getCbEl('drawBtn').click();
  assert.ok(sentActions.includes('toggleDraw'), 'drawBtn click sends toggleDraw');
  assert.ok(cbStateCb, 'controlbar.js registers onState');

  const annHtml = readRenderer('annotator.html');
  assert.match(annHtml, /annotator\.js/, 'annotator.html must load annotator.js');
  assert.match(annHtml, /data-annotator-tool="pen"/, 'annotator.html must have Pen tool');
  assert.match(annHtml, /data-annotator-tool="arrow"/, 'annotator.html must have Arrow tool');
  assert.match(annHtml, /data-annotator-tool="box"/, 'annotator.html must have Box tool');
  assert.match(annHtml, /id="laserBtn"/, 'annotator.html must have Laser Fade toggle');
  assert.match(annHtml, /id="undoDrawBtn"/, 'annotator.html must have Undo button');
  assert.match(annHtml, /id="clearDrawBtn"/, 'annotator.html must have Clear button');
  const annJs = readRenderer('annotator.js');
  let exitCalled = false;
  let annCmdCb = null;
  const annWinListeners = {};
  const annCanvas = createMockElement110('canvas', 'annotatorCanvas');
  const annCtx = {
    document: {
      getElementById: () => annCanvas,
      querySelectorAll: () => [],
      addEventListener: (ev, cb) => {
        annWinListeners[ev] = annWinListeners[ev] || [];
        annWinListeners[ev].push(cb);
      }
    },
    window: {
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      addEventListener: (ev, cb) => {
        annWinListeners[ev] = annWinListeners[ev] || [];
        annWinListeners[ev].push(cb);
      },
      requestAnimationFrame: () => 1,
      annotatorApi: {
        onState: () => {},
        onCommand: (cb) => { annCmdCb = cb; },
        exitDraw: () => { exitCalled = true; }
      }
    },
    performance: { now: () => 1000 },
    getComputedStyle: () => ({ getPropertyValue: () => '#F2B233' })
  };
  annCtx.window.document = annCtx.document;
  vm.runInNewContext(annJs, annCtx);
  assert.ok(annCmdCb, 'annotator.js must register onCommand');
  await annWinListeners.keydown?.[0]?.({ key: 'Escape', preventDefault: () => {} });
  assert.equal(exitCalled, true, 'Escape in annotator must call exitDraw()');
});

test('v1.1.0 Feature 6: Editor waveform, hover tooltip, unsaved guard, interactive blur move/resize, Import MP4 & Drag-and-Drop', async () => {
  const indexHtml = readRenderer('index.html');
  assert.match(indexHtml, /id="timelineWaveformCanvas"/, 'index.html must have timelineWaveformCanvas');
  assert.match(indexHtml, /id="timelineHoverTooltip"/, 'index.html must have timelineHoverTooltip');
  assert.match(indexHtml, /id="libraryImportBtn"/, 'index.html must have Import MP4 button');

  const editorJs = readRenderer('editor.js');
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, createMockElement110('div', id));
    return els.get(id);
  };
  let waveformRequested = false;
  let confirmCalls = 0;
  const edCtx = {
    window: {
      addEventListener: () => {},
      confirm: () => {
        confirmCalls += 1;
        return false;
      }
    },
    document: {
      getElementById: getEl,
      documentElement: {},
      createElement: (tag) => createMockElement110(tag),
      addEventListener: () => {}
    },
    getComputedStyle: () => ({ getPropertyValue: () => '#68B5FA' }),
    requestAnimationFrame: () => 1
  };
  vm.runInNewContext(readRenderer('timeline-selection.js'), edCtx);
  vm.runInNewContext(editorJs, edCtx);
  const editor = new edCtx.window.QuickCastEditor({
    getWaveform: async () => {
      waveformRequested = true;
      return { peaks: [0.1, 0.5, 0.9, 0.2] };
    },
    probeVideo: async () => ({ durationSec: 20, width: 1280, height: 720 }),
    onProgress: () => () => {}
  }, () => {}, () => {});

  await editor.loadRecording({
    id: 'r1',
    fileName: 'test.mp4',
    filePath: '/tmp/test.mp4',
    durationSec: 20,
    chapters: []
  });
  assert.equal(waveformRequested, true, 'loadRecording must request waveform');
  assert.equal(editor.hasUnsavedEdits(), false, 'freshly loaded recording has no unsaved edits');

  // Add a blur and check unsaved guard
  editor.blurs.push({ id: 'b1', x: 0.2, y: 0.2, w: 0.3, h: 0.2, start: 0, end: 20 });
  assert.equal(editor.hasUnsavedEdits(), true, 'adding a blur marks unsaved edits');
  assert.equal(editor.confirmDiscardUnsaved(), false, 'confirmDiscardUnsaved returns false when user cancels');
  assert.equal(confirmCalls, 1, 'leaving editor with unsaved edits must prompt confirmation');

  // Interactive move & resize on placed blur region
  const blurCanvas = getEl('blurOverlayCanvas');
  // Drag center of blur (0.35 * 800 = 280, 0.3 * 450 = 135) by (+40, +20)
  await blurCanvas.dispatchEvent({ type: 'mousedown', clientX: 280, clientY: 135 });
  await blurCanvas.dispatchEvent({ type: 'mousemove', clientX: 320, clientY: 155 });
  await blurCanvas.dispatchEvent({ type: 'mouseup', clientX: 320, clientY: 155 });
  assert.ok(editor.blurs[0].x > 0.2, 'dragging placed blur region must move its x position');

  // Hover timestamp tooltip on timelineTrack
  const track = getEl('timelineTrack');
  await track.dispatchEvent({ type: 'mousemove', clientX: 400, clientY: 10 });
  const tooltip = getEl('timelineHoverTooltip');
  assert.equal(tooltip.classList.contains('hidden'), false, 'hovering timeline must show timestamp tooltip');
  assert.match(tooltip.textContent, /10\.0s|00:10/, 'tooltip must show hovered timestamp');

  const appJs = readRenderer('app.js');
  assert.match(appJs, /pickImportFiles/, 'app.js must wire pickImportFiles');
  assert.match(appJs, /importFiles/, 'app.js must wire importFiles');
  assert.match(appJs, /syncLibraryFolder/, 'app.js must wire syncLibraryFolder');
});


// --- v1.2.0 Unified Capability Gating & Cross-Platform Tests ---

test('v1.2.0 toFileUrl handles POSIX and Windows paths with spaces, #, and ?', () => {
  const ctx = { window: {}, globalThis: {} };
  ctx.window = ctx;
  vm.runInNewContext(readRenderer('timeline-selection.js'), ctx);
  vm.runInNewContext(readRenderer('editor.js'), ctx);

  assert.equal(ctx.toFileUrl(''), '');
  assert.equal(ctx.toFileUrl('/tmp/demo clip.mp4'), 'file:///tmp/demo%20clip.mp4');
  assert.equal(
    ctx.toFileUrl('C:\\Users\\demo\\Videos\\clip #1?v=2.mp4'),
    'file:///C:/Users/demo/Videos/clip%20%231%3Fv=2.mp4'
  );
});

async function runAppBootstrapForPlatform(platform, capabilities) {
  const { document, windowObj, getEl } = createDomSandbox();
  document.body = { dataset: {} };

  const autoEncOption = createMockElement101('option', 'autoEncOption');
  const kbdCapEl = createMockElement101('span', 'kbdCap');
  const legendKbd0 = createMockElement101('kbd', 'lk0');
  const legendKbd1 = createMockElement101('kbd', 'lk1');
  const legendKbd2 = createMockElement101('kbd', 'lk2');
  const legendKbd3 = createMockElement101('kbd', 'lk3');
  const dispPause = createMockElement101('kbd', 'dpPause');
  dispPause.setAttribute('data-hotkey-display', 'pauseResume');
  const dispMarker = createMockElement101('kbd', 'dpMarker');
  dispMarker.setAttribute('data-hotkey-display', 'chapterMarker');
  const dispDraw = createMockElement101('kbd', 'dpDraw');
  dispDraw.setAttribute('data-hotkey-display', 'toggleDraw');

  document.querySelector = (sel) => {
    if (sel === '#bigRecordBtn .kbd-cap') return kbdCapEl;
    if (sel === '#setEncoderMode option[value="auto"]') return autoEncOption;
    return null;
  };
  document.querySelectorAll = (sel) => {
    if (sel === '.hotkey-legend .hotkey-item kbd') return [legendKbd0, legendKbd1, legendKbd2, legendKbd3];
    if (sel === '[data-hotkey-display]') return [dispPause, dispMarker, dispDraw];
    return [];
  };

  // Pre-hide modals as in index.html
  getEl('permissionsModal').classList.add('hidden');
  getEl('permWarningBanner').classList.add('hidden');

  const api = {
    getBootstrap: async () => ({
      platform,
      version: '1.2.0',
      capabilities,
      settings: {
        saveFolder: platform === 'win32' ? 'C:\\Users\\demo\\Videos\\QuickCast' : '/Users/demo/Movies/QuickCast',
        firstRunCompleted: true,
        bubbleSize: 'M',
        bubbleCorner: 'bottom-right',
        bubbleMirrored: true,
        hotkeys: {
          startStop: 'CommandOrControl+Shift+R',
          pauseResume: 'CommandOrControl+Shift+P',
          chapterMarker: 'CommandOrControl+Shift+M',
          toggleDraw: 'CommandOrControl+Shift+D'
        },
        lastUsed: {
          captureMode: 'screen',
          sourceId: 'screen:1',
          quality: '1080p',
          cameraEnabled: false,
          micEnabled: false,
          computerAudio: true,
          countdown: false
        }
      },
      presets: [],
      library: [
        {
          id: '1',
          fileName: 'demo.mp4',
          filePath: platform === 'win32' ? 'C:\\Users\\demo\\Videos\\demo.mp4' : '/tmp/demo.mp4',
          thumbnailPath: platform === 'win32' ? 'C:\\Users\\demo\\Videos\\demo.png' : '/tmp/demo.png',
          createdAt: Date.now(),
          durationSec: 10,
          sizeBytes: 1000,
          width: 1280,
          height: 720
        }
      ],
      permissions: {
        screen: { granted: true, needsRelaunch: false },
        camera: { granted: true },
        microphone: { granted: true }
      }
    }),
    getPermissionsStatus: async () => ({
      screen: { granted: true, needsRelaunch: false },
      camera: { granted: true },
      microphone: { granted: true }
    }),
    checkSystemAudioSupport: async () =>
      platform === 'win32'
        ? { nativeLoopbackSupported: true, mode: 'wasapi' }
        : { nativeLoopbackSupported: true, mode: 'sck' },
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getDesktopSources: async () => [{ id: 'screen:1', name: 'Main Display', display_id: '1' }],
    listLibrary: async () => [],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    probeVideo: async () => ({ durationSec: 10, width: 1280, height: 720, chapters: [] }),
    onProgress: () => () => {},
    onControlCommand: () => () => {},
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  class StubRecorderEngine {
    constructor() {
      this.state = 'idle';
      this.onStateChange = () => {};
      this.onElapsed = () => {};
      this.onNotice = () => {};
      this.onAudioWarning = () => {};
    }
    async start() {}
    async stop() {}
    togglePause() {}
    addChapterMarker() {}
  }

  class StubEditor {
    constructor() { this.recording = null; }
    pause() {}
    hasUnsavedEdits() { return false; }
  }

  const ctx = {
    window: windowObj,
    document,
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    URL,
    Blob,
    console
  };
  windowObj.quickcast = api;
  ctx.RecorderEngine = StubRecorderEngine;
  ctx.QuickCastEditor = StubEditor;
  windowObj.RecorderEngine = StubRecorderEngine;
  windowObj.QuickCastEditor = StubEditor;

  vm.runInNewContext(readRenderer('app.js'), ctx);
  await windowObj.dispatchEvent('DOMContentLoaded');

  return {
    document,
    getEl,
    autoEncOption,
    kbdCapEl,
    legendKbd0,
    dispPause,
    dispMarker,
    dispDraw
  };
}

test('v1.2.0 Capability Gating: win32 hides macOS-only controls and formats Ctrl+Shift+* labels', async () => {
  const res = await runAppBootstrapForPlatform('win32', {
    needsPermissionsFlow: false,
    hasMenuBarToggle: false,
    fileManagerLabel: 'Open folder',
    hardwareEncoderLabel: 'Auto (GPU if available)',
    systemAudioHint: 'Uses native Windows WASAPI loopback audio (no extra drivers needed).'
  });

  assert.equal(res.document.body.dataset.platform, 'win32');
  assert.equal(res.getEl('btnOpenPermissions').classList.contains('hidden'), true);
  assert.equal(res.getEl('setOpenPermissionsBtn').classList.contains('hidden'), true);
  assert.equal(res.getEl('permWarningBanner').classList.contains('hidden'), true);
  assert.equal(res.getEl('permissionsModal').classList.contains('hidden'), true);
  assert.equal(res.getEl('menuBarFieldGroup').classList.contains('hidden'), true);

  assert.equal(res.getEl('postRevealBtn').textContent, 'Open folder');
  assert.equal(res.getEl('edRevealBtn').textContent, 'Open folder');
  assert.equal(res.getEl('edExportRevealBtn').textContent, 'Open folder');
  assert.equal(res.autoEncOption.textContent, 'Auto (GPU if available)');
  assert.equal(res.getEl('settingsVersionLabel').textContent, 'QuickCast v1.2.0');

  assert.equal(res.kbdCapEl.textContent, 'Ctrl+Shift+R');
  assert.equal(res.legendKbd0.textContent, 'Ctrl+Shift+R');
  assert.equal(res.dispPause.textContent, 'Ctrl+Shift+P');
  assert.equal(res.dispMarker.textContent, 'Ctrl+Shift+M');
  assert.equal(res.dispDraw.textContent, 'Ctrl+Shift+D');
  assert.equal(res.getEl('homePauseBtn').textContent, 'Pause (Ctrl+Shift+P)');
  assert.equal(res.getEl('homeMarkerBtn').textContent, '+ Marker (Ctrl+Shift+M)');
  assert.equal(
    res.getEl('sysAudioHint').textContent,
    'Uses native Windows WASAPI loopback audio (no extra drivers needed).'
  );

  const libHtml = res.getEl('libraryGrid').children[0].innerHTML;
  assert.match(libHtml, /file:\/\/\/C:\/Users\/demo\/Videos\/demo\.png/);
  assert.match(libHtml, />Folder</);
});

test('v1.2.0 Capability Gating: darwin shows macOS controls and formats ⌘⇧* labels', async () => {
  const res = await runAppBootstrapForPlatform('darwin', {
    needsPermissionsFlow: true,
    hasMenuBarToggle: true,
    fileManagerLabel: 'Reveal in Finder',
    hardwareEncoderLabel: 'Auto (VideoToolbox)',
    systemAudioHint: 'Uses native macOS system audio capture (or BlackHole if installed).'
  });

  assert.equal(res.document.body.dataset.platform, 'darwin');
  assert.equal(res.getEl('btnOpenPermissions').classList.contains('hidden'), false);
  assert.equal(res.getEl('setOpenPermissionsBtn').classList.contains('hidden'), false);
  assert.equal(res.getEl('menuBarFieldGroup').classList.contains('hidden'), false);

  assert.equal(res.getEl('postRevealBtn').textContent, 'Reveal in Finder');
  assert.equal(res.autoEncOption.textContent, 'Auto (VideoToolbox)');
  assert.equal(res.kbdCapEl.textContent, '⌘⇧R');
  assert.equal(res.dispPause.textContent, '⌘⇧P');
  assert.equal(res.getEl('homePauseBtn').textContent, 'Pause (⌘⇧P)');
});

test('v1.2.0 RecorderEngine: supports normalized click coords, key combo fallback, and WASAPI warning', async () => {
  let inputCb = null;
  let preparedPayload = null;
  const api = {
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getWindowInfo: async () => ({ exists: false }),
    prepareRecordingUI: async (p) => { preparedPayload = p; },
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: false, mode: 'wasapi' }),
    onBubbleGeometry: () => () => {},
    onInputEvent: (cb) => { inputCb = cb; return () => {}; }
  };
  const ctx = {
    window: {},
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    performance: { now: () => 1000 },
    console
  };
  ctx.window = ctx;
  vm.runInNewContext(readRenderer('recorder-engine.js'), ctx);

  const engine = new ctx.RecorderEngine(api);
  engine.state = 'recording';
  engine.clickHighlight = true;
  engine.keystrokeOverlay = true;

  inputCb({ type: 'click', nx: 0.25, ny: 0.75, button: 'left' });
  inputCb({ type: 'key', combo: 'Ctrl+S' });

  assert.equal(engine.clickEffects.length, 1);
  assert.equal(engine.clickEffects[0].nx, 0.25);
  assert.equal(engine.keyEffects.length, 1);
  assert.equal(engine.keyEffects[0].label, 'Ctrl+S');

  const sysRes = await engine.acquireSystemAudio('screen:1');
  assert.equal(sysRes.mode, 'unavailable');
  assert.match(sysRes.notice, /WASAPI loopback/);
  assert.equal(preparedPayload, null);
});

test('v1.2.1 Permissions UI: granted rows disable Request button, missing screen Request probes desktop stream and shows help', async () => {
  const { windowObj, document, getEl } = createDomSandbox();
  document.body = { dataset: {} };
  getEl('permScreenHelpBanner').classList.add('hidden');
  const calls = [];
  let stoppedTracks = 0;
  let currentPerms = {
    screen: { status: 'denied', granted: false, needsRelaunch: false },
    camera: { status: 'granted', granted: true },
    microphone: { status: 'granted', granted: true }
  };

  const api = {
    getBootstrap: async () => ({
      platform: 'darwin',
      version: '1.2.0',
      capabilities: {
        needsPermissionsFlow: true,
        hasMenuBarToggle: true,
        fileManagerLabel: 'Reveal in Finder',
        hardwareEncoderLabel: 'Auto (VideoToolbox)',
        systemAudioHint: 'Uses native macOS system audio capture (or BlackHole if installed).'
      },
      settings: {
        saveFolder: '/tmp/QC',
        defaultQuality: '1080p',
        fps: 30,
        encoderMode: 'auto',
        silenceThresholdSec: 1.5,
        bubbleSize: 'M',
        bubbleCorner: 'bottom-right',
        menuBarIcon: false,
        countdown: false,
        computerAudioDefault: false,
        firstRunCompleted: true,
        hotkeys: {
          startStop: 'CommandOrControl+Shift+R',
          pauseResume: 'CommandOrControl+Shift+P',
          chapterMarker: 'CommandOrControl+Shift+M',
          toggleDraw: 'CommandOrControl+Shift+D'
        },
        lastUsed: { captureMode: 'screen', sourceId: 'screen:1', quality: '1080p' }
      },
      presets: [],
      library: [],
      permissions: currentPerms
    }),
    getPermissionsStatus: async () => currentPerms,
    requestPermission: async (kind) => {
      calls.push(['requestPermission', kind]);
      return currentPerms;
    },
    openPermissionSettings: async (kind) => {
      calls.push(['openPermissionSettings', kind]);
      return true;
    },
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true, mode: 'sck' }),
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }],
    getDesktopSources: async (types) => {
      calls.push(['getDesktopSources', types]);
      return [{ id: 'screen:1:0', name: 'Main Display', display_id: '1' }];
    },
    updateSettings: async (patch) => ({
      saveFolder: '/tmp/QC',
      defaultQuality: '1080p',
      fps: 30,
      encoderMode: 'auto',
      silenceThresholdSec: 1.5,
      bubbleSize: 'M',
      bubbleCorner: 'bottom-right',
      menuBarIcon: false,
      countdown: false,
      computerAudioDefault: false,
      firstRunCompleted: true,
      hotkeys: {
        startStop: 'CommandOrControl+Shift+R',
        pauseResume: 'CommandOrControl+Shift+P',
        chapterMarker: 'CommandOrControl+Shift+M',
        toggleDraw: 'CommandOrControl+Shift+D'
      },
      lastUsed: { captureMode: 'screen', sourceId: 'screen:1', quality: '1080p' },
      ...patch
    }),
    listLibrary: async () => [],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    onProgress: () => () => {},
    onControlCommand: () => () => {},
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  class StubRecorderEngine {
    constructor() { this.state = 'idle'; this.onStateChange = () => {}; this.onElapsed = () => {}; this.onNotice = () => {}; this.onAudioWarning = () => {}; }
  }
  class StubEditor {
    pause() {}
    hasUnsavedEdits() { return false; }
  }

  const ctx = {
    window: windowObj,
    document,
    navigator: {
      mediaDevices: {
        enumerateDevices: async () => [],
        getUserMedia: async (constraints) => {
          calls.push(['getUserMedia', constraints]);
          return {
            getTracks: () => [{ stop: () => { stoppedTracks += 1; } }]
          };
        }
      }
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    URL,
    Blob,
    console
  };
  windowObj.quickcast = api;
  ctx.RecorderEngine = StubRecorderEngine;
  ctx.QuickCastEditor = StubEditor;
  windowObj.RecorderEngine = StubRecorderEngine;
  windowObj.QuickCastEditor = StubEditor;

  vm.runInNewContext(readRenderer('app.js'), ctx);
  await windowObj.dispatchEvent('DOMContentLoaded');

  // Granted camera/mic rows should show disabled "Granted" button, missing screen should show primary "Request"
  assert.equal(getEl('permCameraRequestBtn').disabled, true);
  assert.equal(getEl('permCameraRequestBtn').textContent, 'Granted');
  assert.equal(getEl('permCameraOpenBtn').classList.contains('btn-primary'), false);
  assert.equal(getEl('permScreenRequestBtn').disabled, false);
  assert.equal(getEl('permScreenRequestBtn').textContent, 'Request');
  assert.equal(getEl('permScreenRequestBtn').classList.contains('btn-primary'), true);

  await getEl('permScreenRequestBtn').dispatchEvent('click');

  assert.equal(calls.some((c) => c[0] === 'requestPermission' && c[1] === 'screen'), true);
  assert.equal(calls.some((c) => c[0] === 'getUserMedia' && c[1].video && c[1].video.mandatory.chromeMediaSource === 'desktop'), true);
  assert.equal(stoppedTracks, 1);
  assert.equal(calls.some((c) => c[0] === 'openPermissionSettings' && c[1] === 'screen'), true);
  assert.equal(getEl('permScreenHelpBanner').classList.contains('hidden'), false);
});

test('v1.2.1 Global Hotkeys: captures ev.code cleanly (Option/Shift safe) and cleans up listener when Settings closes', async () => {
  const { windowObj, document, getEl } = createDomSandbox();
  document.body = { dataset: {} };
  const updatedHotkeys = [];
  const hkStartBtn = createMockElement101('button', 'hotkeyStartStopBtn');
  hkStartBtn.dataset.hotkeyAction = 'startStop';
  const hkPauseBtn = createMockElement101('button', 'hotkeyPauseResumeBtn');
  hkPauseBtn.dataset.hotkeyAction = 'pauseResume';

  const origQsa = document.querySelectorAll;
  document.querySelectorAll = (sel) => {
    if (sel === '[data-hotkey-action]') return [hkStartBtn, hkPauseBtn];
    return origQsa(sel);
  };

  const api = {
    getBootstrap: async () => ({
      platform: 'darwin',
      version: '1.2.0',
      capabilities: { needsPermissionsFlow: true, hasMenuBarToggle: true, fileManagerLabel: 'Reveal in Finder', hardwareEncoderLabel: 'Auto (VideoToolbox)', systemAudioHint: '' },
      settings: {
        saveFolder: '/tmp/QC',
        defaultQuality: '1080p',
        fps: 30,
        encoderMode: 'auto',
        silenceThresholdSec: 1.5,
        bubbleSize: 'M',
        bubbleCorner: 'bottom-right',
        menuBarIcon: false,
        countdown: false,
        computerAudioDefault: false,
        firstRunCompleted: true,
        hotkeys: {
          startStop: 'CommandOrControl+Shift+R',
          pauseResume: 'CommandOrControl+Shift+P',
          chapterMarker: 'CommandOrControl+Shift+M',
          toggleDraw: 'CommandOrControl+Shift+D'
        },
        lastUsed: { captureMode: 'screen', sourceId: 'screen:1', quality: '1080p' }
      },
      presets: [],
      library: [],
      permissions: { screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }
    }),
    getPermissionsStatus: async () => ({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }),
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true, mode: 'sck' }),
    getDisplays: async () => [],
    getDesktopSources: async () => [],
    listLibrary: async () => [],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    updateHotkeys: async (hk) => {
      updatedHotkeys.push(hk);
      return { ok: true, hotkeys: hk, conflicts: [] };
    },
    updateSettings: async (patch) => ({ saveFolder: '/tmp/QC', ...patch }),
    onProgress: () => () => {},
    onControlCommand: () => () => {},
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  class StubRecorderEngine {
    constructor() { this.state = 'idle'; this.onStateChange = () => {}; this.onElapsed = () => {}; this.onNotice = () => {}; this.onAudioWarning = () => {}; }
  }
  class StubEditor {
    pause() {}
    hasUnsavedEdits() { return false; }
  }

  const ctx = {
    window: windowObj,
    document,
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    URL,
    Blob,
    console
  };
  windowObj.quickcast = api;
  ctx.RecorderEngine = StubRecorderEngine;
  ctx.QuickCastEditor = StubEditor;
  windowObj.RecorderEngine = StubRecorderEngine;
  windowObj.QuickCastEditor = StubEditor;

  vm.runInNewContext(readRenderer('app.js'), ctx);
  await windowObj.dispatchEvent('DOMContentLoaded');

  // Start capture on Start/Stop, press Option+Shift+R (which produces ev.key='‰' on macOS, ev.code='KeyR')
  await hkStartBtn.dispatchEvent('click');
  assert.equal(hkStartBtn.classList.contains('capturing'), true);

  await windowObj.dispatchEvent({
    type: 'keydown',
    key: '‰',
    code: 'KeyR',
    altKey: true,
    shiftKey: true,
    metaKey: false,
    ctrlKey: false,
    preventDefault: () => {},
    stopPropagation: () => {}
  });
  assert.equal(updatedHotkeys.length, 1);
  assert.equal(updatedHotkeys[0].startStop, 'Shift+Alt+R');
  assert.equal(hkStartBtn.classList.contains('capturing'), false);

  // Start capture on Pause/Resume, then close Settings modal -> should cancel capture and NOT update on subsequent keydown
  await hkPauseBtn.dispatchEvent('click');
  assert.equal(hkPauseBtn.classList.contains('capturing'), true);
  await getEl('setCloseBtn').dispatchEvent('click');
  assert.equal(hkPauseBtn.classList.contains('capturing'), false);

  await windowObj.dispatchEvent({
    type: 'keydown',
    key: 'K',
    code: 'KeyK',
    metaKey: true,
    shiftKey: true,
    altKey: false,
    ctrlKey: false,
    preventDefault: () => {},
    stopPropagation: () => {}
  });
  assert.equal(updatedHotkeys.length, 1);
});

test('v1.2.2 Direct In-App Update UI: Check for updates reveals Download & Update banner, streams progress, supports cancel/retry and release notes', async () => {
  const { windowObj, document, getEl } = createDomSandbox();
  document.body = { dataset: {} };
  getEl('updateBanner').classList.add('hidden');
  getEl('updateProgressWrap').classList.add('hidden');
  getEl('setCancelUpdateBtn').classList.add('hidden');

  let onProgressCb = null;
  let installCalls = [];
  let cancelCalls = 0;
  let externalUrls = [];
  let installMode = 'error';

  const mockUpdateRes = {
    ok: true,
    updateAvailable: true,
    currentVersion: '1.2.2',
    latestVersion: '1.2.3',
    releaseUrl: 'https://github.com/smedikon/QuickCast/releases/tag/v1.2.3',
    canDirectInstall: true,
    asset: {
      name: 'QuickCast-1.2.3-universal.zip',
      downloadUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/QuickCast-1.2.3-universal.zip',
      size: 210 * 1024 * 1024,
      kind: 'mac-zip'
    }
  };

  const api = {
    getBootstrap: async () => ({
      platform: 'darwin',
      version: '1.2.2',
      capabilities: { needsPermissionsFlow: true, hasMenuBarToggle: true, fileManagerLabel: 'Reveal in Finder', hardwareEncoderLabel: 'Auto (VideoToolbox)', systemAudioHint: '' },
      settings: {
        saveFolder: '/tmp/QC',
        defaultQuality: '1080p',
        fps: 30,
        encoderMode: 'auto',
        silenceThresholdSec: 1.5,
        bubbleSize: 'M',
        bubbleCorner: 'bottom-right',
        menuBarIcon: false,
        countdown: false,
        computerAudioDefault: false,
        firstRunCompleted: true,
        hotkeys: {
          startStop: 'CommandOrControl+Shift+R',
          pauseResume: 'CommandOrControl+Shift+P',
          chapterMarker: 'CommandOrControl+Shift+M',
          toggleDraw: 'CommandOrControl+Shift+D'
        },
        lastUsed: { captureMode: 'screen', sourceId: 'screen:1', quality: '1080p' }
      },
      presets: [],
      library: [],
      permissions: { screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }
    }),
    getPermissionsStatus: async () => ({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }),
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true, mode: 'sck' }),
    getDisplays: async () => [],
    getDesktopSources: async () => [],
    listLibrary: async () => [],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    checkForUpdates: async () => mockUpdateRes,
    downloadAndInstallUpdate: async (info) => {
      installCalls.push(info);
      if (onProgressCb) {
        onProgressCb({ stage: 'downloading', pct: 42, message: 'Downloading v1.2.3 (42%)...' });
      }
      if (installMode === 'cancel') {
        await getEl('setCancelUpdateBtn').dispatchEvent('click');
        return { ok: false, cancelled: true, error: 'Update download cancelled.' };
      }
      if (installMode === 'error') {
        return { ok: false, error: 'Network interrupted.' };
      }
      return { ok: true, relaunching: true, version: '1.2.3' };
    },
    cancelUpdateDownload: async () => {
      cancelCalls += 1;
      return { cancelled: true };
    },
    openExternalUrl: async (url) => {
      externalUrls.push(url);
      return { ok: true };
    },
    onUpdateProgress: (cb) => {
      onProgressCb = cb;
      return () => {};
    },
    onProgress: () => () => {},
    onControlCommand: () => () => {},
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  class StubRecorderEngine {
    constructor() { this.state = 'idle'; this.onStateChange = () => {}; this.onElapsed = () => {}; this.onNotice = () => {}; this.onAudioWarning = () => {}; }
  }
  class StubEditor {
    pause() {}
    hasUnsavedEdits() { return false; }
  }

  const ctx = {
    window: windowObj,
    document,
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    URL,
    Blob,
    console
  };
  windowObj.quickcast = api;
  ctx.RecorderEngine = StubRecorderEngine;
  ctx.QuickCastEditor = StubEditor;
  windowObj.RecorderEngine = StubRecorderEngine;
  windowObj.QuickCastEditor = StubEditor;

  vm.runInNewContext(readRenderer('app.js'), ctx);
  await windowObj.dispatchEvent('DOMContentLoaded');

  // Step 1: Check for updates shows banner with Download & Update button
  await getEl('setCheckUpdatesBtn').dispatchEvent('click');
  assert.equal(getEl('updateBanner').classList.contains('hidden'), false);
  assert.match(getEl('updateBannerTitle').textContent, /v1\.2\.3/);
  assert.match(getEl('updateBannerDetail').textContent, /QuickCast-1\.2\.3-universal\.zip/);
  assert.equal(getEl('setInstallUpdateBtn').classList.contains('hidden'), false);

  // Step 2: Release notes opens trusted URL via openExternalUrl
  await getEl('setOpenReleasePageBtn').dispatchEvent('click');
  assert.deepEqual(externalUrls, ['https://github.com/smedikon/QuickCast/releases/tag/v1.2.3']);

  // Step 3: Mid-download cancel resets cancel button disabled state and ignores stale progress events
  installMode = 'cancel';
  await getEl('setInstallUpdateBtn').dispatchEvent('click');
  assert.equal(cancelCalls, 1);
  assert.equal(getEl('setUpdateStatus').textContent, 'Update download cancelled.');
  assert.equal(getEl('setCancelUpdateBtn').disabled, false, 'Cancel button must re-enable after cancel');
  assert.equal(getEl('setCancelUpdateBtn').classList.contains('hidden'), true);
  assert.equal(getEl('updateProgressWrap').classList.contains('hidden'), true);
  // Stale progress event after cancel must be ignored
  onProgressCb({ stage: 'downloading', pct: 80, message: 'Stale progress' });
  assert.equal(getEl('setUpdateStatus').textContent, 'Update download cancelled.');
  assert.equal(getEl('updateProgressWrap').classList.contains('hidden'), true);

  // Step 4: Failed download re-enables button as Retry update and surfaces error
  installMode = 'error';
  await getEl('setInstallUpdateBtn').dispatchEvent('click');
  assert.equal(installCalls.length, 2);
  assert.equal(getEl('updateProgressFill').style.width, '42%');
  assert.equal(getEl('setInstallUpdateBtn').disabled, false);
  assert.equal(getEl('setInstallUpdateBtn').textContent, 'Retry update');
  assert.equal(getEl('setUpdateStatus').textContent, 'Network interrupted.');

  // Step 5: Retry succeeds, hides Cancel button, and enters installing/relaunching state
  installMode = 'ok';
  await getEl('setInstallUpdateBtn').dispatchEvent('click');
  assert.equal(installCalls.length, 3);
  assert.equal(getEl('updateProgressFill').style.width, '100%');
  assert.equal(getEl('setCancelUpdateBtn').classList.contains('hidden'), true);
  assert.match(getEl('setUpdateStatus').textContent, /Installing v1\.2\.3 and relaunching/);
});

test('v1.2.4 Workbench #regionSummaryRow: inline X/Y/W/H inputs, per-display sync, and { displayId, initialRegion }', async () => {
  const appJs = readRenderer('app.js');
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, createMockElement101('div', id));
    return els.get(id);
  };
  let selectRegionArgs = null;
  let updatedSettingsPayloads = [];
  let settingsState = {
    saveFolder: '/tmp/QuickCast',
    fps: 30,
    bubbleSize: 'M',
    bubbleCorner: 'bottom-right',
    hotkeys: { startStop: 'CommandOrControl+Shift+2', pauseResume: 'CommandOrControl+Shift+P', chapterMarker: 'CommandOrControl+Shift+M', toggleDraw: 'CommandOrControl+Shift+D' },
    lastUsed: {
      captureMode: 'region',
      sourceId: 'screen:1:0',
      quality: '1080p',
      regionsByDisplay: {
        '1': { x: 100, y: 80, width: 800, height: 600, displayId: 1 }
      }
    }
  };
  const api = new Proxy({
    getBootstrap: async () => ({
      platform: 'darwin',
      version: '1.2.4',
      capabilities: {},
      settings: settingsState,
      presets: [],
      library: [],
      permissions: { screen: { granted: true }, camera: { granted: true }, microphone: { granted: true } }
    }),
    getPlatformInfo: async () => ({ platform: 'darwin', version: '1.2.4', capabilities: {} }),
    getSettings: async () => settingsState,
    updateSettings: async (patch) => {
      updatedSettingsPayloads.push(patch);
      settingsState = { ...settingsState, lastUsed: { ...settingsState.lastUsed, ...(patch.lastUsed || {}) } };
      return settingsState;
    },
    getPresets: async () => [],
    getPermissions: async () => ({ screen: { granted: true }, camera: { granted: true }, microphone: { granted: true } }),
    getSystemAudioSupport: async () => ({ nativeLoopbackSupported: true, virtualDevices: [] }),
    getDisplays: async () => [{ id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 2 }],
    getDesktopSources: async () => [{ id: 'screen:1:0', name: 'Built-in Display', display_id: '1', thumbnailDataUrl: '' }],
    getLibrary: async () => [],
    listTempSessions: async () => [],
    checkRecoverableRecordings: async () => [],
    selectRegion: async (args) => {
      selectRegionArgs = args;
      return { x: 120, y: 90, width: 640, height: 480, displayId: 1 };
    }
  }, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (String(prop).startsWith('on')) return () => () => {};
      return async () => ({});
    }
  });

  class StubRecorderEngine {
    constructor() { this.state = 'idle'; }
    isRecording() { return false; }
  }
  class StubEditor {
    pause() {}
    hasUnsavedEdits() { return false; }
    confirmDiscardUnsaved() { return true; }
  }

  const winListeners = {};
  const ctx = {
    RecorderEngine: StubRecorderEngine,
    QuickCastEditor: StubEditor,
    window: {
      addEventListener: (ev, cb) => {
        winListeners[ev] = winListeners[ev] || [];
        winListeners[ev].push(cb);
      },
      quickcast: api,
      RecorderEngine: StubRecorderEngine,
      QuickCastEditor: StubEditor
    },
    document: {
      body: createMockElement101('body'),
      documentElement: createMockElement101('html'),
      getElementById: getEl,
      querySelectorAll: () => [],
      addEventListener: () => {},
      createElement: (tag) => createMockElement101(tag)
    },
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout,
    clearTimeout,
    console
  };
  ctx.window.document = ctx.document;
  vm.runInNewContext(appJs, ctx);
  for (const cb of (winListeners.DOMContentLoaded || [])) {
    await cb();
  }

  assert.equal(getEl('regionSummaryRow').classList.contains('hidden'), false);
  assert.equal(getEl('regionXInput').value, '100');
  assert.equal(getEl('regionYInput').value, '80');
  assert.equal(getEl('regionWInput').value, '800');
  assert.equal(getEl('regionHInput').value, '600');

  // Editing width to odd 501 clamps to even 500 and persists to regionsByDisplay['1']
  getEl('regionWInput').value = '501';
  getEl('regionHInput').value = '40';
  await getEl('regionWInput').dispatchEvent('change');
  assert.equal(getEl('regionWInput').value, '500');
  assert.equal(getEl('regionHInput').value, '64');
  const lastPatch = updatedSettingsPayloads[updatedSettingsPayloads.length - 1];
  assert.equal(lastPatch.lastUsed.regionsByDisplay['1'].width, 500);
  assert.equal(lastPatch.lastUsed.regionsByDisplay['1'].height, 64);

  // Clicking Edit on screen passes { displayId, initialRegion }
  await getEl('selectRegionBtn').dispatchEvent('click');
  assert.equal(selectRegionArgs.displayId, '1');
  assert.equal(selectRegionArgs.initialRegion.width, 500);
});

test('v1.2.4 RecorderEngine: DPI-safe even region cropping across Windows 125%/150% and macOS Retina 2x', async () => {
  const engineCode = readRenderer('recorder-engine.js');
  for (const scenario of [
    { name: 'win-125', scaleFactor: 1.25, rawW: 2400, rawH: 1350, region: { x: 100, y: 80, width: 802, height: 402, displayId: 1 } },
    { name: 'win-150', scaleFactor: 1.5, rawW: 2880, rawH: 1620, region: { x: 150, y: 120, width: 642, height: 362, displayId: 1 } },
    { name: 'mac-2x', scaleFactor: 2, rawW: 2880, rawH: 1800, region: { x: 50, y: 40, width: 200, height: 100, displayId: 1 } }
  ]) {
    const createdCanvases = [];
    const engCtx = {
      window: {},
      document: {
        createElement: (tag) => {
          const el = createMockElement101(tag);
          if (tag === 'video') {
            el.videoWidth = scenario.rawW;
            el.videoHeight = scenario.rawH;
          }
          if (tag === 'canvas') createdCanvases.push(el);
          return el;
        }
      },
      navigator: {
        mediaDevices: {
          getUserMedia: async () => ({
            getVideoTracks: () => [{ kind: 'video', readyState: 'live', stop: () => {}, getSettings: () => ({}) }],
            getAudioTracks: () => [],
            getTracks: () => [{ kind: 'video', readyState: 'live', stop: () => {} }]
          })
        }
      },
      MediaRecorder: class {
        static isTypeSupported() { return true; }
        constructor() { this.state = 'inactive'; }
        start() { this.state = 'recording'; }
        stop() { this.state = 'inactive'; }
        addEventListener() {}
      },
      AudioContext: class {
        createMediaStreamDestination() { return { stream: { getAudioTracks: () => [] } }; }
        createOscillator() { return { connect: () => {}, start: () => {} }; }
        createGain() { return { gain: { value: 0 }, connect: () => {} }; }
        close() {}
      },
      performance: { now: () => 0 },
      MediaStream: class {
        constructor(tracks) { this._tracks = tracks || []; }
        getVideoTracks() { return this._tracks; }
        getAudioTracks() { return []; }
      },
      Worker: class { postMessage() {} terminate() {} },
      Blob: class {},
      URL: { createObjectURL: () => 'blob:mock' },
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
      Date,
      Math,
      Uint8Array
    };
    vm.runInNewContext(engineCode, engCtx);
    const engine = new engCtx.window.RecorderEngine({
      getDisplays: async () => [{ id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: scenario.scaleFactor }],
      prepareRecordingUI: async () => {},
      initTempSession: async () => ({ sessionId: `s-${scenario.name}` }),
      setRecordingState: async () => {},
      appendTempChunk: async () => {},
      abortTempSession: async () => {},
      onInputEvent: () => () => {},
      onBubbleGeometry: () => () => {}
    });
    await engine.start({
      captureMode: 'region',
      sourceId: 'screen:1:0',
      displayId: 1,
      region: scenario.region,
      fps: 30,
      quality: '1080p',
      cameraEnabled: false,
      micEnabled: false,
      countdown: false
    });
    assert.ok(engine.cropRect, `${scenario.name}: cropRect must be set`);
    assert.equal(engine.cropRect.sw % 2, 0, `${scenario.name}: cropRect.sw must be even`);
    assert.equal(engine.cropRect.sh % 2, 0, `${scenario.name}: cropRect.sh must be even`);
    assert.ok(engine.cropRect.sx + engine.cropRect.sw <= scenario.rawW, `${scenario.name}: cropRect within videoWidth`);
    assert.ok(engine.cropRect.sy + engine.cropRect.sh <= scenario.rawH, `${scenario.name}: cropRect within videoHeight`);
    const canvas = createdCanvases[0];
    assert.equal(canvas.width % 2, 0, `${scenario.name}: canvas.width must be even`);
    assert.equal(canvas.height % 2, 0, `${scenario.name}: canvas.height must be even`);
  }
});

test('v1.2.4 Editor Crop Frame: mutual exclusivity with Blur, aspect presets, export payload, and beforeunload cleanup', async () => {
  const editorCode = readRenderer('editor.js');
  const els = new Map();
  const getEl = (id) => {
    if (!els.has(id)) els.set(id, createMockElement101('div', id));
    return els.get(id);
  };
  const winListeners = {};
  const aspectButtons = ['original', '16:9', '4:3', '1:1'].map((aspect) => {
    const btn = createMockElement101('button');
    btn.dataset = { cropAspect: aspect };
    return btn;
  });
  getEl('cropAspectSeg').querySelectorAll = () => aspectButtons;

  let exportedMp4Payload = null;
  let exportedGifPayload = null;
  const api = {
    probeVideo: async () => ({ durationSec: 10, width: 1920, height: 1080, chapters: [] }),
    getWaveform: async () => ({ peaks: [] }),
    onProgress: () => {},
    exportEdited: async (payload) => {
      exportedMp4Payload = payload;
      return { entry: { filePath: '/tmp/out.mp4', fileName: 'out.mp4', sizeBytes: 1024 * 1024, durationSec: 10 } };
    },
    exportGif: async (payload) => {
      exportedGifPayload = payload;
      return { outputPath: '/tmp/out.gif', sizeBytes: 102400, durationSec: 5 };
    }
  };
  const ctx = {
    window: {
      addEventListener: (ev, cb) => {
        winListeners[ev] = winListeners[ev] || [];
        winListeners[ev].push(cb);
      }
    },
    document: {
      getElementById: getEl,
      documentElement: createMockElement101('html'),
      createElement: (tag) => createMockElement101(tag)
    },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Math,
    Date,
    Number,
    Array,
    Boolean
  };
  ctx.window.document = ctx.document;
  vm.runInNewContext(readRenderer('timeline-selection.js'), ctx);
  vm.runInNewContext(editorCode, ctx);

  const editor = new ctx.window.QuickCastEditor(api, () => {}, () => {});
  await editor.loadRecording({ id: 'rec1', filePath: '/tmp/in.mp4', fileName: 'in.mp4', durationSec: 10, width: 1920, height: 1080, sizeBytes: 2048 });
  assert.equal(editor.hasUnsavedEdits(), false);

  // Enter crop mode and apply 1:1 aspect preset
  await getEl('edToggleCropBtn').dispatchEvent('click');
  assert.equal(editor.isCropping, true);
  await getEl('cropAspectSeg').dispatchEvent({ type: 'click', target: { closest: () => aspectButtons[3] } });
  assert.ok(editor.getExportCrop(), '1:1 crop on 16:9 video must produce non-null normalized crop');
  assert.equal(editor.hasUnsavedEdits(), true);
  assert.match(getEl('edCropReadout').textContent, /720×720/);

  // Mutual exclusivity: entering blur-draw exits crop mode, and vice versa
  await getEl('edToggleDrawBlurBtn').dispatchEvent('click');
  assert.equal(editor.isDrawingBlur, true);
  assert.equal(editor.isCropping, false);
  await getEl('edToggleCropBtn').dispatchEvent('click');
  assert.equal(editor.isCropping, true);
  assert.equal(editor.isDrawingBlur, false);

  // Export MP4 & GIF include crop
  await getEl('edExportSharePointBtn').dispatchEvent('click');
  assert.ok(exportedMp4Payload.crop, 'exportEdited must receive crop');
  await getEl('edExportGifBtn').dispatchEvent('click');
  assert.ok(exportedGifPayload.crop, 'exportGif must receive crop');

  // Reset crop clears crop and unsaved state
  await getEl('edResetCropBtn').dispatchEvent('click');
  assert.equal(editor.getExportCrop(), null);
  assert.equal(editor.hasUnsavedEdits(), false);

  // beforeunload releases video handle (pause + removeAttribute('src') + load)
  let pausedCalled = false;
  let removedSrc = false;
  let loadCalled = false;
  const vid = getEl('editorVideo');
  vid.pause = () => { pausedCalled = true; };
  vid.removeAttribute = (k) => { if (k === 'src') removedSrc = true; };
  vid.load = () => { loadCalled = true; };
  assert.ok(winListeners.beforeunload && winListeners.beforeunload.length > 0, 'beforeunload listener must be registered');
  winListeners.beforeunload.forEach((cb) => cb());
  assert.equal(pausedCalled, true);
  assert.equal(removedSrc, true);
  assert.equal(loadCalled, true);
});

test('v2.0.0 Permissions modal gating & Reset & Re-request flow across darwin and win32', async () => {
  async function bootPermissionsScenario({ platform, firstRunCompleted, permissions }) {
    const { windowObj, document, getEl } = createDomSandbox();
    document.body = { dataset: {} };
    getEl('permissionsModal').classList.add('hidden');
    getEl('permWarningBanner').classList.add('hidden');
    getEl('permScreenHelpBanner').classList.add('hidden');
    getEl('permScreenResetBtn').classList.add('hidden');

    let resetCalls = 0;
    let openSettingsCalls = 0;
    const isWin = platform === 'win32';
    const api = {
      getBootstrap: async () => ({
        platform,
        version: '2.0.0',
        capabilities: {
          needsPermissionsFlow: !isWin,
          hasMenuBarToggle: !isWin,
          fileManagerLabel: isWin ? 'Open folder' : 'Reveal in Finder',
          hardwareEncoderLabel: isWin ? 'Auto (GPU if available)' : 'Auto (VideoToolbox)',
          systemAudioHint: ''
        },
        settings: {
          saveFolder: '/tmp/QC',
          defaultQuality: '1080p',
          fps: 30,
          encoderMode: 'auto',
          silenceThresholdSec: 1.5,
          bubbleSize: 'M',
          bubbleCorner: 'bottom-right',
          menuBarIcon: false,
          countdown: false,
          computerAudioDefault: false,
          firstRunCompleted,
          hotkeys: {
            startStop: 'CommandOrControl+Shift+R',
            pauseResume: 'CommandOrControl+Shift+P',
            chapterMarker: 'CommandOrControl+Shift+M',
            toggleDraw: 'CommandOrControl+Shift+D'
          },
          lastUsed: { captureMode: 'screen', sourceId: 'screen:1', quality: '1080p' }
        },
        presets: [],
        library: [],
        permissions
      }),
      getPermissionsStatus: async () => permissions,
      resetScreenPermission: async () => {
        resetCalls += 1;
        return permissions;
      },
      openPermissionSettings: async () => {
        openSettingsCalls += 1;
        return true;
      },
      checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true, mode: isWin ? 'wasapi' : 'sck' }),
      getDisplays: async () => [],
      getDesktopSources: async () => [],
      updateSettings: async (p) => ({ saveFolder: '/tmp/QC', ...p }),
      listLibrary: async () => [],
      checkRecoverableRecordings: async () => [],
      setRecordingState: async () => {},
      onProgress: () => () => {},
      onControlCommand: () => () => {},
      onOpenSettings: () => () => {},
      onOpenPermissions: () => () => {}
    };

    class StubRecorderEngine {
      constructor() { this.state = 'idle'; this.onStateChange = () => {}; this.onElapsed = () => {}; this.onNotice = () => {}; this.onAudioWarning = () => {}; }
    }
    class StubEditor {
      pause() {}
      hasUnsavedEdits() { return false; }
    }

    const ctx = {
      window: windowObj,
      document,
      navigator: { mediaDevices: { enumerateDevices: async () => [] } },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      Date,
      Math,
      URL,
      Blob,
      console
    };
    windowObj.quickcast = api;
    ctx.RecorderEngine = StubRecorderEngine;
    ctx.QuickCastEditor = StubEditor;
    windowObj.RecorderEngine = StubRecorderEngine;
    windowObj.QuickCastEditor = StubEditor;

    vm.runInNewContext(readRenderer('app.js'), ctx);
    await windowObj.dispatchEvent('DOMContentLoaded');
    return { getEl, getResetCalls: () => resetCalls, getOpenSettingsCalls: () => openSettingsCalls };
  }

  // 1. After first run on macOS, if Screen Recording is granted (even if optional Camera/Mic missing), modal stays hidden
  const macScreenOk = await bootPermissionsScenario({
    platform: 'darwin',
    firstRunCompleted: true,
    permissions: {
      screen: { status: 'granted', granted: true, needsRelaunch: false },
      camera: { status: 'denied', granted: false },
      microphone: { status: 'denied', granted: false }
    }
  });
  assert.equal(macScreenOk.getEl('permissionsModal').classList.contains('hidden'), true);
  assert.equal(macScreenOk.getEl('permScreenResetBtn').classList.contains('hidden'), true);

  // 2. On Windows, permissions modal never opens even on first run
  const winFirstRun = await bootPermissionsScenario({
    platform: 'win32',
    firstRunCompleted: false,
    permissions: {
      screen: { status: 'granted', granted: true, needsRelaunch: false },
      camera: { status: 'granted', granted: true },
      microphone: { status: 'granted', granted: true }
    }
  });
  assert.equal(winFirstRun.getEl('permissionsModal').classList.contains('hidden'), true);

  // 3. On macOS with Screen Recording missing, Reset & Re-request is visible and calls resetScreenPermission + opens Settings
  const macScreenMissing = await bootPermissionsScenario({
    platform: 'darwin',
    firstRunCompleted: true,
    permissions: {
      screen: { status: 'denied', granted: false, needsRelaunch: false },
      camera: { status: 'granted', granted: true },
      microphone: { status: 'granted', granted: true }
    }
  });
  assert.equal(macScreenMissing.getEl('permissionsModal').classList.contains('hidden'), false);
  assert.equal(macScreenMissing.getEl('permScreenResetBtn').classList.contains('hidden'), false);
  await macScreenMissing.getEl('permScreenResetBtn').dispatchEvent('click');
  assert.equal(macScreenMissing.getResetCalls(), 1);
  assert.equal(macScreenMissing.getOpenSettingsCalls(), 1);
  assert.equal(macScreenMissing.getEl('permScreenHelpBanner').classList.contains('hidden'), false);
});

test('BUG regression: RecorderEngine + win32.getWindowInfo keeps app-window recording alive across polls on primary and secondary displays', async () => {
  const win32 = require('../../src/main/platform/win32');

  async function runWindowRecordingCheck(displays, displayId) {
    const recDom = createDomSandbox();
    const intervals = [];
    const cleared = new Set();
    let nextTimerId = 1;
    let lastGetSourcesOpts = null;
    let autoStopCalls = 0;

    const fakeTrack = { kind: 'video', readyState: 'live', stop: () => {}, onended: null };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getVideoTracks: () => [fakeTrack],
      getAudioTracks: () => []
    };

    const api = {
      onInputEvent: () => () => {},
      onBubbleGeometry: () => () => {},
      getDisplays: async () => displays,
      getWindowInfo: (id) => win32.getWindowInfo(id, {
        desktopCapturer: {
          async getSources(opts) {
            lastGetSourcesOpts = opts;
            return [{ id: 'window:197524:0', name: 'Notepad — Untitled' }];
          }
        }
      }),
      prepareRecordingUI: async () => {},
      initTempSession: async () => ({ sessionId: 's-win' }),
      appendTempChunk: async () => {},
      finalizeTempSession: async () => ({ id: 'rec-win', fileName: 'out.mp4', filePath: '/tmp/out.mp4', durationSec: 3, sizeBytes: 100, width: 1280, height: 720 }),
      setRecordingState: () => {},
      updateBubbleConfig: async () => {},
      setBubbleStreamActive: async () => {}
    };

    class FakeWorker { postMessage() {} terminate() {} }
    class FakeAudioContext {
      createMediaStreamDestination() { return { stream: { getAudioTracks: () => [] } }; }
      createOscillator() { return { connect: () => {}, start: () => {} }; }
      createGain() { return { gain: { value: 0 }, connect: () => {} }; }
      close() { return Promise.resolve(); }
    }
    class FakeMediaRecorder {
      constructor() { this.state = 'inactive'; }
      static isTypeSupported() { return true; }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
    }

    vm.runInNewContext(readRenderer('recorder-engine.js'), {
      window: recDom.windowObj,
      document: recDom.document,
      navigator: {
        mediaDevices: {
          getUserMedia: async () => fakeStream,
          enumerateDevices: async () => []
        }
      },
      Worker: FakeWorker,
      AudioContext: FakeAudioContext,
      MediaRecorder: FakeMediaRecorder,
      MediaStream: class { constructor(t) { this.tracks = t || []; } getAudioTracks() { return []; } },
      performance: { now: () => 1000 },
      setInterval: (fn, ms) => {
        const id = nextTimerId++;
        intervals.push({ id, fn, ms });
        return id;
      },
      clearInterval: (id) => { cleared.add(id); },
      console
    });

    const engine = new recDom.windowObj.RecorderEngine(api);
    engine.onAutoStop = () => { autoStopCalls += 1; };

    await engine.start({
      captureMode: 'window',
      sourceId: 'window:197524:0',
      sourceName: 'Notepad — Untitled',
      displayId,
      cameraEnabled: false,
      micEnabled: false,
      computerAudio: false,
      countdown: false
    });

    const pollTimer = intervals.find((t) => t.ms === 900);
    assert.ok(pollTimer, 'Expected 900ms windowPollInterval to be registered');

    for (let i = 0; i < 3; i += 1) {
      await pollTimer.fn();
    }

    assert.equal(autoStopCalls, 0, 'Window recording must not auto-stop when window still exists');
    assert.equal(engine.state, 'recording');
    assert.deepEqual(lastGetSourcesOpts.thumbnailSize, { width: 0, height: 0 });

    await engine.stop();
    assert.equal(cleared.has(pollTimer.id), true);
  }

  await runWindowRecordingCheck(
    [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }],
    '1'
  );
  await runWindowRecordingCheck(
    [
      { id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
      { id: '2', isPrimary: false, bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }
    ],
    '2'
  );
});

test('BUG regression: RecorderEngine window poll ignores uncertain misses and requires 2 consecutive authoritative misses', async () => {
  const recDom = createDomSandbox();
  const intervals = [];
  let nextTimerId = 1;
  let pollResponses = [];
  let autoStopCalls = 0;
  const notices = [];
  let resolveSlowPoll = null;

  const fakeTrack = { kind: 'video', readyState: 'live', stop: () => {}, onended: null };
  const fakeStream = {
    getTracks: () => [fakeTrack],
    getVideoTracks: () => [fakeTrack],
    getAudioTracks: () => []
  };

  const api = {
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {},
    getDisplays: async () => [{ id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }],
    getWindowInfo: async () => {
      const next = pollResponses.shift();
      if (typeof next === 'function') return next();
      return next;
    },
    prepareRecordingUI: async () => {},
    initTempSession: async () => ({ sessionId: 's-hyst' }),
    appendTempChunk: async () => {},
    finalizeTempSession: async () => ({ id: 'rec-hyst', fileName: 'out.mp4', filePath: '/tmp/out.mp4', durationSec: 3, sizeBytes: 100, width: 1280, height: 720 }),
    setRecordingState: () => {},
    updateBubbleConfig: async () => {},
    setBubbleStreamActive: async () => {}
  };

  class FakeWorker { postMessage() {} terminate() {} }
  class FakeAudioContext {
    createMediaStreamDestination() { return { stream: { getAudioTracks: () => [] } }; }
    createOscillator() { return { connect: () => {}, start: () => {} }; }
    createGain() { return { gain: { value: 0 }, connect: () => {} }; }
    close() { return Promise.resolve(); }
  }
  class FakeMediaRecorder {
    constructor() { this.state = 'inactive'; }
    static isTypeSupported() { return true; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
  }

  vm.runInNewContext(readRenderer('recorder-engine.js'), {
    window: recDom.windowObj,
    document: recDom.document,
    navigator: {
      mediaDevices: {
        getUserMedia: async () => fakeStream,
        enumerateDevices: async () => []
      }
    },
    Worker: FakeWorker,
    AudioContext: FakeAudioContext,
    MediaRecorder: FakeMediaRecorder,
    MediaStream: class { constructor(t) { this.tracks = t || []; } getAudioTracks() { return []; } },
    performance: { now: () => 1000 },
    setInterval: (fn, ms) => {
      const id = nextTimerId++;
      intervals.push({ id, fn, ms });
      return id;
    },
    clearInterval: () => {},
    console
  });

  const engine = new recDom.windowObj.RecorderEngine(api);
  engine.onNotice = (msg) => notices.push(msg);
  engine.onAutoStop = async () => {
    autoStopCalls += 1;
    await engine.stop();
  };

  pollResponses = [
    { exists: true, title: 'Notepad' }, // initial getWindowInfo in start()
    { exists: false, uncertain: true },
    { exists: false, uncertain: true },
    { exists: false, uncertain: false },
    { exists: true, title: 'Notepad' },
    () => new Promise((r) => { resolveSlowPoll = r; }),
    { exists: false, uncertain: false },
    { exists: false, uncertain: false }
  ];

  await engine.start({
    captureMode: 'window',
    sourceId: 'window:197524:0',
    sourceName: 'Notepad',
    displayId: '1',
    cameraEnabled: false,
    micEnabled: false,
    computerAudio: false,
    countdown: false
  });

  const pollTimer = intervals.find((t) => t.ms === 900);
  assert.ok(pollTimer);

  // 1. Uncertain misses (e.g., minimized window) must NOT trigger auto-stop
  await pollTimer.fn();
  await pollTimer.fn();
  assert.equal(autoStopCalls, 0);

  // 2. Single authoritative miss followed by exists: true resets counter
  await pollTimer.fn();
  assert.equal(autoStopCalls, 0);
  await pollTimer.fn();
  assert.equal(autoStopCalls, 0);

  // 3. Overlapping poll while in-flight is ignored
  const slowPromise = pollTimer.fn();
  await pollTimer.fn();
  resolveSlowPoll({ exists: true, title: 'Notepad' });
  await slowPromise;
  assert.equal(autoStopCalls, 0);

  // 4. Two consecutive authoritative misses DO trigger auto-stop
  await pollTimer.fn();
  assert.equal(autoStopCalls, 0);
  await pollTimer.fn();
  assert.equal(autoStopCalls, 1);
  assert.equal(notices.includes('Recorded window closed — saving captured video.'), true);
});

test('E1 integration: RecorderEngine composites spanning region across negative-origin 1x and primary 1.5x displays', async () => {
  const geom = require(path.join(ROOT, 'src', 'shared', 'region-geometry.js'));
  const recDom = createDomSandbox();
  const createdCanvases = [];
  const drawCalls = [];
  const stoppedTracks = [];
  const acquiredDesktopIds = [];
  let displayMediaCalls = 0;

  const origCreate = recDom.document.createElement.bind(recDom.document);
  recDom.document.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      el.getContext = () => ({
        fillRect: () => {},
        drawImage: (...args) => drawCalls.push(args),
        save: () => {},
        restore: () => {},
        beginPath: () => {},
        arc: () => {},
        clip: () => {},
        stroke: () => {},
        fill: () => {},
        translate: () => {},
        scale: () => {},
        measureText: () => ({ width: 40 }),
        fillText: () => {},
        moveTo: () => {},
        arcTo: () => {},
        closePath: () => {},
        fillStyle: '',
        strokeStyle: ''
      });
      createdCanvases.push(el);
    }
    if (tag === 'video') {
      Object.defineProperty(el, 'srcObject', {
        set(stream) {
          this._srcObject = stream;
          const sid = stream && stream._sourceId;
          if (sid === 'screen:left:0') {
            this.videoWidth = 1920;
            this.videoHeight = 1080;
          } else {
            this.videoWidth = 2880;
            this.videoHeight = 1620;
          }
        },
        get() { return this._srcObject; }
      });
    }
    return el;
  };

  const makeStream = (sourceId, withAudio = false) => {
    const vTrack = { kind: 'video', readyState: 'live', stop: () => stoppedTracks.push(`v:${sourceId}`), onended: null };
    const aTrack = { kind: 'audio', readyState: 'live', stop: () => stoppedTracks.push(`a:${sourceId}`) };
    return {
      _sourceId: sourceId,
      getTracks: () => (withAudio ? [vTrack, aTrack] : [vTrack]),
      getVideoTracks: () => [vTrack],
      getAudioTracks: () => (withAudio ? [aTrack] : [])
    };
  };

  const api = {
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {},
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true, mode: 'wasapi' }),
    getDisplays: async () => [
      { id: 'left', isPrimary: false, bounds: { x: -1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
      { id: 'primary', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }
    ],
    getDesktopSources: async () => [
      { id: 'screen:left:0', display_id: 'left', name: 'Left' },
      { id: 'screen:primary:0', display_id: 'primary', name: 'Primary' }
    ],
    prepareRecordingUI: async () => {},
    initTempSession: async () => ({ sessionId: 's-span' }),
    appendTempChunk: async () => {},
    finalizeTempSession: async () => ({ id: 'rec-span', fileName: 'out.mp4', filePath: '/tmp/out.mp4', durationSec: 2, sizeBytes: 100, width: 1200, height: 600 }),
    setRecordingState: () => {},
    updateBubbleConfig: async () => {},
    setBubbleStreamActive: async () => {}
  };

  class FakeWorker { postMessage() {} terminate() {} }
  class FakeAudioContext {
    createMediaStreamDestination() { return { stream: { getAudioTracks: () => [] } }; }
    createOscillator() { return { connect: () => {}, start: () => {} }; }
    createGain() { return { gain: { value: 0 }, connect: () => {} }; }
    createMediaStreamSource() { return { connect: () => {} }; }
    close() { return Promise.resolve(); }
  }
  class FakeMediaRecorder {
    constructor() { this.state = 'inactive'; }
    static isTypeSupported() { return true; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
  }

  recDom.windowObj.QuickCastRegionGeometry = geom;
  vm.runInNewContext(readRenderer('recorder-engine.js'), {
    window: recDom.windowObj,
    QuickCastRegionGeometry: geom,
    document: recDom.document,
    navigator: {
      mediaDevices: {
        getDisplayMedia: async () => {
          displayMediaCalls += 1;
          return makeStream('screen:primary:0', true);
        },
        getUserMedia: async (c) => {
          const sid = c.video && c.video.mandatory && c.video.mandatory.chromeMediaSourceId;
          acquiredDesktopIds.push(sid);
          return makeStream(sid, false);
        },
        enumerateDevices: async () => []
      }
    },
    Worker: FakeWorker,
    AudioContext: FakeAudioContext,
    MediaRecorder: FakeMediaRecorder,
    MediaStream: class { constructor(t) { this.tracks = t || []; } getAudioTracks() { return []; } },
    performance: { now: () => 1000 },
    setInterval: () => 1,
    clearInterval: () => {},
    console
  });

  const engine = new recDom.windowObj.RecorderEngine(api);
  // Region spans [-400..600] (400px on left@1x, 600px on primary@1.5x -> anchor is primary)
  await engine.start({
    captureMode: 'region',
    sourceId: 'screen:left:0',
    displayId: 'left',
    region: { x: -400, y: 100, width: 1000, height: 600 },
    computerAudio: true,
    cameraEnabled: false,
    micEnabled: false,
    countdown: false
  });

  assert.equal(displayMediaCalls, 1, 'System audio must be acquired once on anchor display');
  assert.deepEqual(acquiredDesktopIds, ['screen:left:0'], 'Secondary slice must be acquired via video-only desktop stream');
  assert.equal(engine.regionSliceEntries.length, 2);

  const canvas = createdCanvases[0];
  assert.equal(canvas.width % 2, 0);
  assert.equal(canvas.height % 2, 0);
  assert.equal(drawCalls.length, 2, 'Both display slices must be drawn in initial composite frame');

  // Left slice crop: x=1520, y=100, w=400, h=600 at 1x
  assert.deepEqual(drawCalls[0].slice(1, 5), [1520, 100, 400, 600]);
  // Primary slice crop: x=0, y=150, w=900, h=900 at 1.5x
  assert.deepEqual(drawCalls[1].slice(1, 5), [0, 150, 900, 900]);
  // Zero seam gap on destination canvas
  assert.equal(drawCalls[0][5] + drawCalls[0][7], drawCalls[1][5]);
  assert.equal(drawCalls[1][5] + drawCalls[1][7], canvas.width);

  await engine.stop();
  assert.ok(stoppedTracks.includes('v:screen:left:0'));
  assert.ok(stoppedTracks.includes('v:screen:primary:0'));
});

test('E3 Interactive Timeline: mouse drag selection, multi-section, handle drag, delete, shortcuts, and workflow equivalence', async () => {
  const indexHtml = readRenderer('index.html');
  assert.match(indexHtml, /<script src="timeline-selection\.js"><\/script>\s*<script src="editor\.js"><\/script>/);
  for (const id of ['timelineSectionsLayer', 'timelineDraftBand', 'sectionsList', 'timelineHelpHint']) {
    assert.match(indexHtml, new RegExp(`id="${id}"`), `index.html must contain #${id}`);
  }

  const plain = (v) => JSON.parse(JSON.stringify(v));
  const intervals = (ed) => plain(ed.sections.map((s) => [s.start, s.end]));

  function bootEditor(durationSec = 20) {
    const { document, windowObj, getEl } = createDomSandbox();
    const toasts = [];
    let exportedPayload = null;
    const api = {
      probeVideo: async () => ({ durationSec, width: 1280, height: 720, chapters: [] }),
      getWaveform: async () => ({ peaks: [] }),
      onProgress: () => () => {},
      exportEdited: async (payload) => {
        exportedPayload = payload;
        return {
          entry: { filePath: '/tmp/joined.mp4', fileName: 'joined.mp4', sizeBytes: 2048, durationSec: 10 }
        };
      }
    };
    const ctx = {
      window: windowObj,
      document,
      getComputedStyle: windowObj.getComputedStyle,
      Math,
      Date,
      Number,
      Array,
      Boolean,
      Map,
      console
    };
    vm.runInNewContext(readRenderer('timeline-selection.js'), ctx);
    vm.runInNewContext(readRenderer('editor.js'), ctx);

    const editor = new windowObj.QuickCastEditor(api, (msg) => toasts.push(msg), () => {});
    getEl('editorView').classList.remove('hidden');
    return { editor, document, windowObj, getEl, toasts, getExported: () => exportedPayload };
  }

  // 1. Mouse drag-select on pristine clip -> multi-section -> scrub inside -> handle drag -> delete
  const m = bootEditor(20);
  await m.editor.loadRecording({
    id: 'rec-e3-mouse',
    fileName: 'clip.mp4',
    filePath: '/tmp/clip.mp4',
    durationSec: 20,
    sizeBytes: 1024,
    width: 1280,
    height: 720
  });
  assert.equal(m.editor.sections.length, 1);
  assert.equal(m.editor.selectionState.isPristineFullClip, true);

  const track = m.getEl('timelineTrack');
  // Track width is 800px -> 40px per second on a 20s clip
  // Drag [4s, 10s] -> clientX 160 -> 400
  await track.dispatchEvent({ type: 'mousedown', clientX: 160 });
  await m.windowObj.dispatchEvent({ type: 'mousemove', clientX: 400 });
  assert.equal(m.getEl('timelineDraftBand').classList.contains('hidden'), false);
  await m.windowObj.dispatchEvent({ type: 'mouseup', clientX: 400 });
  assert.deepEqual(intervals(m.editor), [[4, 10]]);
  assert.equal(m.editor.hasUnsavedEdits(), true);

  // Drag on unselected region [14s, 18s] -> clientX 560 -> 720 adds second section
  await track.dispatchEvent({ type: 'mousedown', clientX: 560 });
  await m.windowObj.dispatchEvent({ type: 'mousemove', clientX: 720 });
  await m.windowObj.dispatchEvent({ type: 'mouseup', clientX: 720 });
  assert.deepEqual(intervals(m.editor), [[4, 10], [14, 18]]);
  assert.equal(m.getEl('edKeptDisplay').textContent, 'Kept: 10.0s');

  // Click without drag (< 4px) inside first section [4, 10] seeks & selects it
  await track.dispatchEvent({ type: 'mousedown', clientX: 240 }); // 6s
  await m.windowObj.dispatchEvent({ type: 'mouseup', clientX: 241 });
  assert.equal(m.editor.video.currentTime, 6);
  assert.equal(m.editor.activeSectionId, m.editor.sections[0].id);

  // Drag inside existing section without Shift scrubs playhead rather than creating a new section
  await track.dispatchEvent({ type: 'mousedown', clientX: 240 });
  await m.windowObj.dispatchEvent({ type: 'mousemove', clientX: 320 }); // 8s
  await m.windowObj.dispatchEvent({ type: 'mouseup', clientX: 320 });
  assert.equal(m.editor.video.currentTime, 8);
  assert.equal(m.editor.sections.length, 2);

  // Shift+drag starting inside an existing section [4, 10] starts a selection drag and merges/extends it
  await track.dispatchEvent({ type: 'mousedown', clientX: 360, shiftKey: true }); // 9s
  await m.windowObj.dispatchEvent({ type: 'mousemove', clientX: 480 }); // 12s
  await m.windowObj.dispatchEvent({ type: 'mouseup', clientX: 480 });
  assert.deepEqual(intervals(m.editor), [[4, 12], [14, 18]]);
  // Undo Shift+drag to restore [[4, 10], [14, 18]]
  await m.getEl('edUndoCutBtn').click();
  assert.deepEqual(intervals(m.editor), [[4, 10], [14, 18]]);

  // Drag #trimStartHandle to 2s (clientX 80)
  await m.getEl('trimStartHandle').dispatchEvent({ type: 'mousedown', clientX: 160 });
  await m.windowObj.dispatchEvent({ type: 'mousemove', clientX: 80 });
  await m.windowObj.dispatchEvent({ type: 'mouseup', clientX: 80 });
  assert.deepEqual(intervals(m.editor), [[2, 10], [14, 18]]);

  // Playback timeupdate skips gap [10, 14] and pauses at 18
  m.editor.video.paused = false;
  m.editor.video.currentTime = 10.5;
  await m.editor.video.dispatchEvent('timeupdate');
  assert.equal(m.editor.video.currentTime, 14);
  m.editor.video.currentTime = 18.0;
  await m.editor.video.dispatchEvent('timeupdate');
  assert.equal(m.editor.video.paused, true);
  assert.equal(m.editor.video.currentTime, 2);

  // Keyboard shortcuts: ] switches to second section, I sets start, O sets end, Delete removes it, Delete last restores full clip
  await m.windowObj.dispatchEvent({ type: 'keydown', key: ']', target: m.document.documentElement });
  assert.equal(m.editor.activeSectionId, m.editor.sections[1].id);
  assert.equal(m.editor.video.currentTime, 14);

  m.editor.video.currentTime = 15;
  await m.windowObj.dispatchEvent({ type: 'keydown', key: 'i', target: m.document.documentElement });
  assert.deepEqual(intervals(m.editor), [[2, 10], [15, 18]]);

  await m.windowObj.dispatchEvent({ type: 'keydown', key: 'Delete', target: m.document.documentElement });
  assert.deepEqual(intervals(m.editor), [[2, 10]]);

  await m.windowObj.dispatchEvent({ type: 'keydown', key: 'Delete', target: m.document.documentElement });
  assert.deepEqual(intervals(m.editor), [[0, 20]]);
  assert.ok(m.toasts.some((t) => /full clip restored/i.test(t)));

  // 2. Workflow Equivalence: mouse drags [4, 10] + [14, 18] vs Trim inputs [4, 18] + Set In/Out + Cut selection [10, 14]
  const mouseEq = bootEditor(20);
  await mouseEq.editor.loadRecording({ id: 'eq1', fileName: 'eq.mp4', filePath: '/tmp/eq.mp4', durationSec: 20 });
  await mouseEq.getEl('timelineTrack').dispatchEvent({ type: 'mousedown', clientX: 160 });
  await mouseEq.windowObj.dispatchEvent({ type: 'mousemove', clientX: 400 });
  await mouseEq.windowObj.dispatchEvent({ type: 'mouseup', clientX: 400 });
  await mouseEq.getEl('timelineTrack').dispatchEvent({ type: 'mousedown', clientX: 560 });
  await mouseEq.windowObj.dispatchEvent({ type: 'mousemove', clientX: 720 });
  await mouseEq.windowObj.dispatchEvent({ type: 'mouseup', clientX: 720 });
  await mouseEq.getEl('edExportSharePointBtn').click();

  const legacyEq = bootEditor(20);
  const origCreateEl = legacyEq.document.createElement.bind(legacyEq.document);
  legacyEq.document.createElement = (tag) => {
    const el = origCreateEl(tag);
    el.focus = () => {
      legacyEq.document.activeElement = el;
    };
    return el;
  };
  await legacyEq.editor.loadRecording({ id: 'eq2', fileName: 'eq.mp4', filePath: '/tmp/eq.mp4', durationSec: 20 });
  legacyEq.getEl('trimStartInput').value = '4';
  await legacyEq.getEl('trimStartInput').dispatchEvent('change');
  legacyEq.getEl('trimEndInput').value = '18';
  await legacyEq.getEl('trimEndInput').dispatchEvent('change');
  legacyEq.editor.video.currentTime = 10;
  await legacyEq.getEl('setCutStartBtn').click();
  legacyEq.editor.video.currentTime = 14;
  await legacyEq.getEl('setCutEndBtn').click();
  await legacyEq.getEl('edAddCutBtn').click();
  await legacyEq.getEl('edExportSharePointBtn').click();

  assert.deepEqual(
    plain(mouseEq.editor.sections.map((s) => ({ start: s.start, end: s.end }))),
    plain(legacyEq.editor.sections.map((s) => ({ start: s.start, end: s.end })))
  );
  assert.equal(mouseEq.editor.trimStart, legacyEq.editor.trimStart);
  assert.equal(mouseEq.editor.trimEnd, legacyEq.editor.trimEnd);
  assert.deepEqual(plain(mouseEq.editor.cuts), plain(legacyEq.editor.cuts));
  assert.deepEqual(plain(mouseEq.getExported().keptIntervals), [
    { start: 4, end: 10 },
    { start: 14, end: 18 }
  ]);
  assert.deepEqual(plain(mouseEq.getExported().keptIntervals), plain(legacyEq.getExported().keptIntervals));

  // Undo last cut restores [4, 18]
  await legacyEq.getEl('edUndoCutBtn').click();
  assert.deepEqual(intervals(legacyEq.editor), [[4, 18]]);

  // 3. Modifier shortcuts (Cmd+I / Ctrl+Backspace) do not mutate sections, narrow (< 0.2s) cuts can be removed,
  //    and nudging an interior section handle preserves focus across consecutive arrows.
  legacyEq.editor.video.currentTime = 8;
  await legacyEq.windowObj.dispatchEvent({ type: 'keydown', key: 'i', metaKey: true, target: legacyEq.document.documentElement });
  await legacyEq.windowObj.dispatchEvent({ type: 'keydown', key: 'Backspace', ctrlKey: true, target: legacyEq.document.documentElement });
  assert.deepEqual(intervals(legacyEq.editor), [[4, 18]]);

  // Add a 0.3s cut [10.0, 10.3], then nudge the interior handle left twice to create a narrow 0.1s cut [10.0, 10.1]
  // while verifying focus is preserved across consecutive arrow nudges, then remove the narrow cut via #cutsList.
  legacyEq.getEl('cutStartInput').value = '10.0';
  legacyEq.getEl('cutEndInput').value = '10.3';
  await legacyEq.getEl('edAddCutBtn').click();
  assert.deepEqual(intervals(legacyEq.editor), [[4, 10], [10.3, 18]]);

  const interiorStartHandle = legacyEq.getEl('timelineSectionsLayer').children.find(
    (c) => c.dataset && c.dataset.sectionEdge === 'start'
  );
  assert.ok(interiorStartHandle, 'Expected interior section start handle');
  interiorStartHandle.focus();
  await legacyEq.windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', target: interiorStartHandle });
  await legacyEq.windowObj.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', target: legacyEq.document.activeElement });
  assert.deepEqual(intervals(legacyEq.editor), [[4, 10], [10.1, 18]]);
  assert.equal(legacyEq.document.activeElement.dataset.sectionEdge, 'start');
  legacyEq.document.activeElement = null;

  const cutRowDel = legacyEq.getEl('cutsList').children[0].children.find((c) => c.tagName === 'BUTTON');
  assert.ok(cutRowDel, 'Expected remove button in #cutsList');
  await cutRowDel.click();
  assert.deepEqual(intervals(legacyEq.editor), [[4, 18]]);
});

test('E4 Advanced Settings UI: Organize recordings into date folders toggle, filename preview, and start-date propagation', async () => {
  const indexHtml = readRenderer('index.html');
  assert.match(indexHtml, /id="advancedSettingsSection"/);
  assert.match(indexHtml, /Advanced settings/);
  assert.match(indexHtml, /Organize recordings into date folders/);
  assert.match(
    indexHtml,
    /Save new recordings in YYYY-MM-DD folders under the recordings save folder\. Existing files are never moved\./
  );
  assert.match(indexHtml, /<input id="setDateFoldersToggle" type="checkbox">/);

  const { windowObj, document, getEl } = createDomSandbox();
  document.body = { dataset: {} };
  const updateCalls = [];
  let currentSettings = {
    saveFolder: '/tmp/QC',
    defaultQuality: '1080p',
    fps: 30,
    encoderMode: 'auto',
    silenceThresholdSec: 1.5,
    bubbleSize: 'M',
    bubbleCorner: 'bottom-right',
    menuBarIcon: false,
    countdown: true,
    computerAudioDefault: false,
    organizeByDateFolders: false,
    firstRunCompleted: true,
    hotkeys: {
      startStop: 'CommandOrControl+Shift+R',
      pauseResume: 'CommandOrControl+Shift+P',
      chapterMarker: 'CommandOrControl+Shift+M',
      toggleDraw: 'CommandOrControl+Shift+D'
    },
    lastUsed: { captureMode: 'screen', sourceId: 'screen:1', quality: '1080p', caseId: '' }
  };

  const api = {
    getBootstrap: async () => ({
      platform: 'darwin',
      version: '2.0.0',
      capabilities: {
        needsPermissionsFlow: true,
        hasMenuBarToggle: true,
        fileManagerLabel: 'Reveal in Finder',
        hardwareEncoderLabel: 'Auto (VideoToolbox)',
        systemAudioHint: ''
      },
      settings: currentSettings,
      presets: [],
      library: [],
      permissions: { screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }
    }),
    getPermissionsStatus: async () => ({
      screen: { granted: true, needsRelaunch: false },
      camera: { granted: true },
      microphone: { granted: true }
    }),
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true, mode: 'sck' }),
    getDisplays: async () => [],
    getDesktopSources: async () => [],
    listLibrary: async () => [],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    updateSettings: async (patch) => {
      updateCalls.push(patch);
      currentSettings = { ...currentSettings, ...patch };
      return currentSettings;
    },
    onProgress: () => () => {},
    onControlCommand: () => () => {},
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  class StubRecorderEngine {
    constructor() {
      this.state = 'idle';
      this.onStateChange = () => {};
      this.onElapsed = () => {};
      this.onNotice = () => {};
      this.onAudioWarning = () => {};
    }
  }
  class StubEditor {
    pause() {}
    hasUnsavedEdits() {
      return false;
    }
  }

  const ctx = {
    window: windowObj,
    document,
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    URL,
    Blob,
    console
  };
  windowObj.quickcast = api;
  ctx.RecorderEngine = StubRecorderEngine;
  ctx.QuickCastEditor = StubEditor;
  windowObj.RecorderEngine = StubRecorderEngine;
  windowObj.QuickCastEditor = StubEditor;

  vm.runInNewContext(readRenderer('app.js'), ctx);
  await windowObj.dispatchEvent('DOMContentLoaded');

  assert.match(getEl('filenamePreview').textContent, /^QuickCast \d{4}-\d{2}-\d{2} \d{4}\.mp4$/);

  await getEl('btnOpenSettings').click();
  assert.equal(getEl('setDateFoldersToggle').checked, false);

  getEl('setDateFoldersToggle').checked = true;
  await getEl('setDateFoldersToggle').dispatchEvent({ type: 'change', target: getEl('setDateFoldersToggle') });
  assert.deepEqual({ ...updateCalls.at(-1) }, { organizeByDateFolders: true });
  assert.match(getEl('filenamePreview').textContent, /^\d{4}-\d{2}-\d{2}\/QuickCast \d{4}-\d{2}-\d{2} \d{4}\.mp4$/);

  getEl('caseIdInput').value = 'CASE-42';
  await getEl('caseIdInput').dispatchEvent({ type: 'input', target: getEl('caseIdInput') });
  assert.match(
    getEl('filenamePreview').textContent,
    /^\d{4}-\d{2}-\d{2}\/CASE-42 - QuickCast \d{4}-\d{2}-\d{2} \d{4}\.mp4$/
  );

  getEl('setDateFoldersToggle').checked = false;
  await getEl('setDateFoldersToggle').dispatchEvent({ type: 'change', target: getEl('setDateFoldersToggle') });
  assert.deepEqual({ ...updateCalls.at(-1) }, { organizeByDateFolders: false });
  assert.match(getEl('filenamePreview').textContent, /^CASE-42 - QuickCast \d{4}-\d{2}-\d{2} \d{4}\.mp4$/);

  // RecorderEngine captures start timestamp before midnight and forwards it to finalizeTempSession after midnight
  const { document: recDoc } = createDomSandbox();
  let nowDate = new Date(2026, 11, 12, 23, 59, 50);
  const MockDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(nowDate.getTime());
      else super(...args);
    }
    static now() {
      return nowDate.getTime();
    }
  };

  let initMeta = null;
  let finalizePayload = null;
  const recApi = {
    onInputEvent: () => () => {},
    onBubbleGeometry: () => () => {},
    getDisplays: async () => [{ id: '1', bounds: { x: 0, y: 0, width: 1280, height: 720 }, scaleFactor: 1 }],
    prepareRecordingUI: async () => {},
    initTempSession: async (meta) => {
      initMeta = meta;
      return { sessionId: 'sess-midnight' };
    },
    appendTempChunk: async () => true,
    finalizeTempSession: async (payload) => {
      finalizePayload = payload;
      return { id: 'rec-midnight', filePath: '/tmp/QC/2026-12-12/clip.mp4' };
    },
    setRecordingState: async () => {}
  };

  const recCtx = {
    window: {},
    document: recDoc,
    navigator: {
      mediaDevices: {
        getUserMedia: async () => ({
          getTracks: () => [{ kind: 'video', readyState: 'live', stop: () => {} }],
          getVideoTracks: () => [{ kind: 'video', readyState: 'live', stop: () => {} }],
          getAudioTracks: () => []
        })
      }
    },
    AudioContext: class {
      constructor() {
        this.destination = {};
      }
      createMediaStreamDestination() {
        return { stream: { getAudioTracks: () => [] } };
      }
      createOscillator() {
        return { connect: () => {}, start: () => {} };
      }
      createGain() {
        return { gain: { value: 0 }, connect: () => {} };
      }
      close() {
        return Promise.resolve();
      }
    },
    MediaStream: class {
      constructor(tracks = []) {
        this._tracks = tracks;
      }
      getVideoTracks() {
        return this._tracks.filter((t) => t.kind === 'video');
      }
      getAudioTracks() {
        return this._tracks.filter((t) => t.kind === 'audio');
      }
      getTracks() {
        return this._tracks;
      }
    },
    MediaRecorder: class {
      constructor() {
        this.state = 'inactive';
        this.ondataavailable = null;
        this.onstop = null;
      }
      static isTypeSupported() {
        return true;
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        if (this.onstop) this.onstop();
      }
    },
    Worker: class {
      postMessage() {}
      terminate() {}
    },
    Date: MockDate,
    Math,
    performance: { now: () => 0 },
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
    console
  };
  vm.runInNewContext(readRenderer('recorder-engine.js'), recCtx);
  const engine = new recCtx.window.RecorderEngine(recApi);
  await engine.start({
    captureMode: 'screen',
    sourceId: 'screen:1:0',
    sourceName: 'Display 1',
    quality: '1080p',
    fps: 30,
    countdown: false,
    micEnabled: false,
    cameraEnabled: false,
    computerAudio: false
  });

  const expectedStartedAt = new Date(2026, 11, 12, 23, 59, 50).toISOString();
  assert.equal(initMeta.startedAt, expectedStartedAt);

  // Advance clock past midnight before stopping
  nowDate = new Date(2026, 11, 13, 0, 0, 30);
  await engine.stop();
  assert.equal(finalizePayload.startedAt, expectedStartedAt);
});

test('v2.0.2 Updater UI: failed checks show error banner with Retry & Open Releases (never Up to date), missing asset shows warning, and success clears error', async () => {
  const { windowObj, document, getEl } = createDomSandbox();
  document.body = { dataset: {} };
  getEl('updateBanner').classList.add('hidden');
  getEl('updateProgressWrap').classList.add('hidden');
  getEl('setCancelUpdateBtn').classList.add('hidden');
  getEl('setRetryUpdateCheckBtn').classList.add('hidden');

  let checkMode = 'http403';
  let checkCalls = 0;
  const externalUrls = [];

  const api = {
    getBootstrap: async () => ({
      platform: 'darwin',
      version: '2.0.1',
      capabilities: { needsPermissionsFlow: true, hasMenuBarToggle: true, fileManagerLabel: 'Reveal in Finder', hardwareEncoderLabel: 'Auto (VideoToolbox)', systemAudioHint: '' },
      settings: {
        saveFolder: '/tmp/QC',
        defaultQuality: '1080p',
        fps: 30,
        encoderMode: 'auto',
        silenceThresholdSec: 1.5,
        bubbleSize: 'M',
        bubbleCorner: 'bottom-right',
        menuBarIcon: false,
        countdown: false,
        computerAudioDefault: false,
        firstRunCompleted: true,
        hotkeys: {
          startStop: 'CommandOrControl+Shift+R',
          pauseResume: 'CommandOrControl+Shift+P',
          chapterMarker: 'CommandOrControl+Shift+M',
          toggleDraw: 'CommandOrControl+Shift+D'
        },
        lastUsed: { captureMode: 'screen', sourceId: 'screen:1', quality: '1080p' }
      },
      presets: [],
      library: [],
      permissions: { screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }
    }),
    getPermissionsStatus: async () => ({ screen: { granted: true, needsRelaunch: false }, camera: { granted: true }, microphone: { granted: true } }),
    checkSystemAudioSupport: async () => ({ nativeLoopbackSupported: true, mode: 'sck' }),
    getDisplays: async () => [],
    getDesktopSources: async () => [],
    listLibrary: async () => [],
    checkRecoverableRecordings: async () => [],
    setRecordingState: async () => {},
    checkForUpdates: async () => {
      checkCalls += 1;
      if (checkMode === 'http403') {
        return {
          ok: false,
          updateAvailable: false,
          currentVersion: '2.0.1',
          error: 'GitHub API returned HTTP 403 (rate limit or access error).',
          releasesUrl: 'https://github.com/smedikon/QuickCast/releases'
        };
      }
      if (checkMode === 'silentFail') {
        return { ok: false };
      }
      if (checkMode === 'emptyObj') {
        return {};
      }
      if (checkMode === 'reject') {
        throw new Error('ECONNREFUSED');
      }
      if (checkMode === 'missingAsset') {
        return {
          ok: true,
          updateAvailable: true,
          latestVersion: '2.0.9',
          canDirectInstall: false,
          missingPlatformAsset: true,
          asset: null,
          releaseUrl: 'https://github.com/smedikon/QuickCast/releases/tag/v2.0.9',
          releasesUrl: 'https://github.com/smedikon/QuickCast/releases'
        };
      }
      return {
        ok: true,
        updateAvailable: false,
        currentVersion: '2.0.1',
        latestVersion: '2.0.1',
        releasesUrl: 'https://github.com/smedikon/QuickCast/releases'
      };
    },
    openExternalUrl: async (url) => {
      externalUrls.push(url);
      return { ok: true };
    },
    onProgress: () => () => {},
    onControlCommand: () => () => {},
    onOpenSettings: () => () => {},
    onOpenPermissions: () => () => {}
  };

  class StubRecorderEngine {
    constructor() { this.state = 'idle'; this.onStateChange = () => {}; this.onElapsed = () => {}; this.onNotice = () => {}; this.onAudioWarning = () => {}; }
  }
  class StubEditor {
    pause() {}
    hasUnsavedEdits() { return false; }
  }

  const ctx = {
    window: windowObj,
    document,
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    URL,
    Blob,
    console
  };
  windowObj.quickcast = api;
  ctx.RecorderEngine = StubRecorderEngine;
  ctx.QuickCastEditor = StubEditor;
  windowObj.RecorderEngine = StubRecorderEngine;
  windowObj.QuickCastEditor = StubEditor;

  vm.runInNewContext(readRenderer('app.js'), ctx);
  await windowObj.dispatchEvent('DOMContentLoaded');

  // 1. Explicit ok:false error -> shows error banner + Retry + Open Releases, never "Up to date"
  await getEl('setCheckUpdatesBtn').dispatchEvent('click');
  assert.equal(getEl('updateBanner').classList.contains('hidden'), false);
  assert.equal(getEl('updateBanner').classList.contains('is-error'), true);
  assert.equal(getEl('updateBanner').getAttribute('role'), 'alert');
  assert.equal(getEl('updateBannerTitle').textContent, 'Could not check for updates');
  assert.match(getEl('updateBannerDetail').textContent, /403/);
  assert.equal(getEl('setRetryUpdateCheckBtn').classList.contains('hidden'), false);
  assert.equal(getEl('setOpenReleasePageBtn').classList.contains('hidden'), false);
  assert.equal(getEl('setOpenReleasePageBtn').textContent, 'Open Releases');
  assert.equal(getEl('setInstallUpdateBtn').classList.contains('hidden'), true);
  assert.equal(getEl('setUpdateStatus').classList.contains('is-error'), true);
  assert.equal(getEl('setUpdateStatus').textContent, 'Update check failed');
  assert.doesNotMatch(getEl('setUpdateStatus').textContent, /up to date/i);

  // Clicking Open Releases in error state opens the releases fallback URL
  await getEl('setOpenReleasePageBtn').dispatchEvent('click');
  assert.deepEqual(externalUrls, ['https://github.com/smedikon/QuickCast/releases']);

  // 2. ok:false without .error, empty {}, and thrown rejection must also show error (never "Up to date")
  for (const mode of ['silentFail', 'emptyObj', 'reject']) {
    checkMode = mode;
    await getEl('setRetryUpdateCheckBtn').dispatchEvent('click');
    assert.equal(getEl('updateBanner').classList.contains('hidden'), false, `mode=${mode} must show error banner`);
    assert.equal(getEl('updateBanner').classList.contains('is-error'), true, `mode=${mode} must have is-error`);
    assert.equal(getEl('setUpdateStatus').classList.contains('is-error'), true, `mode=${mode} status must have is-error`);
    assert.doesNotMatch(getEl('setUpdateStatus').textContent, /up to date/i);
  }
  assert.equal(checkCalls, 4);

  // 3. Release missing platform asset -> warning banner + Open Releases, Install hidden, NOT "Up to date"
  checkMode = 'missingAsset';
  await getEl('setRetryUpdateCheckBtn').dispatchEvent('click');
  assert.equal(getEl('updateBanner').classList.contains('hidden'), false);
  assert.equal(getEl('updateBanner').classList.contains('is-warning'), true);
  assert.equal(getEl('updateBanner').classList.contains('is-error'), false);
  assert.equal(getEl('setInstallUpdateBtn').classList.contains('hidden'), true);
  assert.equal(getEl('setOpenReleasePageBtn').classList.contains('hidden'), false);
  assert.match(getEl('updateBannerDetail').textContent, /no direct installer/i);
  assert.equal(getEl('setUpdateStatus').classList.contains('is-warning'), true);
  assert.doesNotMatch(getEl('setUpdateStatus').textContent, /up to date/i);
  await getEl('setOpenReleasePageBtn').dispatchEvent('click');
  assert.equal(externalUrls[1], 'https://github.com/smedikon/QuickCast/releases/tag/v2.0.9');

  // 4. Successful up-to-date check clears error/warning and shows green "Up to date (v2.0.1)"
  checkMode = 'upToDate';
  await getEl('setCheckUpdatesBtn').dispatchEvent('click');
  assert.equal(getEl('updateBanner').classList.contains('hidden'), true);
  assert.equal(getEl('updateBanner').classList.contains('is-error'), false);
  assert.equal(getEl('updateBanner').classList.contains('is-warning'), false);
  assert.equal(getEl('setUpdateStatus').classList.contains('is-ok'), true);
  assert.equal(getEl('setUpdateStatus').classList.contains('is-error'), false);
  assert.equal(getEl('setUpdateStatus').textContent, 'Up to date (v2.0.1)');
});
