'use strict';

const {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  systemPreferences,
  screen,
  shell,
  dialog,
  clipboard,
  globalShortcut,
  Menu,
  Tray,
  nativeImage,
  session,
  safeStorage
} = require('electron');
const { pathToFileURL } = require('url');
const fs = require('fs');
const path = require('path');
const os = require('os');

const { LocalStore, DEFAULT_HOTKEYS } = require('./store');
const platform = require('./platform');
const ffmpegService = require('./ffmpeg-service');
const regionGeometry = require('../shared/region-geometry');
const {
  RecordingLifecycleGuard,
  TempSessionManager,
  listRecoverableSessions,
  resolveTargetDisplay,
  CONTROL_BAR_WIDTH_COLLAPSED,
  computeControlBarBounds,
  computeCountdownBounds,
  computeAnnotatorBounds,
  registerHotkeysWithRegistry,
  syncLibraryFolder,
  importMp4Files,
  checkForUpdates,
  mergeNativeWindowsWithDesktopSources
} = require('./backend-helpers');
const { downloadAndInstallUpdate, isTrustedRepoPageUrl } = require('./updater');
const guideEntitlements = require('./guide/entitlements');
const { GuideStore } = require('./guide/guide-store');
const { SecretStore } = require('./guide/secret-store');
const { NativeCaptureSource } = require('./guide/capture-source');
const { GuideCaptureSession, rerenderStepImage } = require('./guide/capture-session');
const { NullTranscriptionProvider } = require('./guide/transcription-provider');
const { bgraToRgba } = require('./guide/image-ops');
const { LocalSmartStepsProvider } = require('./guide/route-local');
const { validateSmartResult, applySmartResultToGuide } = require('./guide/smart-schema');
const { exportPromptBundle, previewPromptImport, applyPromptImport } = require('./guide/route-prompt');
const { PROVIDER_CATALOG, isTrustedProviderKeyUrl } = require('./guide/ai-providers');
const { ApiSmartStepsProvider, testProviderKey } = require('./guide/route-api');
const {
  buildGuideExportBaseName,
  exportGuideHtml,
  exportGuidePdf,
  exportGuideMarkdownZip,
  buildSkillMetadataDefaults,
  exportGuideSkillMd
} = require('./guide/exporters');

// Single-instance lock (prevents duplicate instances on Windows/macOS)
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

// Anti-throttling switches on all platforms so backgrounded MediaRecorder stays smooth
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// Enable native macOS system audio loopback capture on macOS 14.2+ / ScreenCaptureKit
if (process.platform === 'darwin') {
  app.commandLine.appendSwitch(
    'enable-features',
    'MacLoopbackAudioForScreenShare,MacSckSystemAudioLoopbackOverride'
  );
}

let store = null;
let guideStore = null;
let secretStore = null;
let activeGuideSession = null;
let mainWindow = null;
let bubbleWindow = null;
let controlBarWindow = null;
let countdownWindow = null;
let regionSelectorWindow = null;
const regionSelectorWindows = new Map();
const captureOutlineWindows = new Map();
const pendingOutlinePayloads = new Map();
let outlineRefreshSeq = 0;
let outlineTrackTimer = null;
let outlineTrackInFlight = false;
let lastOutlineSpec = null;
let lastOutlineWindowBounds = null;
const outlineState = {
  hoverTarget: null,
  previewToggleOn: false,
  selectedTarget: null,
  recordingTarget: null
};
let annotatorWindow = null;
let tray = null;

let isQuitting = false;
let inputMonitor = null;
let screenGrantedAtLaunch = null;

const tempSessionManager = new TempSessionManager();
const lifecycleGuard = new RecordingLifecycleGuard();
let countdownPromise = null;
let activeExportController = null;
let activeUpdateController = null;
let lastCheckedUpdate = null;
let activeTargetDisplay = null;

let annotatorState = {
  drawing: false,
  tool: 'pen',
  laserFade: false
};

let recordingState = {
  status: 'idle',
  elapsedSec: 0,
  micMuted: false,
  cameraVisible: true,
  cameraEnabled: false,
  annotatorDrawing: false,
  annotatorTool: 'pen',
  annotatorLaserFade: false
};

let pendingDisplaySourceId = null;

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } else if (!isQuitting) {
      createMainWindow();
    }
  });
}

function destroyAuxiliaryWindows() {
  stopOutlineWindowTracking();
  outlineRefreshSeq += 1;
  outlineState.hoverTarget = null;
  outlineState.previewToggleOn = false;
  outlineState.recordingTarget = null;
  lastOutlineSpec = null;
  lastOutlineWindowBounds = null;
  pendingOutlinePayloads.clear();
  for (const win of captureOutlineWindows.values()) {
    if (win && !win.isDestroyed()) {
      try {
        win.destroy();
      } catch {
        // ignore
      }
    }
  }
  captureOutlineWindows.clear();
  for (const win of regionSelectorWindows.values()) {
    if (win && !win.isDestroyed()) {
      try {
        win.destroy();
      } catch {
        // ignore
      }
    }
  }
  regionSelectorWindows.clear();
  for (const win of [bubbleWindow, controlBarWindow, countdownWindow, regionSelectorWindow, annotatorWindow]) {
    if (win && !win.isDestroyed()) {
      try {
        win.destroy();
      } catch {
        // ignore
      }
    }
  }
  bubbleWindow = null;
  controlBarWindow = null;
  countdownWindow = null;
  regionSelectorWindow = null;
  annotatorWindow = null;
}

function sendRecordingCommand(action) {
  if (action === 'toggle-guide') {
    if (activeGuideSession && activeGuideSession.state !== 'idle') {
      stopGuideSessionAndNotify().catch(() => {});
      return true;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording:command', { action: 'toggle-guide' });
      return true;
    }
    return false;
  }
  if (activeGuideSession && activeGuideSession.state !== 'idle') {
    if (action === 'toggle-pause') {
      activeGuideSession.togglePause();
      return true;
    }
    if (action === 'stop') {
      stopGuideSessionAndNotify().catch(() => {});
      return true;
    }
  }
  if (action === 'toggle-record') {
    if (activeGuideSession && activeGuideSession.state !== 'idle') {
      return false;
    }
    if (!lifecycleGuard.canToggleRecord()) {
      return false;
    }
  }
  if (action === 'toggle-draw') {
    if (recordingState.status === 'recording' || recordingState.status === 'paused') {
      setAnnotatorDrawMode(!annotatorState.drawing);
      return true;
    }
    return false;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('recording:command', { action });
    return true;
  }
  return false;
}

const BUBBLE_SIZES = {
  S: 128,
  M: 176,
  L: 232
};

function getThumbCacheDir() {
  const dir = path.join(app.getPath('userData'), 'thumbnails');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getTrayIconPath(isRecording) {
  const name = isRecording ? 'trayRec.png' : 'trayTemplate.png';
  const prodPath = path.join(process.resourcesPath || '', 'app.asar', 'build', name);
  const devPath = path.resolve(__dirname, '..', '..', 'build', name);
  return fs.existsSync(devPath) ? devPath : prodPath;
}

function updateTrayMenu() {
  if (!tray) return;
  const iconPath = getTrayIconPath(recordingState.status === 'recording' || recordingState.status === 'paused');
  if (fs.existsSync(iconPath)) {
    const img = nativeImage.createFromPath(iconPath);
    if (recordingState.status !== 'recording' && recordingState.status !== 'paused') {
      img.setTemplateImage(true);
    }
    tray.setImage(img);
  }
  const active = recordingState.status === 'recording' || recordingState.status === 'paused';
  const contextMenu = Menu.buildFromTemplate([
    {
      label: active ? 'Stop Recording' : 'Start Recording',
      click: () => {
        sendRecordingCommand('toggle-record');
      }
    },
    { type: 'separator' },
    {
      label: 'Open QuickCast',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Quit QuickCast',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
}

function syncTrayEnabled(enabled) {
  if (process.platform !== 'darwin') return;
  if (enabled && !tray) {
    const iconPath = getTrayIconPath(false);
    const img = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
    img.setTemplateImage(true);
    tray = new Tray(img);
    tray.setToolTip('QuickCast');
    updateTrayMenu();
  } else if (!enabled && tray) {
    tray.destroy();
    tray = null;
  }
}

function buildAppMenu() {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
    return;
  }
  const mod = platform.getCapabilities().modSymbol;
  const template = [
    {
      label: 'QuickCast',
      submenu: [
        { role: 'about', label: 'About QuickCast' },
        { type: 'separator' },
        {
          label: 'Settings…',
          accelerator: 'CmdOrCtrl+,',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.show();
              mainWindow.webContents.send('ui:openSettings');
            }
          }
        },
        {
          label: 'Permissions Status…',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.show();
              mainWindow.webContents.send('ui:openPermissions');
            }
          }
        },
        { type: 'separator' },
        { role: 'hide', label: 'Hide QuickCast' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        {
          label: 'Quit QuickCast',
          accelerator: 'CmdOrCtrl+Q',
          click: () => {
            isQuitting = true;
            app.quit();
          }
        }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'Recording',
      submenu: [
        {
          label: `Start / Stop Recording (${mod}⇧R)`,
          click: () => sendRecordingCommand('toggle-record')
        },
        {
          label: `Pause / Resume Recording (${mod}⇧P)`,
          click: () => sendRecordingCommand('toggle-pause')
        },
        {
          label: `Add Chapter Marker (${mod}⇧M)`,
          click: () => sendRecordingCommand('add-marker')
        }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  const isMac = process.platform === 'darwin';
  const winOpts = {
    width: 1180,
    height: 800,
    minWidth: 960,
    minHeight: 680,
    title: 'QuickCast',
    backgroundColor: '#0F1115',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'main-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  };

  if (isMac) {
    winOpts.titleBarStyle = 'hiddenInset';
    winOpts.trafficLightPosition = { x: 16, y: 16 };
  } else {
    winOpts.autoHideMenuBar = true;
    const icoPath = path.resolve(__dirname, '..', '..', 'build', 'icon.ico');
    if (fs.existsSync(icoPath)) {
      winOpts.icon = icoPath;
    }
  }

  mainWindow = new BrowserWindow(winOpts);
  if (!isMac) {
    mainWindow.setMenuBarVisibility(false);
  }

  mainWindow.webContents.setBackgroundThrottling(false);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('close', (e) => {
    if (!isQuitting && isMac && store && store.getSettings().menuBarIcon) {
      e.preventDefault();
      mainWindow.hide();
      return;
    }
    if ((lifecycleGuard.getStatus() !== 'idle' || activeExportController) && !isQuitting) {
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        buttons: ['Stop & Quit', 'Keep Running'],
        defaultId: 1,
        cancelId: 1,
        title: 'QuickCast is still active',
        message:
          lifecycleGuard.getStatus() !== 'idle'
            ? 'A recording is currently in progress. Stop recording and quit QuickCast?'
            : 'An export is currently in progress. Cancel export and quit QuickCast?'
      });
      if (choice === 1) {
        e.preventDefault();
        return;
      }
      isQuitting = true;
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    destroyAuxiliaryWindows();
    if (inputMonitor) {
      inputMonitor.stop();
      inputMonitor = null;
    }
    if (process.platform !== 'darwin' || !store || !store.getSettings().menuBarIcon) {
      isQuitting = true;
      app.quit();
    }
  });
}

function getBubblePxSize(sizeKey) {
  return BUBBLE_SIZES[sizeKey] || BUBBLE_SIZES.M;
}

function getBubbleDefaultBounds(sizeKey, corner, displayObj) {
  const targetDisplay = displayObj || screen.getPrimaryDisplay();
  const wa = targetDisplay.workArea;
  const px = getBubblePxSize(sizeKey);
  const winSize = px + 24;
  const margin = 24;

  let x = wa.x + wa.width - winSize - margin;
  let y = wa.y + wa.height - winSize - margin;
  if (corner === 'bottom-left') {
    x = wa.x + margin;
    y = wa.y + wa.height - winSize - margin;
  } else if (corner === 'top-left') {
    x = wa.x + margin;
    y = wa.y + margin;
  } else if (corner === 'top-right') {
    x = wa.x + wa.width - winSize - margin;
    y = wa.y + margin;
  }
  return { x: Math.round(x), y: Math.round(y), width: winSize, height: winSize };
}

function broadcastBubbleGeometry() {
  if (!mainWindow || mainWindow.isDestroyed() || !store) return;
  const s = store.getSettings();
  const bounds =
    bubbleWindow && !bubbleWindow.isDestroyed()
      ? bubbleWindow.getBounds()
      : getBubbleDefaultBounds(s.bubbleSize, s.bubbleCorner);

  const disp = screen.getDisplayMatching(bounds);
  mainWindow.webContents.send('bubble:geometry', {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    pxSize: getBubblePxSize(s.bubbleSize),
    size: s.bubbleSize,
    mirrored: s.bubbleMirrored,
    visible: s.bubbleVisible,
    displayBounds: disp.bounds
  });
}

function createOrShowBubbleWindow({ deviceId = '', active = true, displayObj = null } = {}) {
  const s = store.getSettings();
  const bounds = s.bubblePosition
    ? {
        x: s.bubblePosition.x,
        y: s.bubblePosition.y,
        width: getBubblePxSize(s.bubbleSize) + 24,
        height: getBubblePxSize(s.bubbleSize) + 24
      }
    : getBubbleDefaultBounds(s.bubbleSize, s.bubbleCorner, displayObj || activeTargetDisplay);

  if (!bubbleWindow || bubbleWindow.isDestroyed()) {
    bubbleWindow = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'bubble-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });
    platform.applyCaptureExclusion(bubbleWindow, true);
    bubbleWindow.setAlwaysOnTop(true, 'screen-saver');
    try { bubbleWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
    bubbleWindow.loadFile(path.join(__dirname, '..', 'renderer', 'bubble.html'));
    bubbleWindow.once('ready-to-show', () => {
      if (bubbleWindow && !bubbleWindow.isDestroyed()) {
        bubbleWindow.webContents.send('bubble:config', {
          deviceId,
          size: s.bubbleSize,
          pxSize: getBubblePxSize(s.bubbleSize),
          mirrored: s.bubbleMirrored,
          visible: s.bubbleVisible,
          active
        });
        if (s.bubbleVisible && active) {
          bubbleWindow.showInactive();
        }
        broadcastBubbleGeometry();
      }
    });
  } else {
    bubbleWindow.setBounds(bounds);
    bubbleWindow.webContents.send('bubble:config', {
      deviceId,
      size: s.bubbleSize,
      pxSize: getBubblePxSize(s.bubbleSize),
      mirrored: s.bubbleMirrored,
      visible: s.bubbleVisible,
      active
    });
    if (s.bubbleVisible && active) {
      bubbleWindow.showInactive();
    } else {
      bubbleWindow.hide();
    }
    broadcastBubbleGeometry();
  }
}

function hideBubbleWindow() {
  if (bubbleWindow && !bubbleWindow.isDestroyed()) {
    bubbleWindow.webContents.send('bubble:config', { active: false, visible: false });
    bubbleWindow.hide();
  }
}

function createOrShowControlBar(targetDisplay = null, customWidth = null) {
  const disp = targetDisplay || activeTargetDisplay || screen.getPrimaryDisplay();
  const bounds = computeControlBarBounds(disp, customWidth || CONTROL_BAR_WIDTH_COLLAPSED, 54);

  if (!controlBarWindow || controlBarWindow.isDestroyed()) {
    controlBarWindow = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      hasShadow: true,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'controlbar-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });
    platform.applyCaptureExclusion(controlBarWindow, true);
    controlBarWindow.setAlwaysOnTop(true, 'screen-saver');
    try { controlBarWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
    controlBarWindow.loadFile(path.join(__dirname, '..', 'renderer', 'controlbar.html'));
    controlBarWindow.once('ready-to-show', () => {
      if (controlBarWindow && !controlBarWindow.isDestroyed()) {
        const payload = (activeGuideSession && activeGuideSession.state !== 'idle')
          ? activeGuideSession.getStatePayload()
          : recordingState;
        controlBarWindow.webContents.send('controlbar:state', payload);
        controlBarWindow.showInactive();
      }
    });
  } else {
    controlBarWindow.setBounds(bounds);
    platform.applyCaptureExclusion(controlBarWindow, true);
    const payload = (activeGuideSession && activeGuideSession.state !== 'idle')
      ? activeGuideSession.getStatePayload()
      : recordingState;
    controlBarWindow.webContents.send('controlbar:state', payload);
    controlBarWindow.showInactive();
  }
}

function hideControlBar() {
  if (controlBarWindow && !controlBarWindow.isDestroyed()) {
    controlBarWindow.hide();
  }
}

function broadcastAnnotatorState() {
  recordingState.annotatorDrawing = annotatorState.drawing;
  recordingState.annotatorTool = annotatorState.tool;
  recordingState.annotatorLaserFade = annotatorState.laserFade;
  if (annotatorWindow && !annotatorWindow.isDestroyed()) {
    annotatorWindow.webContents.send('annotator:state', annotatorState);
  }
  if (controlBarWindow && !controlBarWindow.isDestroyed()) {
    controlBarWindow.webContents.send('controlbar:state', recordingState);
  }
}

function setAnnotatorDrawMode(drawing) {
  annotatorState.drawing = Boolean(drawing);
  if (annotatorWindow && !annotatorWindow.isDestroyed()) {
    if (annotatorState.drawing) {
      annotatorWindow.setIgnoreMouseEvents(false);
      annotatorWindow.focus();
    } else {
      annotatorWindow.setIgnoreMouseEvents(true, { forward: true });
    }
  }
  broadcastAnnotatorState();
}

function createOrShowAnnotatorWindow({ sourceType = 'screen', region = null, displayObj = null } = {}) {
  const disp = displayObj || activeTargetDisplay || screen.getPrimaryDisplay();
  const bounds = computeAnnotatorBounds({ sourceType, region, displayObj: disp });
  annotatorState = { drawing: false, tool: annotatorState.tool || 'pen', laserFade: Boolean(annotatorState.laserFade) };

  if (!annotatorWindow || annotatorWindow.isDestroyed()) {
    annotatorWindow = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      enableLargerThanScreen: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'annotator-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });
    // Must NOT have content protection so annotations composite directly into the captured video
    platform.applyCaptureExclusion(annotatorWindow, false);
    annotatorWindow.setAlwaysOnTop(true, 'floating');
    try { annotatorWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
    try { annotatorWindow.setBounds(bounds); } catch {}
    annotatorWindow.setIgnoreMouseEvents(true, { forward: true });
    annotatorWindow.loadFile(path.join(__dirname, '..', 'renderer', 'annotator.html'));
    annotatorWindow.once('ready-to-show', () => {
      if (annotatorWindow && !annotatorWindow.isDestroyed()) {
        annotatorWindow.showInactive();
        broadcastAnnotatorState();
      }
    });
  } else {
    annotatorWindow.setBounds(bounds);
    platform.applyCaptureExclusion(annotatorWindow, false);
    annotatorWindow.setIgnoreMouseEvents(true, { forward: true });
    annotatorWindow.showInactive();
    broadcastAnnotatorState();
  }
}

function hideAnnotatorWindow() {
  annotatorState.drawing = false;
  if (annotatorWindow && !annotatorWindow.isDestroyed()) {
    annotatorWindow.setIgnoreMouseEvents(true, { forward: true });
    annotatorWindow.webContents.send('annotator:command', { action: 'clear' });
    annotatorWindow.hide();
  }
  broadcastAnnotatorState();
}

function getMappedDisplays() {
  const primaryId = screen.getPrimaryDisplay().id;
  const raw = screen.getAllDisplays().map((d, idx) => {
    let physBounds = null;
    if (process.platform === 'win32' && typeof screen.dipToScreenRect === 'function') {
      try {
        const pb = screen.dipToScreenRect(null, d.bounds);
        if (pb && Number.isFinite(pb.width) && Number.isFinite(pb.height) && pb.width > 0 && pb.height > 0) {
          physBounds = {
            x: Math.round(pb.x),
            y: Math.round(pb.y),
            width: Math.round(pb.width),
            height: Math.round(pb.height)
          };
        }
      } catch {
        // derived below
      }
    }
    return {
      id: String(d.id),
      isPrimary: d.id === primaryId,
      label: d.label || `Display ${idx + 1}`,
      bounds: d.bounds,
      workArea: d.workArea || d.bounds,
      scaleFactor: d.scaleFactor || 1,
      ...(physBounds ? { physBounds } : {})
    };
  });
  return regionGeometry.deriveDisplayPhysicalBounds(raw);
}

function getOwnWindowIdSet() {
  const ids = new Set();
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win || win.isDestroyed()) continue;
    try {
      const mediaId = win.getMediaSourceId();
      if (mediaId) {
        ids.add(String(mediaId));
        const canon = regionGeometry.extractCanonicalWindowId(mediaId);
        if (canon) ids.add(canon);
      }
    } catch {
      // ignore
    }
  }
  return ids;
}

function stopOutlineWindowTracking() {
  if (outlineTrackTimer) {
    clearInterval(outlineTrackTimer);
    outlineTrackTimer = null;
  }
  outlineTrackInFlight = false;
  lastOutlineWindowBounds = null;
}

function hideCaptureOutline() {
  stopOutlineWindowTracking();
  outlineRefreshSeq += 1;
  pendingOutlinePayloads.clear();
  lastOutlineSpec = null;
  for (const win of captureOutlineWindows.values()) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('outline:update', { visible: false });
      win.hide();
    }
  }
}

function ensureOutlineWindowForDisplay(disp) {
  let win = captureOutlineWindows.get(disp.id);
  if (win && !win.isDestroyed()) {
    win.setBounds(disp.bounds);
    platform.applyCaptureExclusion(win, true);
    return win;
  }
  win = new BrowserWindow({
    ...disp.bounds,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'capture-outline-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  platform.applyCaptureExclusion(win, true);
  win.setAlwaysOnTop(true, 'screen-saver');
  try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
  try { win.setBounds(disp.bounds); } catch {}
  win.setIgnoreMouseEvents(true);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'capture-outline.html'));
  win.webContents.on('did-finish-load', () => {
    if (win.isDestroyed()) return;
    const pending = pendingOutlinePayloads.get(disp.id);
    if (pending && pending.visible) {
      win.webContents.send('outline:update', pending);
      win.showInactive();
    } else {
      win.webContents.send('outline:update', { visible: false });
      win.hide();
    }
  });
  win.on('closed', () => {
    pendingOutlinePayloads.delete(disp.id);
    captureOutlineWindows.delete(disp.id);
  });
  captureOutlineWindows.set(disp.id, win);
  return win;
}

function renderOutlineLayout(layout) {
  const activeIds = new Set();
  if (!layout || !layout.visible) {
    pendingOutlinePayloads.clear();
    for (const win of captureOutlineWindows.values()) {
      if (win && !win.isDestroyed()) {
        win.webContents.send('outline:update', { visible: false });
        win.hide();
      }
    }
    return;
  }

  for (const slice of layout.slices) {
    activeIds.add(slice.displayId);
    const win = ensureOutlineWindowForDisplay({ id: slice.displayId, bounds: slice.displayBounds });
    const payload = {
      visible: true,
      phase: layout.phase,
      targetType: layout.targetType,
      slice
    };
    pendingOutlinePayloads.set(slice.displayId, payload);
    if (!win.webContents.isLoading() && !win.isDestroyed()) {
      win.webContents.send('outline:update', payload);
      win.showInactive();
    }
  }

  for (const [id, win] of captureOutlineWindows.entries()) {
    if (!activeIds.has(id)) {
      pendingOutlinePayloads.delete(id);
      if (win && !win.isDestroyed()) {
        win.webContents.send('outline:update', { visible: false });
        win.hide();
      }
    }
  }
}

function startOutlineWindowTracking(spec) {
  stopOutlineWindowTracking();
  if (!spec || spec.targetType !== 'window' || !spec.sourceId) return;
  outlineTrackTimer = setInterval(async () => {
    if (outlineTrackInFlight || !lastOutlineSpec || lastOutlineSpec.targetType !== 'window') return;
    if (regionSelectorWindows.size > 0) return;
    const seq = outlineRefreshSeq;
    const trackedSourceId = lastOutlineSpec.sourceId;
    outlineTrackInFlight = true;
    try {
      const info = await platform.getWindowInfo(trackedSourceId, {
        desktopCapturer,
        screen,
        displays: getMappedDisplays(),
        userDataDir: app.getPath('userData')
      });
      if (
        seq !== outlineRefreshSeq ||
        !lastOutlineSpec ||
        lastOutlineSpec.targetType !== 'window' ||
        lastOutlineSpec.sourceId !== trackedSourceId ||
        regionSelectorWindows.size > 0
      ) {
        return;
      }
      if (info && info.uncertain) return;
      if (regionGeometry.isQuickCastOwnWindow({ ...lastOutlineSpec, windowBounds: info }, process.pid, getOwnWindowIdSet())) {
        hideCaptureOutline();
        return;
      }
      if (!regionGeometry.hasBoundsChanged(lastOutlineWindowBounds, info, 1)) return;
      lastOutlineWindowBounds = info ? { ...info } : null;
      if (outlineState.recordingTarget && outlineState.recordingTarget.sourceId === trackedSourceId) {
        outlineState.recordingTarget.windowBounds = info ? { ...info } : null;
      }
      if (outlineState.selectedTarget && outlineState.selectedTarget.sourceId === trackedSourceId) {
        outlineState.selectedTarget.windowBounds = info ? { ...info } : null;
      }
      if (outlineState.hoverTarget && outlineState.hoverTarget.sourceId === trackedSourceId) {
        outlineState.hoverTarget.windowBounds = info ? { ...info } : null;
      }
      const displays = getMappedDisplays();
      const layout = regionGeometry.computeOutlineLayout({
        targetType: 'window',
        windowBounds: info,
        displays,
        phase: lastOutlineSpec.phase
      });
      renderOutlineLayout(layout);
    } catch {
      // ignore transient poll failure
    } finally {
      outlineTrackInFlight = false;
    }
  }, 125);
}

async function syncOutlineFromState() {
  const decision = regionGeometry.decideOutlineVisibility({
    recordingStatus: recordingState.status,
    regionSelectorOpen: regionSelectorWindows.size > 0,
    hoverTarget: outlineState.hoverTarget,
    previewToggleOn: outlineState.previewToggleOn,
    selectedTarget: outlineState.selectedTarget,
    recordingTarget: outlineState.recordingTarget,
    ownPid: process.pid,
    ownWindowIds: getOwnWindowIdSet()
  });

  if (!decision.visible || !decision.target) {
    hideCaptureOutline();
    return false;
  }

  const seq = ++outlineRefreshSeq;
  const spec = {
    ...decision.target,
    visible: true,
    phase: decision.phase
  };
  lastOutlineSpec = spec;

  const displays = getMappedDisplays();
  let targetDisp = null;
  if (spec.targetType === 'screen') {
    const targetId = spec.displayId || (spec.sourceId && spec.sourceId.startsWith('screen:') ? spec.sourceId.split(':')[1] : '');
    targetDisp =
      displays.find((d) => String(d.id) === String(targetId)) ||
      displays.find((d) => d.isPrimary) ||
      displays[0];
  }

  let windowBounds = spec.windowBounds || null;
  if (spec.targetType === 'window' && !windowBounds && spec.sourceId) {
    windowBounds = await platform.getWindowInfo(spec.sourceId, {
      desktopCapturer,
      screen,
      displays,
      userDataDir: app.getPath('userData')
    });
    if (seq !== outlineRefreshSeq || regionSelectorWindows.size > 0) return false;
  }

  // Re-verify own-window guard after native lookup supplies authoritative ownerPid (Audit A-OUT-5)
  if (
    spec.targetType === 'window' &&
    regionGeometry.isQuickCastOwnWindow({ ...spec, windowBounds }, process.pid, getOwnWindowIdSet())
  ) {
    hideCaptureOutline();
    return false;
  }

  if (spec.targetType === 'window') {
    lastOutlineWindowBounds = windowBounds ? { ...windowBounds } : null;
  }

  const layout = regionGeometry.computeOutlineLayout({
    targetType: spec.targetType,
    region: spec.region || null,
    display: targetDisp,
    windowBounds,
    displays,
    phase: decision.phase
  });
  renderOutlineLayout(layout);

  if (decision.trackWindow && layout) {
    if (!outlineTrackTimer) {
      startOutlineWindowTracking(spec);
    }
  } else {
    stopOutlineWindowTracking();
  }
  return Boolean(layout && layout.visible);
}

function openRegionSelector(optsOrDisplayId) {
  const opts =
    optsOrDisplayId && typeof optsOrDisplayId === 'object'
      ? optsOrDisplayId
      : { displayId: optsOrDisplayId };
  const initialRegion = opts.initialRegion || null;
  outlineState.hoverTarget = null;
  outlineState.previewToggleOn = false;
  hideCaptureOutline();

  for (const win of regionSelectorWindows.values()) {
    if (win && !win.isDestroyed()) {
      win.close();
    }
  }
  regionSelectorWindows.clear();
  if (regionSelectorWindow && !regionSelectorWindow.isDestroyed()) {
    regionSelectorWindow.close();
  }
  regionSelectorWindow = null;

  let displays = getMappedDisplays();
  let mode = 'draw';
  let draftRect = null;
  let hintText = 'Drag to select capture area · Esc to cancel';
  let activeAspectLabel = 'free';
  let aspectLocked = false;
  let activeAspectRatio = null;
  let interaction = null;
  let cursorPollTimer = null;

  if (initialRegion && Number.isFinite(Number(initialRegion.width)) && Number.isFinite(Number(initialRegion.height))) {
    draftRect = regionGeometry.normalizeRegion(initialRegion, displays);
    mode = 'adjust';
    hintText = 'Drag handles to resize · Drag box to move · Arrows nudge · Enter to confirm · Esc to cancel';
  }

  const parseAspect = (label) => {
    if (!label || label === 'free') return null;
    const parts = String(label).split(':').map(Number);
    return parts.length === 2 && parts[0] > 0 && parts[1] > 0 ? parts[0] / parts[1] : null;
  };

  const buildSyncPayload = () => {
    const slices = draftRect ? regionGeometry.intersectRegionWithDisplays(draftRect, displays) : [];
    const anchor = regionGeometry.findAnchorSlice(slices);
    return {
      mode,
      draftRect,
      anchorDisplayId: anchor ? anchor.displayId : (displays[0] && displays[0].id) || null,
      hintText,
      activeAspectLabel,
      aspectLocked
    };
  };

  const broadcastSync = () => {
    const sync = buildSyncPayload();
    for (const win of regionSelectorWindows.values()) {
      if (win && !win.isDestroyed()) {
        win.webContents.send('region:syncDraft', sync);
      }
    }
  };

  const stopCursorPoll = () => {
    if (cursorPollTimer) {
      clearInterval(cursorPollTimer);
      cursorPollTimer = null;
    }
  };

  return new Promise((resolve) => {
    let settled = false;

    const createOverlayForDisplay = (disp) => {
      const win = new BrowserWindow({
        ...disp.bounds,
        frame: false,
        transparent: true,
        hasShadow: false,
        resizable: false,
        movable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        enableLargerThanScreen: true,
        backgroundColor: '#00000000',
        webPreferences: {
          preload: path.join(__dirname, '..', 'preload', 'region-selector-preload.js'),
          contextIsolation: true,
          nodeIntegration: false
        }
      });
      platform.applyCaptureExclusion(win, true);
      win.setAlwaysOnTop(true, 'screen-saver');
      try { win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
      try { win.setBounds(disp.bounds); } catch {}
      win.loadFile(path.join(__dirname, '..', 'renderer', 'region-selector.html'));
      win.once('ready-to-show', () => {
        if (!settled && !win.isDestroyed()) {
          win.webContents.send('region:init', {
            displayId: disp.id,
            bounds: disp.bounds,
            workArea: disp.workArea || disp.bounds,
            scaleFactor: disp.scaleFactor || 1,
            coordinated: true,
            sync: buildSyncPayload()
          });
          win.showInactive();
          if (disp.isPrimary || regionSelectorWindows.size === 1) {
            win.focus();
          }
        }
      });
      win.on('closed', () => {
        regionSelectorWindows.delete(disp.id);
        if (!settled) finish(null);
      });
      regionSelectorWindows.set(disp.id, win);
      return win;
    };

    const handlePointerMove = (vx, vy) => {
      if (!interaction) return;
      interaction.lastX = vx;
      interaction.lastY = vy;
      if (interaction.type === 'draw') {
        const left = Math.min(interaction.startX, vx);
        const top = Math.min(interaction.startY, vy);
        const width = Math.abs(vx - interaction.startX);
        const height = Math.abs(vy - interaction.startY);
        draftRect = { x: left, y: top, width, height };
        broadcastSync();
      } else if (interaction.type === 'move') {
        const dx = vx - interaction.startX;
        const dy = vy - interaction.startY;
        draftRect = regionGeometry.normalizeRegion(
          {
            ...interaction.startRect,
            x: interaction.startRect.x + dx,
            y: interaction.startRect.y + dy
          },
          displays
        );
        broadcastSync();
      } else if (interaction.type === 'resize') {
        const dx = vx - interaction.startX;
        const dy = vy - interaction.startY;
        const ratio = aspectLocked
          ? (activeAspectRatio || (interaction.startRect.width / Math.max(1, interaction.startRect.height)))
          : null;
        draftRect = regionGeometry.resizeVirtualRegionByHandle(
          interaction.startRect,
          interaction.handle,
          dx,
          dy,
          displays,
          { aspectRatio: ratio }
        );
        broadcastSync();
      }
    };

    const onPointerEvent = (_, ev) => {
      if (!ev || settled) return;
      if (ev.type === 'down') {
        if (ev.mode === 'draw' && mode === 'draw') {
          interaction = { type: 'draw', startX: ev.x, startY: ev.y };
          draftRect = { x: ev.x, y: ev.y, width: 0, height: 0 };
          broadcastSync();
        } else if (ev.mode === 'move' && mode === 'adjust' && draftRect) {
          interaction = { type: 'move', startX: ev.x, startY: ev.y, startRect: { ...draftRect } };
        } else if (ev.mode === 'resize' && mode === 'adjust' && draftRect) {
          interaction = {
            type: 'resize',
            handle: ev.handle || 'se',
            startX: ev.x,
            startY: ev.y,
            startRect: { ...draftRect }
          };
        }
        if (interaction && !cursorPollTimer) {
          cursorPollTimer = setInterval(() => {
            if (!interaction || settled) return;
            try {
              const pt = screen.getCursorScreenPoint();
              handlePointerMove(Math.round(pt.x), Math.round(pt.y));
            } catch {
              // ignore
            }
          }, 16);
        }
      } else if (ev.type === 'move') {
        handlePointerMove(ev.x, ev.y);
      } else if (ev.type === 'up') {
        stopCursorPoll();
        if (!interaction) return;
        let ux = ev.x;
        let uy = ev.y;
        try {
          const pt = screen.getCursorScreenPoint();
          if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
            ux = Math.round(pt.x);
            uy = Math.round(pt.y);
          }
        } catch {
          if (Number.isFinite(interaction.lastX) && Number.isFinite(interaction.lastY)) {
            ux = interaction.lastX;
            uy = interaction.lastY;
          }
        }
        const type = interaction.type;
        if (type === 'draw') {
          const left = Math.min(interaction.startX, ux);
          const top = Math.min(interaction.startY, uy);
          const width = Math.abs(ux - interaction.startX);
          const height = Math.abs(uy - interaction.startY);
          interaction = null;
          if (width >= 16 && height >= 16) {
            draftRect = regionGeometry.normalizeRegion({ x: left, y: top, width, height }, displays);
            mode = 'adjust';
            hintText = 'Drag handles to resize · Drag box to move · Arrows nudge · Enter to confirm · Esc to cancel';
          } else {
            draftRect = null;
            mode = 'draw';
            hintText = 'Drag to select capture area · Esc to cancel';
          }
          broadcastSync();
        } else {
          interaction = null;
        }
      }
    };

    const onUpdateDraft = (_, msg) => {
      if (!msg || settled) return;
      if (msg.type === 'setRect' && msg.rect) {
        draftRect = regionGeometry.normalizeRegion(msg.rect, displays);
        mode = 'adjust';
        broadcastSync();
      } else if (msg.type === 'nudge' && draftRect) {
        draftRect = regionGeometry.normalizeRegion(
          { ...draftRect, x: draftRect.x + (msg.dx || 0), y: draftRect.y + (msg.dy || 0) },
          displays
        );
        broadcastSync();
      } else if (msg.type === 'aspectPreset') {
        activeAspectLabel = msg.label || 'free';
        activeAspectRatio = parseAspect(activeAspectLabel);
        aspectLocked = Boolean(activeAspectRatio);
        if (draftRect && activeAspectRatio) {
          draftRect = regionGeometry.applyAspectPresetInVirtualDesktop(draftRect, activeAspectRatio, displays);
        }
        broadcastSync();
      } else if (msg.type === 'toggleLock') {
        aspectLocked = !aspectLocked;
        if (aspectLocked && !activeAspectRatio && draftRect && draftRect.height > 0) {
          activeAspectRatio = draftRect.width / draftRect.height;
        } else if (!aspectLocked) {
          activeAspectRatio = null;
          activeAspectLabel = 'free';
        }
        broadcastSync();
      } else if (msg.type === 'resolutionPreset' && msg.width && msg.height) {
        const base = draftRect || { x: displays[0].bounds.x, y: displays[0].bounds.y };
        draftRect = regionGeometry.normalizeRegion(
          { x: base.x, y: base.y, width: msg.width, height: msg.height },
          displays
        );
        mode = 'adjust';
        broadcastSync();
      } else if (msg.type === 'redraw') {
        stopCursorPoll();
        interaction = null;
        draftRect = null;
        mode = 'draw';
        hintText = 'Drag to select capture area · Esc to cancel';
        broadcastSync();
      }
    };

    const onDisplayTopologyChanged = () => {
      if (settled) return;
      displays = getMappedDisplays();
      const nextIds = new Set(displays.map((d) => d.id));

      for (const [id, win] of Array.from(regionSelectorWindows.entries())) {
        if (!nextIds.has(id)) {
          regionSelectorWindows.delete(id);
          if (win && !win.isDestroyed()) {
            win.removeAllListeners('closed');
            win.close();
          }
        }
      }

      for (const disp of displays) {
        const existing = regionSelectorWindows.get(disp.id);
        if (existing && !existing.isDestroyed()) {
          existing.setBounds(disp.bounds);
          existing.webContents.send('region:init', {
            displayId: disp.id,
            bounds: disp.bounds,
            workArea: disp.workArea || disp.bounds,
            scaleFactor: disp.scaleFactor || 1,
            coordinated: true,
            sync: buildSyncPayload()
          });
        } else {
          createOverlayForDisplay(disp);
        }
      }

      if (mode === 'draw') {
        stopCursorPoll();
        interaction = null;
        draftRect = null;
        hintText = 'Display layout changed — drag again to select';
      } else if (mode === 'adjust') {
        stopCursorPoll();
        interaction = null;
        const reconciled = regionGeometry.reconcileRegionAfterDisplayChange(draftRect, displays);
        if (reconciled.action === 'adjusted') {
          draftRect = reconciled.region;
          hintText = 'Display layout changed — region adjusted';
        } else {
          draftRect = null;
          mode = 'draw';
          hintText = 'Selected display disconnected — drag to select a new region';
        }
      }
      broadcastSync();
    };

    const finish = (rect) => {
      if (settled) return;
      settled = true;
      stopCursorPoll();
      ipcMain.removeListener('region:confirm', onConfirm);
      ipcMain.removeListener('region:cancel', onCancel);
      ipcMain.removeListener('region:pointerEvent', onPointerEvent);
      ipcMain.removeListener('region:updateDraft', onUpdateDraft);
      screen.removeListener('display-added', onDisplayTopologyChanged);
      screen.removeListener('display-removed', onDisplayTopologyChanged);
      screen.removeListener('display-metrics-changed', onDisplayTopologyChanged);
      for (const win of regionSelectorWindows.values()) {
        if (win && !win.isDestroyed()) {
          win.removeAllListeners('closed');
          win.close();
        }
      }
      regionSelectorWindows.clear();
      regionSelectorWindow = null;
      // Confirmed or cancelled region never leaves a persistent outline back home (Audit A-OUT-3)
      outlineState.hoverTarget = null;
      outlineState.previewToggleOn = false;
      syncOutlineFromState().catch(() => {});
      resolve(rect || null);
    };

    const onConfirm = (_, rect) => {
      const target = rect || draftRect;
      if (!target || target.width < 10 || target.height < 10) {
        finish(null);
        return;
      }
      finish(regionGeometry.normalizeRegion(target, displays));
    };

    const onCancel = () => finish(null);

    ipcMain.once('region:confirm', onConfirm);
    ipcMain.once('region:cancel', onCancel);
    ipcMain.on('region:pointerEvent', onPointerEvent);
    ipcMain.on('region:updateDraft', onUpdateDraft);
    screen.on('display-added', onDisplayTopologyChanged);
    screen.on('display-removed', onDisplayTopologyChanged);
    screen.on('display-metrics-changed', onDisplayTopologyChanged);

    for (const disp of displays) {
      createOverlayForDisplay(disp);
    }
    regionSelectorWindow = regionSelectorWindows.values().next().value || null;
  });
}

function showCountdownWindow(seconds = 3, targetDisplay = null) {
  if (countdownPromise) {
    return countdownPromise;
  }
  countdownPromise = new Promise((resolve) => {
    const disp = targetDisplay || activeTargetDisplay || screen.getPrimaryDisplay();
    const bounds = computeCountdownBounds(disp);

    if (!countdownWindow || countdownWindow.isDestroyed()) {
      countdownWindow = new BrowserWindow({
        ...bounds,
        frame: false,
        transparent: true,
        hasShadow: false,
        resizable: false,
        focusable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        backgroundColor: '#00000000',
        webPreferences: {
          preload: path.join(__dirname, '..', 'preload', 'countdown-preload.js'),
          contextIsolation: true,
          nodeIntegration: false
        }
      });
      platform.applyCaptureExclusion(countdownWindow, true);
      countdownWindow.setAlwaysOnTop(true, 'screen-saver');
      try { countdownWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
      countdownWindow.loadFile(path.join(__dirname, '..', 'renderer', 'countdown.html'));
    } else {
      countdownWindow.setBounds(bounds);
      platform.applyCaptureExclusion(countdownWindow, true);
    }

    const startTicks = () => {
      let current = seconds;
      countdownWindow.showInactive();
      countdownWindow.webContents.send('countdown:tick', current);
      const timer = setInterval(() => {
        current -= 1;
        if (current <= 0) {
          clearInterval(timer);
          if (countdownWindow && !countdownWindow.isDestroyed()) {
            countdownWindow.hide();
          }
          countdownPromise = null;
          resolve();
        } else if (countdownWindow && !countdownWindow.isDestroyed()) {
          countdownWindow.webContents.send('countdown:tick', current);
        }
      }, 1000);
    };

    if (countdownWindow.webContents.isLoading()) {
      countdownWindow.webContents.once('did-finish-load', startTicks);
    } else {
      startTicks();
    }
  });
  return countdownPromise;
}

function registerGlobalHotkeys(hotkeysOverride = null) {
  const s = store ? store.getSettings() : null;
  const hotkeys = hotkeysOverride || (s && s.hotkeys) || DEFAULT_HOTKEYS;
  return registerHotkeysWithRegistry(hotkeys, globalShortcut, sendRecordingCommand);
}

function getEffectivePlatformAdapter() {
  const override = process.env.QUICKCAST_SCREENSHOT_PLATFORM;
  if (process.env.QUICKCAST_SCREENSHOT_DIR && (override === 'darwin' || override === 'win32')) {
    return platform.getPlatformAdapter(override);
  }
  return platform;
}

async function checkAllPermissions() {
  const eff = getEffectivePlatformAdapter();
  const report = await eff.checkPermissions({
    systemPreferences,
    desktopCapturer,
    screenGrantedAtLaunch
  });
  if (screenGrantedAtLaunch === null && report && report.screen) {
    screenGrantedAtLaunch = Boolean(report.screen.granted || report.screen.preflightOk || report.screen.testCaptureOk);
  }
  return report;
}

function findRecoverablePaths(sessionId) {
  const tempDir = store.getTempDir();
  const flatWebm = path.join(tempDir, `${sessionId}.webm`);
  const flatMeta = path.join(tempDir, `${sessionId}.json`);
  if (fs.existsSync(flatWebm)) {
    return { webmPath: flatWebm, metaPath: flatMeta, sessionDir: null };
  }

  const legacyDir = store.getLegacyRecoveryDir();
  const nestedDir = path.join(legacyDir, sessionId);
  const nestedWebm = path.join(nestedDir, 'capture.webm');
  const nestedMeta = path.join(nestedDir, 'session.json');
  if (fs.existsSync(nestedWebm)) {
    return { webmPath: nestedWebm, metaPath: nestedMeta, sessionDir: nestedDir };
  }

  const legacyFlatWebm = path.join(legacyDir, `${sessionId}.webm`);
  const legacyFlatMeta = path.join(legacyDir, `${sessionId}.json`);
  if (fs.existsSync(legacyFlatWebm)) {
    return { webmPath: legacyFlatWebm, metaPath: legacyFlatMeta, sessionDir: null };
  }

  return null;
}

function cleanupRecoverablePaths(paths) {
  if (!paths) return;
  try {
    if (paths.webmPath && fs.existsSync(paths.webmPath)) fs.unlinkSync(paths.webmPath);
    if (paths.metaPath && fs.existsSync(paths.metaPath)) fs.unlinkSync(paths.metaPath);
    if (paths.sessionDir && fs.existsSync(paths.sessionDir)) {
      fs.rmSync(paths.sessionDir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup error
  }
}

function setupIPC() {
  ipcMain.handle('app:getBootstrap', async () => {
    const eff = getEffectivePlatformAdapter();
    const caps = eff.getCapabilities();
    const permissions = await checkAllPermissions();
    const settings = store.getSettings();
    const presets = store.getAllPresets();
    const library = store.listLibrary();
    return {
      version: app.getVersion(),
      platform: caps.platform,
      arch: process.arch,
      osRelease: os.release(),
      capabilities: caps,
      permissions,
      settings,
      presets,
      library
    };
  });

  ipcMain.handle('app:relaunch', () => {
    isQuitting = true;
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('app:markFirstRunComplete', () => {
    return store.updateSettings({ firstRunCompleted: true });
  });

  ipcMain.handle('app:checkForUpdates', async () => {
    const res = await checkForUpdates({
      currentVersion: app.getVersion(),
      platform: process.platform,
      isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE)
    });
    lastCheckedUpdate =
      res && res.ok && res.updateAvailable && res.asset && res.asset.downloadUrl ? res : null;
    return res;
  });

  ipcMain.handle('app:downloadAndInstallUpdate', async () => {
    if (activeUpdateController) {
      return { ok: false, error: 'An update download is already in progress.' };
    }
    if (lifecycleGuard.getStatus() !== 'idle' || activeExportController) {
      return { ok: false, error: 'Finish or stop your active recording or export before updating.' };
    }
    const controller = new AbortController();
    activeUpdateController = controller;
    try {
      let info = lastCheckedUpdate;
      if (!info || !info.asset || !info.asset.downloadUrl) {
        const checked = await checkForUpdates({
          currentVersion: app.getVersion(),
          platform: process.platform,
          isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE)
        });
        if (!checked.ok) {
          return { ok: false, error: checked.error || 'Could not resolve latest release.' };
        }
        if (!checked.updateAvailable) {
          lastCheckedUpdate = null;
          return { ok: false, error: 'QuickCast is already up to date.' };
        }
        lastCheckedUpdate = checked;
        info = checked;
      }

      return await downloadAndInstallUpdate({
        updateInfo: info,
        currentVersion: app.getVersion(),
        platform: process.platform,
        isPackaged: app.isPackaged,
        execPath: app.getPath('exe'),
        portableExecutableFile: process.env.PORTABLE_EXECUTABLE_FILE || '',
        pid: process.pid,
        signal: controller.signal,
        onProgress: (payload) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('update:progress', payload);
          }
        },
        onReadyToQuit: () => {
          setTimeout(() => {
            isQuitting = true;
            app.quit();
          }, 180);
        }
      });
    } finally {
      if (activeUpdateController === controller) {
        activeUpdateController = null;
      }
    }
  });

  ipcMain.handle('app:cancelUpdateDownload', () => {
    if (activeUpdateController) {
      activeUpdateController.abort();
      activeUpdateController = null;
      return { cancelled: true };
    }
    return { cancelled: false };
  });

  ipcMain.handle('app:openExternalUrl', async (_, url) => {
    if (!isTrustedRepoPageUrl(url)) {
      return { ok: false, error: 'Blocked untrusted external URL.' };
    }
    await shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle('permissions:check', () => checkAllPermissions());

  ipcMain.handle('permissions:request', async (_, kind) => {
    await platform.requestPermission(kind, { systemPreferences, desktopCapturer });
    return checkAllPermissions();
  });

  ipcMain.handle('permissions:resetScreen', async () => {
    await platform.resetScreenPermission({ systemPreferences, desktopCapturer });
    return checkAllPermissions();
  });

  ipcMain.handle('permissions:openSettings', async (_, kind) => {
    await platform.openPermissionSettings(kind, { shell });
    return true;
  });

  ipcMain.handle('settings:update', (_, patch) => {
    const updated = store.updateSettings(patch);
    if (Object.prototype.hasOwnProperty.call(patch, 'menuBarIcon')) {
      syncTrayEnabled(Boolean(updated.menuBarIcon));
    }
    return updated;
  });

  ipcMain.handle('settings:updateHotkeys', (_, hotkeys) => {
    const prev = store.getSettings().hotkeys || { ...DEFAULT_HOTKEYS };
    const result = registerGlobalHotkeys(hotkeys);
    if (!result.ok) {
      registerGlobalHotkeys(prev);
      return { ...result, hotkeys: prev };
    }
    const updated = store.updateSettings({ hotkeys: result.hotkeys });
    return { ok: true, hotkeys: updated.hotkeys, conflicts: [] };
  });

  ipcMain.handle('settings:resetHotkeys', () => {
    const defaults = { ...DEFAULT_HOTKEYS };
    const result = registerGlobalHotkeys(defaults);
    const updated = store.updateSettings({ hotkeys: defaults });
    return { ...result, hotkeys: updated.hotkeys };
  });

  ipcMain.handle('settings:pickSaveFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose QuickCast Save Folder',
      defaultPath: store.getSettings().saveFolder,
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths[0]) {
      return null;
    }
    const updated = store.updateSettings({ saveFolder: res.filePaths[0] });
    return updated.saveFolder;
  });

  ipcMain.handle('presets:saveCustom', (_, payload) => {
    store.saveCustomPreset(payload);
    return store.getAllPresets();
  });

  ipcMain.handle('presets:deleteCustom', (_, id) => {
    return store.deleteCustomPreset(id);
  });

  ipcMain.handle('capture:getSources', async (_, opts = {}) => {
    const types = Array.isArray(opts) ? opts : (opts && opts.types) || ['screen', 'window'];
    const wantsWindow = types.includes('window');
    const [rawSources, nativeWindows] = await Promise.all([
      desktopCapturer.getSources({
        types,
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: true
      }),
      wantsWindow
        ? platform
            .listWindows({
              screen,
              displays: getMappedDisplays(),
              userDataDir: app.getPath('userData')
            })
            .catch(() => null)
        : Promise.resolve(null)
    ]);

    const mapped = rawSources.map((s) => ({
      id: s.id,
      name: s.name,
      display_id: s.display_id,
      thumbnailDataUrl: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '',
      appIconDataUrl: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : ''
    }));

    const screenSources = mapped.filter((s) => !s.id.startsWith('window:'));
    const windowDesktopSources = mapped.filter((s) => s.id.startsWith('window:'));
    const mergedWindows = wantsWindow
      ? mergeNativeWindowsWithDesktopSources({
          nativeWindows,
          desktopSources: windowDesktopSources,
          ownPid: process.pid,
          ownWindowIds: getOwnWindowIdSet()
        })
      : [];

    return [...screenSources, ...mergedWindows];
  });

  ipcMain.handle('capture:getDisplays', () => {
    return getMappedDisplays();
  });

  ipcMain.handle('capture:selectRegion', (_, optsOrDisplayId) => {
    return openRegionSelector(optsOrDisplayId);
  });

  ipcMain.handle('capture:getWindowInfo', (_, sourceId) => {
    return platform.getWindowInfo(sourceId, {
      desktopCapturer,
      screen,
      displays: getMappedDisplays(),
      userDataDir: app.getPath('userData')
    });
  });

  ipcMain.handle('capture:setOutlinePreview', async (_, cfg = {}) => {
    const reason = (cfg && cfg.reason) || '';
    const target = cfg && cfg.visible
      ? {
          targetType: cfg.targetType || 'screen',
          sourceId: cfg.sourceId || '',
          displayId: cfg.displayId || '',
          region: cfg.region || null,
          ownerPid: cfg.ownerPid != null ? cfg.ownerPid : null,
          title: cfg.title || ''
        }
      : null;

    if (reason === 'hover') {
      outlineState.hoverTarget = target;
    } else if (reason === 'toggle') {
      outlineState.previewToggleOn = Boolean(cfg && cfg.visible && target);
      outlineState.selectedTarget = target;
    } else {
      outlineState.hoverTarget = null;
      outlineState.previewToggleOn = false;
      outlineState.selectedTarget = null;
    }
    return syncOutlineFromState();
  });

  ipcMain.handle('capture:checkSystemAudioSupport', () => {
    return getEffectivePlatformAdapter().checkSystemAudioSupport();
  });

  ipcMain.handle('recording:prepareUI', async (_, opts = {}) => {
    if (activeGuideSession && activeGuideSession.state !== 'idle') {
      throw new Error('Stop the active Guide capture session before starting a video recording.');
    }
    if (lifecycleGuard.getStatus() === 'finalizing') {
      throw new Error('Recording is currently finalizing.');
    }
    pendingDisplaySourceId = opts.sourceId || null;

    let windowBounds = opts.windowBounds || null;
    if (!windowBounds && typeof opts.sourceId === 'string' && opts.sourceId.startsWith('window:')) {
      const winInfo = await platform.getWindowInfo(opts.sourceId, {
        desktopCapturer,
        screen,
        displays: getMappedDisplays(),
        userDataDir: app.getPath('userData')
      });
      if (winInfo && winInfo.exists && typeof winInfo.x === 'number') {
        windowBounds = winInfo;
      }
    }

    activeTargetDisplay = resolveTargetDisplay({
      sourceId: opts.sourceId || '',
      sourceType: opts.sourceType || '',
      displayId: opts.displayId || '',
      displayBounds: opts.displayBounds || null,
      windowBounds,
      region: opts.region || null,
      displays: screen.getAllDisplays(),
      primaryDisplay: screen.getPrimaryDisplay(),
      getDisplayMatching: (rect) => screen.getDisplayMatching(rect)
    });

    recordingState = {
      status: opts.status || 'recording',
      elapsedSec: 0,
      micMuted: Boolean(opts.micMuted),
      cameraEnabled: Boolean(opts.cameraEnabled),
      cameraVisible: opts.cameraVisible !== false && Boolean(opts.cameraEnabled),
      annotatorDrawing: false,
      annotatorTool: annotatorState.tool || 'pen',
      annotatorLaserFade: Boolean(annotatorState.laserFade)
    };
    lifecycleGuard.setStatus(recordingState.status);
    createOrShowControlBar(activeTargetDisplay);
    createOrShowAnnotatorWindow({
      sourceType: opts.sourceType || 'screen',
      region: opts.region || null,
      displayObj: activeTargetDisplay
    });
    if (opts.cameraEnabled) {
      createOrShowBubbleWindow({
        deviceId: opts.cameraDeviceId || '',
        active: true,
        displayObj: activeTargetDisplay
      });
    } else {
      hideBubbleWindow();
    }
    if (opts.enableInputMonitor) {
      if (inputMonitor) {
        inputMonitor.stop();
        inputMonitor = null;
      }
      inputMonitor = platform.startInputMonitor(
        {
          systemPreferences,
          userDataDir: app.getPath('userData'),
          clickHighlight: opts.clickHighlight !== false,
          keystrokeOverlay: Boolean(opts.keystrokeOverlay),
          dpiAware: true,
          hwnd: opts.hwnd || null
        },
        (ev) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            let outEv = ev;
            if (
              process.platform === 'win32' &&
              ev &&
              ev.type === 'click' &&
              !Number.isFinite(ev.nx) &&
              Number.isFinite(ev.x) &&
              Number.isFinite(ev.y)
            ) {
              const dip = regionGeometry.physicalRectToDip(
                { physX: ev.x, physY: ev.y, physWidth: 1, physHeight: 1 },
                getMappedDisplays()
              );
              if (dip) {
                outEv = { ...ev, x: dip.x, y: dip.y };
              }
            }
            mainWindow.webContents.send('input:event', outEv);
          }
        }
      );
    }
    updateTrayMenu();
    outlineState.hoverTarget = null;
    outlineState.previewToggleOn = false;
    outlineState.recordingTarget = {
      targetType: opts.sourceType || 'screen',
      sourceId: opts.sourceId || '',
      displayId: opts.displayId || (activeTargetDisplay && String(activeTargetDisplay.id)) || '',
      region: opts.region || null,
      windowBounds,
      ownerPid: windowBounds && windowBounds.ownerPid != null ? windowBounds.ownerPid : null
    };
    syncOutlineFromState().catch(() => {});
    return true;
  });

  ipcMain.handle('recording:runCountdown', async (_, seconds = 3) => {
    await showCountdownWindow(seconds, activeTargetDisplay);
    return true;
  });

  ipcMain.handle('recording:setState', (_, patch) => {
    const prevStatus = recordingState.status;
    recordingState = { ...recordingState, ...patch };
    lifecycleGuard.setStatus(recordingState.status);
    if (controlBarWindow && !controlBarWindow.isDestroyed()) {
      controlBarWindow.webContents.send('controlbar:state', recordingState);
    }
    if (recordingState.status === 'idle' || recordingState.status === 'finalizing') {
      hideControlBar();
      hideBubbleWindow();
      hideAnnotatorWindow();
      outlineState.recordingTarget = null;
      outlineState.hoverTarget = null;
      outlineState.previewToggleOn = false;
      syncOutlineFromState().catch(() => {});
      if (inputMonitor) {
        inputMonitor.stop();
        inputMonitor = null;
      }
    } else if (
      recordingState.status !== prevStatus &&
      (recordingState.status === 'recording' || recordingState.status === 'paused' || recordingState.status === 'countdown')
    ) {
      syncOutlineFromState().catch(() => {});
    }
    updateTrayMenu();
    return recordingState;
  });

  ipcMain.handle('recording:initTemp', async (_, meta) => {
    return tempSessionManager.initSession(store.getTempDir(), meta);
  });

  ipcMain.handle('recording:appendChunk', (_, sessionId, chunkData) => {
    return tempSessionManager.appendChunk(sessionId, chunkData);
  });

  ipcMain.handle('recording:finalize', async (_, payload) => {
    const { sessionId, caseId, sourceName, sourceTitle, quality, chapters, durationHintSec, startedAt } = payload;
    return tempSessionManager.finalizeSession(sessionId, async (sess) => {
      recordingState = { ...recordingState, status: 'finalizing' };
      lifecycleGuard.setStatus('finalizing');
      hideControlBar();
      hideBubbleWindow();
      hideAnnotatorWindow();
      outlineState.recordingTarget = null;
      outlineState.hoverTarget = null;
      outlineState.previewToggleOn = false;
      syncOutlineFromState().catch(() => {});
      if (inputMonitor) {
        inputMonitor.stop();
        inputMonitor = null;
      }
      updateTrayMenu();

      const emitProgress = (pct) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ffmpeg:progress', { task: 'finalize', pct });
        }
      };
      emitProgress(0);

      try {
        const resolvedStartedAt = startedAt || (sess.meta && (sess.meta.startedAt || sess.meta.createdAt)) || null;
        const mp4Path = store.resolveRecordingOutputPath({
          caseId,
          startedAt: resolvedStartedAt
        });

        const settings = store.getSettings();
        const probe = await ffmpegService.finalizeRecording({
          webmPath: sess.webmPath,
          mp4Path,
          chapters: chapters || [],
          quality: quality || '1080p',
          fps: settings.fps || 30,
          encoderMode: settings.encoderMode || 'auto',
          onProgress: emitProgress
        });

        const id = `qc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const thumbPath = path.join(getThumbCacheDir(), `${id}.jpg`);
        await ffmpegService.generateThumbnail(mp4Path, thumbPath).catch(() => null);

        const stat = fs.statSync(mp4Path);
        const cleanCaseId = store.sanitizeCaseId(caseId);
        const entry = {
          id,
          filePath: mp4Path,
          fileName: path.basename(mp4Path),
          caseId: cleanCaseId,
          createdAt: new Date().toISOString(),
          durationSec: probe.durationSec || durationHintSec || 0,
          sizeBytes: stat.size,
          width: probe.width,
          height: probe.height,
          sourceName: sourceName || 'Display',
          sourceTitle: sourceTitle || sourceName || 'Display',
          chapters: chapters || [],
          thumbnailPath: fs.existsSync(thumbPath) ? thumbPath : ''
        };

        if (cleanCaseId) {
          store.writeSidecarTxt(mp4Path, {
            caseId: cleanCaseId,
            recordedAtIso: entry.createdAt,
            durationSec: entry.durationSec,
            sourceTitle: entry.sourceTitle,
            width: entry.width,
            height: entry.height,
            chapters: entry.chapters
          });
        }

        store.upsertRecording(entry);

        try {
          if (fs.existsSync(sess.webmPath)) fs.unlinkSync(sess.webmPath);
          if (fs.existsSync(sess.metaPath)) fs.unlinkSync(sess.metaPath);
        } catch {
          // ignore
        }

        emitProgress(100);
        return entry;
      } finally {
        recordingState = { ...recordingState, status: 'idle' };
        lifecycleGuard.setStatus('idle');
        activeTargetDisplay = null;
        updateTrayMenu();
      }
    });
  });

  ipcMain.handle('recording:abortTemp', async (_, sessionId) => {
    return tempSessionManager.abortSession(sessionId);
  });

  ipcMain.handle('recovery:check', () => {
    return listRecoverableSessions(
      [store.getTempDir(), store.getLegacyRecoveryDir()],
      tempSessionManager.activeSessions
    );
  });

  ipcMain.handle('recovery:recover', async (_, sessionId) => {
    const found = findRecoverablePaths(sessionId);
    if (!found) {
      throw new Error('Recoverable temp file no longer exists.');
    }
    let meta = {};
    if (found.metaPath && fs.existsSync(found.metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(found.metaPath, 'utf8'));
      } catch {
        // ignore
      }
    }

    const mp4Path = store.resolveRecordingOutputPath({
      caseId: meta.caseId,
      startedAt: meta.startedAt || meta.createdAt || null,
      suffix: ' - recovered'
    });

    const probe = await ffmpegService.finalizeRecording({
      webmPath: found.webmPath,
      mp4Path,
      chapters: meta.chapters || [],
      quality: meta.quality || '1080p',
      onProgress: (pct) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('ffmpeg:progress', { task: 'recover', pct });
        }
      }
    });

    const id = `qc-rec-${Date.now()}`;
    const thumbPath = path.join(getThumbCacheDir(), `${id}.jpg`);
    await ffmpegService.generateThumbnail(mp4Path, thumbPath).catch(() => null);
    const stat = fs.statSync(mp4Path);
    const cleanCaseId = store.sanitizeCaseId(meta.caseId);

    const entry = {
      id,
      filePath: mp4Path,
      fileName: path.basename(mp4Path),
      caseId: cleanCaseId,
      createdAt: meta.createdAt || new Date().toISOString(),
      durationSec: probe.durationSec,
      sizeBytes: stat.size,
      width: probe.width,
      height: probe.height,
      sourceName: meta.sourceName || 'Recovered Recording',
      sourceTitle: meta.sourceTitle || 'Recovered Recording',
      chapters: meta.chapters || [],
      thumbnailPath: fs.existsSync(thumbPath) ? thumbPath : ''
    };
    if (cleanCaseId) {
      store.writeSidecarTxt(mp4Path, {
        caseId: cleanCaseId,
        recordedAtIso: entry.createdAt,
        durationSec: entry.durationSec,
        sourceTitle: entry.sourceTitle,
        width: entry.width,
        height: entry.height,
        chapters: entry.chapters
      });
    }
    store.upsertRecording(entry);
    cleanupRecoverablePaths(found);
    return entry;
  });

  ipcMain.handle('recovery:discard', (_, sessionId) => {
    const found = findRecoverablePaths(sessionId);
    cleanupRecoverablePaths(found);
    return true;
  });

  ipcMain.handle('bubble:updateConfig', (_, cfg) => {
    const patch = {};
    if (cfg.size) patch.bubbleSize = cfg.size;
    if (cfg.corner) {
      patch.bubbleCorner = cfg.corner;
      patch.bubblePosition = null;
    }
    if (typeof cfg.mirrored === 'boolean') patch.bubbleMirrored = cfg.mirrored;
    if (typeof cfg.visible === 'boolean') patch.bubbleVisible = cfg.visible;
    const updated = store.updateSettings(patch);
    if (cfg.previewActive) {
      createOrShowBubbleWindow({ deviceId: cfg.deviceId || '', active: true });
    } else if (bubbleWindow && !bubbleWindow.isDestroyed() && bubbleWindow.isVisible()) {
      createOrShowBubbleWindow({ deviceId: cfg.deviceId || '', active: true });
    }
    broadcastBubbleGeometry();
    return updated;
  });

  ipcMain.handle('bubble:setActive', (_, active) => {
    if (active) {
      const s = store.getSettings();
      createOrShowBubbleWindow({ deviceId: s.lastUsed.cameraDeviceId || '', active: true });
    } else {
      hideBubbleWindow();
    }
    return true;
  });

  ipcMain.handle('bubble:setPreview', (_, active, cfg = {}) => {
    const s = store.getSettings();
    const displayObj = cfg.displayId
      ? screen.getAllDisplays().find((d) => String(d.id) === String(cfg.displayId)) || null
      : null;
    if (active) {
      store.updateSettings({ bubbleVisible: true });
      createOrShowBubbleWindow({
        deviceId: cfg.deviceId || s.lastUsed.cameraDeviceId || '',
        active: true,
        displayObj
      });
    } else {
      hideBubbleWindow();
    }
    return true;
  });

  ipcMain.on('bubble:dragDelta', (_, { dx, dy }) => {
    if (!bubbleWindow || bubbleWindow.isDestroyed()) return;
    const b = bubbleWindow.getBounds();
    bubbleWindow.setPosition(Math.round(b.x + dx), Math.round(b.y + dy));
    broadcastBubbleGeometry();
  });

  ipcMain.on('bubble:dragEnd', () => {
    if (!bubbleWindow || bubbleWindow.isDestroyed()) return;
    const b = bubbleWindow.getBounds();
    store.updateSettings({ bubblePosition: { x: b.x, y: b.y } });
    broadcastBubbleGeometry();
  });

  ipcMain.on('bubble:setSize', (_, size) => {
    const updated = store.updateSettings({ bubbleSize: size });
    if (bubbleWindow && !bubbleWindow.isDestroyed()) {
      const b = bubbleWindow.getBounds();
      const winSize = getBubblePxSize(updated.bubbleSize) + 24;
      bubbleWindow.setBounds({ x: b.x, y: b.y, width: winSize, height: winSize });
      bubbleWindow.webContents.send('bubble:config', {
        size: updated.bubbleSize,
        pxSize: getBubblePxSize(updated.bubbleSize),
        mirrored: updated.bubbleMirrored,
        visible: updated.bubbleVisible,
        active: true
      });
      broadcastBubbleGeometry();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('bubble:geometry', { size: updated.bubbleSize });
    }
  });

  ipcMain.on('bubble:toggleMirror', () => {
    const s = store.getSettings();
    const updated = store.updateSettings({ bubbleMirrored: !s.bubbleMirrored });
    if (bubbleWindow && !bubbleWindow.isDestroyed()) {
      bubbleWindow.webContents.send('bubble:config', {
        size: updated.bubbleSize,
        pxSize: getBubblePxSize(updated.bubbleSize),
        mirrored: updated.bubbleMirrored,
        visible: updated.bubbleVisible,
        active: true
      });
    }
    broadcastBubbleGeometry();
  });

  ipcMain.on('bubble:hide', () => {
    store.updateSettings({ bubbleVisible: false });
    recordingState.cameraVisible = false;
    hideBubbleWindow();
    if (controlBarWindow && !controlBarWindow.isDestroyed()) {
      controlBarWindow.webContents.send('controlbar:state', recordingState);
    }
    broadcastBubbleGeometry();
  });

  ipcMain.on('controlbar:dragDelta', (_, { dx, dy }) => {
    if (!controlBarWindow || controlBarWindow.isDestroyed()) return;
    const b = controlBarWindow.getBounds();
    controlBarWindow.setPosition(Math.round(b.x + dx), Math.round(b.y + dy));
  });

  ipcMain.on('annotator:exitDraw', () => {
    setAnnotatorDrawMode(false);
  });

  ipcMain.on('controlbar:action', (_, action) => {
    if (activeGuideSession && activeGuideSession.state !== 'idle') {
      if (action === 'toggle-pause') {
        activeGuideSession.togglePause();
        return;
      }
      if (action === 'stop') {
        stopGuideSessionAndNotify().catch(() => {});
        return;
      }
    }
    if (action === 'toggleDraw') {
      setAnnotatorDrawMode(!annotatorState.drawing);
      return;
    }
    if (typeof action === 'string' && action.startsWith('annotatorTool:')) {
      const tool = action.split(':')[1];
      if (tool === 'pen' || tool === 'arrow' || tool === 'box') {
        annotatorState.tool = tool;
        if (!annotatorState.drawing) {
          setAnnotatorDrawMode(true);
        } else {
          broadcastAnnotatorState();
        }
      }
      return;
    }
    if (action === 'annotatorLaser') {
      annotatorState.laserFade = !annotatorState.laserFade;
      broadcastAnnotatorState();
      return;
    }
    if (action === 'annotatorUndo' || action === 'annotatorClear') {
      if (annotatorWindow && !annotatorWindow.isDestroyed()) {
        annotatorWindow.webContents.send('annotator:command', {
          action: action === 'annotatorUndo' ? 'undo' : 'clear'
        });
      }
      return;
    }
    if (action === 'toggle-camera') {
      const s = store.getSettings();
      const nextVis = !s.bubbleVisible;
      store.updateSettings({ bubbleVisible: nextVis });
      recordingState.cameraVisible = nextVis;
      if (nextVis && recordingState.cameraEnabled) {
        createOrShowBubbleWindow({ deviceId: s.lastUsed.cameraDeviceId || '', active: true });
      } else {
        hideBubbleWindow();
      }
      if (controlBarWindow && !controlBarWindow.isDestroyed()) {
        controlBarWindow.webContents.send('controlbar:state', recordingState);
      }
      broadcastBubbleGeometry();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('recording:command', { action });
    }
  });

  ipcMain.handle('library:list', () =>
    syncLibraryFolder({ store, ffmpegService, thumbCacheDir: getThumbCacheDir() })
  );

  ipcMain.handle('library:syncFolder', () =>
    syncLibraryFolder({ store, ffmpegService, thumbCacheDir: getThumbCacheDir() })
  );

  ipcMain.handle('library:pickImportFiles', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import MP4 Recordings',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'MP4 Video', extensions: ['mp4'] }]
    });
    if (res.canceled || !Array.isArray(res.filePaths)) return [];
    return res.filePaths;
  });

  ipcMain.handle('library:importFiles', (_, filePaths) =>
    importMp4Files({ filePaths, store, ffmpegService, thumbCacheDir: getThumbCacheDir() })
  );

  ipcMain.handle('library:rename', (_, { id, newName, caseId }) => {
    return store.renameRecording(id, newName, caseId);
  });

  ipcMain.handle('library:delete', (_, id) => {
    return store.deleteRecording(id);
  });

  ipcMain.handle('library:updateMeta', (_, { id, patch }) => {
    const updated = store.updateRecording(id, patch);
    if (updated && (updated.caseId || fs.existsSync(updated.filePath.replace(/\.mp4$/i, '.txt')))) {
      store.writeSidecarTxt(updated.filePath, {
        caseId: updated.caseId,
        recordedAtIso: updated.createdAt,
        durationSec: updated.durationSec,
        sourceTitle: updated.sourceTitle || updated.sourceName,
        width: updated.width,
        height: updated.height,
        chapters: updated.chapters || []
      });
    }
    return updated;
  });

  ipcMain.handle('share:copyFile', async (_, filePath) => {
    return platform.copyFileToClipboard(filePath, clipboard);
  });

  ipcMain.handle('share:copyPath', (_, filePath) => {
    clipboard.writeText(filePath);
    return true;
  });

  ipcMain.handle('share:revealInFinder', (_, filePath) => {
    return platform.revealInFileManager(filePath, shell);
  });

  ipcMain.handle('editor:probe', (_, filePath) => ffmpegService.probeMedia(filePath));

  ipcMain.handle('editor:getWaveform', (_, filePath, buckets = 160) =>
    ffmpegService.getWaveform(filePath, buckets)
  );

  ipcMain.handle('editor:detectSilences', (_, payload) => ffmpegService.detectSilences(payload));

  ipcMain.handle('editor:export', async (_, payload) => {
    const { recordingId, inputPath, trimStart, trimEnd, cuts, keptIntervals, blurs, crop, chapters, preset } = payload;
    const dir = path.dirname(inputPath);
    const origBase = path.basename(inputPath, path.extname(inputPath));
    const suffix = preset === 'email' ? ' - edited (email)' : ' - edited';
    const outputPath = store.uniqueFilePath(dir, `${origBase}${suffix}`, '.mp4');

    const controller = new AbortController();
    activeExportController = controller;

    const settings = store.getSettings();
    let result;
    try {
      result = await ffmpegService.exportEditedVideo({
        inputPath,
        outputPath,
        trimStart,
        trimEnd,
        cuts,
        keptIntervals,
        blurs,
        crop,
        chapters,
        preset,
        fps: settings.fps || 30,
        encoderMode: settings.encoderMode || 'auto',
        signal: controller.signal,
        onProgress: (pct) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('ffmpeg:progress', { task: 'export', pct });
          }
        }
      });
    } catch (err) {
      if (err && (err.cancelled || err.name === 'AbortError')) {
        return { cancelled: true };
      }
      throw err;
    } finally {
      if (activeExportController === controller) {
        activeExportController = null;
      }
    }

    const orig = recordingId ? store.getRecordingById(recordingId) : null;
    const probe = await ffmpegService.probeMedia(outputPath);
    const newId = `qc-edit-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const thumbPath = path.join(getThumbCacheDir(), `${newId}.jpg`);
    await ffmpegService.generateThumbnail(outputPath, thumbPath).catch(() => null);

    const entry = {
      id: newId,
      filePath: outputPath,
      fileName: path.basename(outputPath),
      caseId: orig ? orig.caseId : '',
      createdAt: new Date().toISOString(),
      durationSec: probe.durationSec,
      sizeBytes: result.sizeBytes,
      width: probe.width,
      height: probe.height,
      sourceName: orig ? orig.sourceName : 'Edited Clip',
      sourceTitle: orig ? orig.sourceTitle : 'Edited Clip',
      chapters: probe.chapters || [],
      thumbnailPath: fs.existsSync(thumbPath) ? thumbPath : ''
    };

    if (entry.caseId) {
      store.writeSidecarTxt(outputPath, {
        caseId: entry.caseId,
        recordedAtIso: entry.createdAt,
        durationSec: entry.durationSec,
        sourceTitle: entry.sourceTitle,
        width: entry.width,
        height: entry.height,
        chapters: entry.chapters
      });
    }
    store.upsertRecording(entry);

    return {
      entry,
      warning: result.warning || null,
      usedStreamCopy: result.usedStreamCopy
    };
  });

  ipcMain.handle('editor:exportGif', async (_, payload) => {
    const { inputPath, trimStart, trimEnd, cuts, keptIntervals, blurs, crop } = payload;
    const dir = path.dirname(inputPath);
    const origBase = path.basename(inputPath, path.extname(inputPath));
    const outputPath = store.uniqueFilePath(dir, `${origBase} - clip`, '.gif');

    const controller = new AbortController();
    activeExportController = controller;

    try {
      const res = await ffmpegService.exportGif({
        inputPath,
        outputPath,
        trimStart,
        trimEnd,
        cuts,
        keptIntervals,
        blurs,
        crop,
        signal: controller.signal,
        onProgress: (pct) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('ffmpeg:progress', { task: 'gif', pct });
          }
        }
      });
      return res;
    } catch (err) {
      if (err && (err.cancelled || err.name === 'AbortError')) {
        return { cancelled: true };
      }
      throw err;
    } finally {
      if (activeExportController === controller) {
        activeExportController = null;
      }
    }
  });

  ipcMain.handle('editor:cancelExport', () => {
    if (activeExportController) {
      activeExportController.abort();
      activeExportController = null;
      return { cancelled: true };
    }
    return { cancelled: false };
  });

  function ensureGuideStores() {
    if (!guideStore) guideStore = new GuideStore(app.getPath('userData'));
    if (!secretStore) secretStore = new SecretStore(app.getPath('userData'), safeStorage);
    return { guideStore, secretStore };
  }

  function assertGuideAllowed() {
    if (!guideEntitlements.canUseGuideMode()) {
      throw new Error('Guide Mode is unavailable.');
    }
  }

  function getGuideOverlayBounds() {
    const rects = [];
    for (const win of [controlBarWindow, bubbleWindow, countdownWindow, annotatorWindow]) {
      if (win && !win.isDestroyed() && win.isVisible()) {
        rects.push(win.getBounds());
      }
    }
    for (const win of captureOutlineWindows.values()) {
      if (win && !win.isDestroyed() && win.isVisible()) rects.push(win.getBounds());
    }
    for (const win of regionSelectorWindows.values()) {
      if (win && !win.isDestroyed() && win.isVisible()) rects.push(win.getBounds());
    }
    return rects;
  }

  async function captureDisplayRgbaFromElectron(disp) {
    const sf = (disp && disp.scaleFactor) || 1;
    const w = Math.max(1, Math.round(((disp && disp.bounds && disp.bounds.width) || 1280) * sf));
    const h = Math.max(1, Math.round(((disp && disp.bounds && disp.bounds.height) || 800) * sf));
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: w, height: h }
    });
    const match = sources.find((s) => String(s.display_id) === String(disp && disp.id)) || sources[0];
    if (!match || !match.thumbnail || match.thumbnail.isEmpty()) return null;
    const size = match.thumbnail.getSize();
    const bgra = match.thumbnail.toBitmap();
    return { width: size.width, height: size.height, data: bgraToRgba(bgra) };
  }

  async function renderHtmlToPdfBuffer(html) {
    const win = new BrowserWindow({
      show: false,
      width: 900,
      height: 1100,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false
      }
    });
    try {
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      return await win.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 }
      });
    } finally {
      if (!win.isDestroyed()) win.destroy();
    }
  }

  ipcMain.handle('guide:list', (_, query) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.listGuides(query || '');
  });

  ipcMain.handle('guide:get', (_, guideId) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.getGuide(guideId);
  });

  ipcMain.handle('guide:update', (_, { guideId, patch }) => {
    assertGuideAllowed();
    const safePatch = patch && typeof patch === 'object' ? { ...patch } : {};
    delete safePatch.rawSteps;
    delete safePatch.id;
    delete safePatch.schemaVersion;
    delete safePatch.createdAt;
    return ensureGuideStores().guideStore.updateGuide(guideId, safePatch);
  });

  ipcMain.handle('guide:rename', (_, { guideId, title }) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.renameGuide(guideId, title);
  });

  ipcMain.handle('guide:duplicate', (_, guideId) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.duplicateGuide(guideId);
  });

  ipcMain.handle('guide:delete', (_, guideId) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.deleteGuide(guideId);
  });

  ipcMain.handle('guide:listAssets', (_, guideId) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.listAssetFiles(guideId);
  });

  ipcMain.handle('guide:resolveAssetUrl', (_, { guideId, relPath }) => {
    assertGuideAllowed();
    if (!relPath) return '';
    const abs = ensureGuideStores().guideStore.resolveAssetPath(guideId, relPath);
    return pathToFileURL(abs).href;
  });

  ipcMain.handle('guide:startCapture', (_, opts = {}) => {
    assertGuideAllowed();
    if (lifecycleGuard.getStatus() !== 'idle') {
      throw new Error('Stop the active video recording before starting Guide Mode.');
    }
    if (activeGuideSession && activeGuideSession.state !== 'idle') {
      throw new Error('A Guide capture session is already active.');
    }
    const { guideStore: gs } = ensureGuideStores();
    const captureSource = new NativeCaptureSource({
      platform,
      systemPreferences,
      userDataDir: app.getPath('userData'),
      screen
    });

    activeGuideSession = new GuideCaptureSession({
      guideStore: gs,
      captureSource,
      getClickContext: (x, y) => platform.getClickContext(x, y, {
        userDataDir: app.getPath('userData'),
        screen
      }),
      getDisplayForPoint: (x, y) => screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }),
      captureDisplayRgba: captureDisplayRgbaFromElectron,
      getOverlayBounds: getGuideOverlayBounds,
      ownPid: process.pid,
      onStateChange: (payload) => {
        if (controlBarWindow && !controlBarWindow.isDestroyed()) {
          controlBarWindow.webContents.send('controlbar:state', payload);
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('guide:captureState', payload);
        }
      },
      onWarning: (msg) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('guide:captureState', {
            ...(activeGuideSession ? activeGuideSession.getStatePayload() : {}),
            warning: msg
          });
        }
      }
    });

    const guide = activeGuideSession.start({
      title: opts.title || 'New Guide',
      caseId: opts.caseId || ''
    });
    createOrShowControlBar(screen.getPrimaryDisplay(), 360);
    if (controlBarWindow && !controlBarWindow.isDestroyed()) {
      controlBarWindow.webContents.send('controlbar:state', activeGuideSession.getStatePayload());
    }
    return guide;
  });

  ipcMain.handle('guide:pauseCapture', () => {
    if (!activeGuideSession || activeGuideSession.state === 'idle') return null;
    activeGuideSession.togglePause();
    return activeGuideSession.getStatePayload();
  });

  ipcMain.handle('guide:stopCapture', async () => {
    return stopGuideSessionAndNotify();
  });

  ipcMain.handle('guide:saveNarration', async (_, { guideId, uint8Array }) => {
    assertGuideAllowed();
    if (!uint8Array || !uint8Array.length) {
      throw new Error('No narration audio provided.');
    }
    const gs = ensureGuideStores().guideStore;
    const rel = 'assets/narration.webm';
    const abs = gs.resolveAssetPath(guideId, rel);
    fs.writeFileSync(abs, Buffer.from(uint8Array));
    const transcript = await new NullTranscriptionProvider().transcribe(abs);
    const patch = { narrationAudioPath: rel };
    if (typeof transcript === 'string' && transcript.trim()) {
      patch.narrationText = transcript.trim();
    }
    return gs.updateGuide(guideId, patch);
  });

  ipcMain.handle('guide:addManualStep', (_, { guideId, stepData }) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.addManualStep(guideId, stepData);
  });

  ipcMain.handle('guide:deleteSmartStep', (_, { guideId, stepId }) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.deleteSmartStep(guideId, stepId);
  });

  ipcMain.handle('guide:reorderSteps', (_, { guideId, orderedIds }) => {
    assertGuideAllowed();
    return ensureGuideStores().guideStore.reorderSmartSteps(guideId, orderedIds);
  });

  ipcMain.handle('guide:updateStepBlur', (_, { guideId, stepId, regions }) => {
    assertGuideAllowed();
    const gs = ensureGuideStores().guideStore;
    const guide = gs.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const guideDir = gs.getGuideDir(guideId);
    const list = Array.isArray(guide.smartSteps)
      ? [...guide.smartSteps]
      : (guide.rawSteps || []).map((s) => ({ ...s, sourceStepId: s.id }));
    const idx = list.findIndex((s) => s.id === stepId);
    if (idx === -1) throw new Error('Step not found.');
    const rawStep = (guide.rawSteps || []).find((r) => r.id === (list[idx].sourceStepId || list[idx].id));
    const cleanRegions = Array.isArray(regions) ? regions : [];
    const updatedStep = rerenderStepImage(guideDir, {
      ...list[idx],
      redactionRegions: cleanRegions,
      redacted: Boolean((rawStep && rawStep.redacted) || cleanRegions.length > 0)
    });
    list[idx] = updatedStep;
    return gs.updateGuide(guideId, { smartSteps: list });
  });

  ipcMain.handle('guide:processLocal', async (_, guideId) => {
    assertGuideAllowed();
    const gs = ensureGuideStores().guideStore;
    const guide = gs.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const s = store.getSettings();
    const threshold = (s.guideMode && s.guideMode.duplicateThreshold) || 0.025;
    const provider = new LocalSmartStepsProvider({ duplicateThreshold: threshold });
    const res = await provider.process(guide, { guideDir: gs.getGuideDir(guideId), duplicateThreshold: threshold });
    const validated = validateSmartResult(res, guide.rawSteps || []);
    if (!validated.ok) throw new Error(validated.error);
    const updated = applySmartResultToGuide(guide, validated.data, {
      route: 'local',
      provider: 'local-heuristics',
      processedAt: new Date().toISOString()
    });
    return gs.saveGuide(updated);
  });

  ipcMain.handle('guide:exportPromptBundle', async (_, guideId) => {
    assertGuideAllowed();
    const gs = ensureGuideStores().guideStore;
    const guide = gs.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Folder for AI Prompt Bundle',
      defaultPath: store.getSettings().saveFolder,
      properties: ['openDirectory', 'createDirectory']
    });
    if (res.canceled || !res.filePaths[0]) return { cancelled: true };
    const outDir = path.join(res.filePaths[0], `${buildGuideExportBaseName(guide)} - Prompt Bundle`);
    return exportPromptBundle(guide, gs.getGuideDir(guideId), outDir);
  });

  ipcMain.handle('guide:previewPromptImport', async (_, guideId) => {
    assertGuideAllowed();
    const gs = ensureGuideStores().guideStore;
    const guide = gs.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Smart Steps JSON',
      properties: ['openFile'],
      filters: [{ name: 'JSON Files', extensions: ['json'] }]
    });
    if (res.canceled || !res.filePaths[0]) return { cancelled: true };
    const rawText = fs.readFileSync(res.filePaths[0], 'utf8');
    return previewPromptImport(guide, rawText);
  });

  ipcMain.handle('guide:applyPromptImport', (_, { guideId, validated }) => {
    assertGuideAllowed();
    return applyPromptImport(ensureGuideStores().guideStore, guideId, validated);
  });

  ipcMain.handle('guide:processApi', async (_, guideId) => {
    assertGuideAllowed();
    const { guideStore: gs, secretStore: ss } = ensureGuideStores();
    let guide = gs.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');

    const cfg = (store.getSettings() && store.getSettings().guideMode) || {};
    const providerId = cfg.aiProvider || 'gemini';
    const apiKey = ss.getKey(providerId);
    if (!apiKey) {
      throw new Error(`No API key saved for ${providerId}. Add your key in Settings -> Guide Mode.`);
    }

    try {
      const apiProvider = new ApiSmartStepsProvider({
        provider: providerId,
        baseUrl: cfg.aiBaseUrl,
        model: cfg.aiModel,
        apiKey
      });
      const res = await apiProvider.process(guide, { guideDir: gs.getGuideDir(guideId) });
      const validated = validateSmartResult(res, guide.rawSteps || []);
      if (!validated.ok) throw new Error(validated.error);
      const updated = applySmartResultToGuide(guide, validated.data, {
        route: 'api',
        provider: providerId,
        model: apiProvider.model,
        processedAt: new Date().toISOString()
      });
      return { ok: true, guide: gs.saveGuide(updated) };
    } catch (err) {
      // Fall back to Route A if smartSteps is null so guide remains complete & exportable
      if (!guide.smartSteps && guide.rawSteps.length > 0) {
        const local = new LocalSmartStepsProvider({ duplicateThreshold: cfg.duplicateThreshold || 0.025 });
        const localRes = await local.process(guide, { guideDir: gs.getGuideDir(guideId) });
        const localVal = validateSmartResult(localRes, guide.rawSteps);
        if (localVal.ok) {
          guide = gs.saveGuide(applySmartResultToGuide(guide, localVal.data, {
            route: 'local',
            provider: 'local-heuristics',
            processedAt: new Date().toISOString()
          }));
        }
      }
      return { ok: false, error: err.message, guide };
    }
  });

  ipcMain.handle('guide:getProviderHelp', () => PROVIDER_CATALOG);

  ipcMain.handle('guide:getApiKeyStatus', (_, providerId) => {
    const { secretStore: ss } = ensureGuideStores();
    return {
      encryptionAvailable: ss.isAvailable(),
      hasKey: ss.hasKey(providerId || 'gemini')
    };
  });

  ipcMain.handle('guide:setApiKey', (_, { provider, apiKey }) => {
    const { secretStore: ss } = ensureGuideStores();
    return { ok: ss.setKey(provider || 'gemini', apiKey), hasKey: ss.hasKey(provider || 'gemini') };
  });

  ipcMain.handle('guide:clearApiKey', (_, provider) => {
    const { secretStore: ss } = ensureGuideStores();
    ss.clearKey(provider || 'gemini');
    return { ok: true, hasKey: false };
  });

  ipcMain.handle('guide:testApiKey', async (_, payload = {}) => {
    const { secretStore: ss } = ensureGuideStores();
    const key = payload.apiKey && String(payload.apiKey).trim()
      ? String(payload.apiKey).trim()
      : ss.getKey(payload.provider || 'gemini');
    return testProviderKey({
      provider: payload.provider || 'gemini',
      baseUrl: payload.baseUrl || '',
      model: payload.model || '',
      apiKey: key
    });
  });

  ipcMain.handle('guide:openProviderKeyPage', async (_, url) => {
    if (!isTrustedProviderKeyUrl(url)) {
      return { ok: false, error: 'Blocked untrusted provider URL.' };
    }
    await shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle('guide:exportHtml', async (_, guideId) => {
    assertGuideAllowed();
    const gs = ensureGuideStores().guideStore;
    const guide = gs.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const defaultPath = path.join(store.getSettings().saveFolder, `${buildGuideExportBaseName(guide)}.html`);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Guide as HTML',
      defaultPath,
      filters: [{ name: 'HTML Document', extensions: ['html'] }]
    });
    if (res.canceled || !res.filePath) return { cancelled: true };
    return exportGuideHtml(guide, gs.getGuideDir(guideId), res.filePath);
  });

  ipcMain.handle('guide:exportPdf', async (_, guideId) => {
    assertGuideAllowed();
    const gs = ensureGuideStores().guideStore;
    const guide = gs.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const defaultPath = path.join(store.getSettings().saveFolder, `${buildGuideExportBaseName(guide)}.pdf`);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Guide as PDF',
      defaultPath,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
    });
    if (res.canceled || !res.filePath) return { cancelled: true };
    return exportGuidePdf(guide, gs.getGuideDir(guideId), res.filePath, renderHtmlToPdfBuffer);
  });

  ipcMain.handle('guide:exportMarkdownZip', async (_, guideId) => {
    assertGuideAllowed();
    const gs = ensureGuideStores().guideStore;
    const guide = gs.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const defaultPath = path.join(store.getSettings().saveFolder, `${buildGuideExportBaseName(guide)}.zip`);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Guide as Markdown (.zip)',
      defaultPath,
      filters: [{ name: 'ZIP Archive', extensions: ['zip'] }]
    });
    if (res.canceled || !res.filePath) return { cancelled: true };
    return exportGuideMarkdownZip(guide, gs.getGuideDir(guideId), res.filePath);
  });

  ipcMain.handle('guide:getSkillDefaults', (_, guideId) => {
    assertGuideAllowed();
    const guide = ensureGuideStores().guideStore.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    return buildSkillMetadataDefaults(guide);
  });

  ipcMain.handle('guide:exportSkillMd', async (_, { guideId, overrides }) => {
    assertGuideAllowed();
    const guide = ensureGuideStores().guideStore.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const defaultPath = path.join(store.getSettings().saveFolder, `${buildGuideExportBaseName(guide)}-SKILL.md`);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Guide as SKILL.md',
      defaultPath,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    });
    if (res.canceled || !res.filePath) return { cancelled: true };
    return exportGuideSkillMd(guide, res.filePath, overrides);
  });
}

async function stopGuideSessionAndNotify() {
  if (!activeGuideSession || activeGuideSession.state === 'idle') return null;
  const s = store ? store.getSettings() : null;
  const threshold = (s && s.guideMode && s.guideMode.duplicateThreshold) || 0.025;
  const finished = await activeGuideSession.stop({ duplicateThreshold: threshold });
  hideControlBar();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('guide:captureStopped', finished);
    mainWindow.show();
  }
  return finished;
}

if (gotSingleInstanceLock) {
  app.whenReady().then(async () => {
    app.setName('QuickCast');
    store = new LocalStore(app.getPath('userData'));

    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
        const chosen =
          sources.find((s) => s.id === pendingDisplaySourceId) ||
          sources.find((s) => s.id.startsWith('screen:')) ||
          sources[0];
        if (!chosen) {
          callback({});
          return;
        }
        callback({
          video: chosen,
          audio: request.audioRequested ? 'loopback' : undefined
        });
      } catch {
        callback({});
      }
    });

    buildAppMenu();
    setupIPC();
    createMainWindow();
    registerGlobalHotkeys();

    const syncOutlineOnDisplayEvent = () => {
      syncOutlineFromState().catch(() => {});
    };
    screen.on('display-added', syncOutlineOnDisplayEvent);
    screen.on('display-removed', syncOutlineOnDisplayEvent);
    screen.on('display-metrics-changed', syncOutlineOnDisplayEvent);

    if (process.platform === 'darwin' && store.getSettings().menuBarIcon) {
      syncTrayEnabled(true);
    }

    if (process.env.ELECTRON_SMOKE_TEST === '1') {
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          const perms = await checkAllPermissions();
          const displays = screen.getAllDisplays().length;
          console.log(
            JSON.stringify({
              smokeTest: 'ok',
              platform: process.platform,
              appName: app.getName(),
              displays,
              permissions: {
                screen: perms.screen.status,
                camera: perms.camera.status,
                microphone: perms.microphone.status
              }
            })
          );
          setTimeout(() => {
            isQuitting = true;
            app.quit();
          }, 500);
        } catch (err) {
          console.error('SMOKE_TEST_FAIL:', err);
          process.exit(1);
        }
      });
    }

    if (process.env.QUICKCAST_SCREENSHOT_DIR) {
      const captureScript = path.resolve(__dirname, '..', '..', 'scripts', 'capture-screenshots.js');
      if (fs.existsSync(captureScript)) {
        const { runScreenshotCapture } = require(captureScript);
        runScreenshotCapture({
          app,
          mainWindow,
          createOrShowControlBar,
          hideControlBar,
          getControlBarWindow: () => controlBarWindow,
          setRecordingState: (next) => {
            recordingState = { ...recordingState, ...next };
          },
          ffmpegService,
          markQuitting: () => {
            isQuitting = true;
          }
        });
      }
    }
  });

  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    } else if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    if (activeGuideSession && activeGuideSession.state !== 'idle') {
      if (activeGuideSession.timer) {
        clearInterval(activeGuideSession.timer);
        activeGuideSession.timer = null;
      }
      try { activeGuideSession.captureSource.stop(); } catch {}
    }
    if (inputMonitor) {
      inputMonitor.stop();
      inputMonitor = null;
    }
    if (activeExportController) {
      activeExportController.abort();
      activeExportController = null;
    }
    if (activeUpdateController) {
      activeUpdateController.abort();
      activeUpdateController = null;
    }
    ffmpegService.killAllActiveProcesses();
    tempSessionManager.closeAll();
    if (tray) {
      tray.destroy();
      tray = null;
    }
    destroyAuxiliaryWindows();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || !store || !store.getSettings().menuBarIcon) {
      app.quit();
    }
  });
}
