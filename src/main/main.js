'use strict';

const fs = require('fs');
const path = require('path');
const {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  dialog,
  screen,
  globalShortcut,
  Tray,
  Menu,
  clipboard,
  shell,
  session,
  nativeImage,
} = require('electron');

const { LocalStore, DEFAULT_HOTKEYS, writeJsonAtomic, readJsonSafe } = require('./store');
const ffmpegService = require('./ffmpegService');
const sharingService = require('./sharingService');
const { InputOverlayHelper } = require('./inputOverlayHelper');
const updateService = require('./updateService');

// Prevent Chromium from throttling our offscreen compositor canvas when minimized/backgrounded
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let store = null;
let mainWin = null;
let controlBarWin = null;
let bubbleWin = null;
let annotateWin = null;
let annotateDrawActive = false;
let tray = null;
let inputHelper = null;
let isQuitting = false;
let hotkeyRegistrationStatus = { ok: [], failed: [] };

let pendingDisplayRequest = {
  sourceId: null,
  includeSystemAudio: false,
};

let activeRecording = null; // { sessionId, dir, webmPath, metaPath, fh, writeChain, lastSyncAt, lastMetaWriteAt, lastChapterCount, meta, windowWatcherTimer, displayId, windowHwnd }
let exportAbortController = null;
let activeExportOutputPath = null;

function getAssetPath(...segments) {
  return path.join(__dirname, '..', 'assets', ...segments);
}

function getBuildIconPath() {
  const ico = path.join(__dirname, '..', '..', 'build', 'icon.ico');
  if (process.platform === 'win32' && fs.existsSync(ico)) return ico;
  const png = getAssetPath('icon.png');
  if (fs.existsSync(png)) return png;
  return undefined;
}

function updateTrayMenu() {
  if (!tray) return;
  const isRec = Boolean(activeRecording);
  const menu = Menu.buildFromTemplate([
    {
      label: isRec ? 'Stop Recording (Ctrl+Shift+R)' : 'Start Recording (Ctrl+Shift+R)',
      click: () => {
        if (mainWin && !mainWin.isDestroyed()) {
          mainWin.webContents.send('app:hotkey', 'toggle-record');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Open QuickCast',
      click: () => showMainWindow(),
    },
    {
      label: 'Quit QuickCast',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  try {
    const iconFile = process.platform === 'win32' ? getBuildIconPath() : getAssetPath('tray-icon.png');
    const img = iconFile ? nativeImage.createFromPath(iconFile) : nativeImage.createEmpty();
    tray = new Tray(img);
    tray.setToolTip('QuickCast — Screen and Camera Recorder');
    tray.on('click', () => showMainWindow());
    updateTrayMenu();
  } catch {
    tray = null;
  }
}

function showMainWindow() {
  if (!mainWin || mainWin.isDestroyed()) return;
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}

function getBubbleDiameterPx(sizeCode) {
  if (sizeCode === 'S') return 120;
  if (sizeCode === 'L') return 220;
  return 168; // M
}

function clampBubbleBounds(x, y, diameter, displayBounds) {
  const minX = displayBounds.x + 8;
  const minY = displayBounds.y + 8;
  const maxX = displayBounds.x + displayBounds.width - diameter - 8;
  const maxY = displayBounds.y + displayBounds.height - diameter - 8;
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, x))),
    y: Math.round(Math.max(minY, Math.min(maxY, y))),
  };
}

function getTargetDisplayBounds(displayId = null) {
  const displays = screen.getAllDisplays();
  if (displayId) {
    const found = displays.find((d) => String(d.id) === String(displayId));
    if (found) return found.workArea || found.bounds;
  }
  const primary = screen.getPrimaryDisplay();
  return primary.workArea || primary.bounds;
}

function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1240,
    height: 840,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#0F1115',
    title: 'QuickCast: Screen and Camera Recorder',
    icon: getBuildIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWin.setMenuBarVisibility(false);

  // Handle transparent always-on-top Camera Bubble popup created by renderer
  mainWin.webContents.setWindowOpenHandler(({ frameName }) => {
    if (frameName === 'cameraBubble') {
      const settings = store.getSettings();
      const d = getBubbleDiameterPx(settings.cameraSize);
      const area = getTargetDisplayBounds();
      const nx = Number(settings.cameraPosition?.nx ?? 0.03);
      const ny = Number(settings.cameraPosition?.ny ?? 0.72);
      const clamped = clampBubbleBounds(
        area.x + nx * area.width,
        area.y + ny * area.height,
        d,
        area
      );
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          x: clamped.x,
          y: clamped.y,
          width: d,
          height: d,
          frame: false,
          transparent: true,
          alwaysOnTop: true,
          skipTaskbar: true,
          resizable: false,
          movable: true,
          hasShadow: false,
          focusable: true,
          backgroundColor: '#00000000',
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            backgroundThrottling: false,
          },
        },
      };
    }
    return { action: 'deny' };
  });

  mainWin.webContents.on('did-create-window', (childWin, details) => {
    if (details.frameName === 'cameraBubble') {
      bubbleWin = childWin;
      try {
        bubbleWin.setContentProtection(true);
        bubbleWin.setAlwaysOnTop(true, 'screen-saver');
      } catch {
        // ignore on unsupported platforms
      }

      const emitBubblePosition = () => {
        if (!bubbleWin || bubbleWin.isDestroyed()) return;
        const b = bubbleWin.getBounds();
        const area = getTargetDisplayBounds(activeRecording?.displayId);
        const nx = Math.max(0, Math.min(0.95, (b.x - area.x) / Math.max(1, area.width)));
        const ny = Math.max(0, Math.min(0.95, (b.y - area.y) / Math.max(1, area.height)));
        const pos = { preset: 'custom', nx: Number(nx.toFixed(4)), ny: Number(ny.toFixed(4)) };
        store.updateSettings({ cameraPosition: pos });
        if (mainWin && !mainWin.isDestroyed()) {
          mainWin.webContents.send('camera:bubble-moved', pos);
        }
      };

      bubbleWin.on('moved', emitBubblePosition);
      bubbleWin.on('move', emitBubblePosition);
      bubbleWin.on('closed', () => {
        bubbleWin = null;
      });
    }
  });

  mainWin.on('closed', () => {
    mainWin = null;
    if (controlBarWin && !controlBarWin.isDestroyed()) {
      controlBarWin.close();
    }
    if (bubbleWin && !bubbleWin.isDestroyed()) {
      bubbleWin.close();
    }
  });

  mainWin.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

function createControlBarWindow(displayId = null) {
  const area = getTargetDisplayBounds(displayId);
  const width = 640;
  const height = 64;
  const x = Math.round(area.x + (area.width - width) / 2);
  const y = Math.round(area.y + 18);

  if (controlBarWin && !controlBarWin.isDestroyed()) {
    controlBarWin.setBounds({ x, y, width, height });
    controlBarWin.showInactive();
    return controlBarWin;
  }

  controlBarWin = new BrowserWindow({
    x,
    y,
    width,
    height,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'controlPreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  try {
    // Exclude floating control bar from screen/window capture (Windows 10 2004+ / Win 11)
    controlBarWin.setContentProtection(true);
    controlBarWin.setAlwaysOnTop(true, 'screen-saver');
  } catch {
    // ignore
  }

  controlBarWin.on('closed', () => {
    controlBarWin = null;
  });

  controlBarWin.loadFile(path.join(__dirname, '..', 'renderer', 'control-bar.html'));
  return controlBarWin;
}

function closeControlBarWindow() {
  if (controlBarWin && !controlBarWin.isDestroyed()) {
    controlBarWin.close();
  }
  controlBarWin = null;
}

function setupDisplayMediaHandler() {
  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 1, height: 1 },
      });
      let selected = sources.find((s) => s.id === pendingDisplayRequest.sourceId);
      if (!selected) {
        selected = sources.find((s) => s.id.startsWith('screen:')) || sources[0];
      }
      if (!selected) {
        callback({});
        return;
      }
      const response = { video: selected };
      if (pendingDisplayRequest.includeSystemAudio) {
        response.audio = 'loopback';
      }
      callback(response);
    } catch {
      callback({});
    }
  });
}

function registerHotkeys(customHotkeys = null) {
  globalShortcut.unregisterAll();
  const hk = { ...DEFAULT_HOTKEYS, ...(customHotkeys || store?.getSettings()?.hotkeys || {}) };
  const shortcuts = [
    [hk.toggleRecord, 'toggle-record'],
    [hk.togglePause, 'toggle-pause'],
    [hk.addChapter, 'add-chapter'],
    [hk.toggleAnnotate, 'toggle-annotate'],
  ];
  const ok = [];
  const failed = [];
  for (const [accel, action] of shortcuts) {
    if (!accel) continue;
    try {
      const regOk = globalShortcut.register(accel, () => {
        if (action === 'toggle-annotate') {
          setAnnotateDrawMode(!annotateDrawActive);
          return;
        }
        if (mainWin && !mainWin.isDestroyed()) {
          mainWin.webContents.send('app:hotkey', action);
        }
      });
      if (regOk) ok.push({ action, accelerator: accel });
      else failed.push({ action, accelerator: accel });
    } catch {
      failed.push({ action, accelerator: accel });
    }
  }
  hotkeyRegistrationStatus = { ok, failed };
  return hotkeyRegistrationStatus;
}

function createAnnotateWindow(displayId = null) {
  closeAnnotateWindow();
  const displays = screen.getAllDisplays();
  const found = displayId ? displays.find((d) => String(d.id) === String(displayId)) : null;
  const target = found || screen.getPrimaryDisplay();
  const b = target.bounds;

  annotateWin = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    hasShadow: false,
    focusable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'annotatePreload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  try {
    annotateWin.setContentProtection(true);
    annotateWin.setAlwaysOnTop(true, 'screen-saver');
    annotateWin.setIgnoreMouseEvents(true, { forward: true });
  } catch {
    // ignore on unsupported platforms
  }

  annotateWin.on('closed', () => {
    annotateWin = null;
    annotateDrawActive = false;
  });

  annotateWin.loadFile(path.join(__dirname, '..', 'renderer', 'annotate-overlay.html'));
  return annotateWin;
}

function closeAnnotateWindow() {
  annotateDrawActive = false;
  if (annotateWin && !annotateWin.isDestroyed()) {
    annotateWin.close();
  }
  annotateWin = null;
}

function setAnnotateDrawMode(active) {
  if (!activeRecording) {
    annotateDrawActive = false;
    return false;
  }
  annotateDrawActive = Boolean(active);
  if (annotateWin && !annotateWin.isDestroyed()) {
    try {
      annotateWin.setFocusable(annotateDrawActive);
      if (annotateDrawActive) {
        annotateWin.setIgnoreMouseEvents(false);
        annotateWin.showInactive();
      } else {
        annotateWin.setIgnoreMouseEvents(true, { forward: true });
      }
      annotateWin.webContents.send('annotate:mode-changed', annotateDrawActive);
    } catch {
      // ignore
    }
  }
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('annotate:mode-changed', annotateDrawActive);
  }
  return annotateDrawActive;
}

function parseWindowHwnd(sourceId) {
  const m = String(sourceId || '').match(/^window:(\d+):/);
  return m ? m[1] : null;
}

function stopActiveInputAndWatchers() {
  if (activeRecording?.windowWatcherTimer) {
    clearInterval(activeRecording.windowWatcherTimer);
    activeRecording.windowWatcherTimer = null;
  }
  if (inputHelper) {
    inputHelper.stop();
  }
}

function registerIpcHandlers() {
  // Settings & Presets
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:update', (_e, patch) => {
    const updated = store.updateSettings(patch || {});
    if (patch && patch.hotkeys) {
      registerHotkeys(updated.hotkeys);
    }
    return updated;
  });
  ipcMain.handle('settings:getHotkeyStatus', () => hotkeyRegistrationStatus);
  ipcMain.handle('settings:pickFolder', async () => {
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Choose QuickCast Recordings Folder',
      defaultPath: store.getSettings().saveFolder,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths?.length) return null;
    return store.updateSettings({ saveFolder: res.filePaths[0] });
  });
  ipcMain.handle('presets:apply', (_e, id) => store.applyPreset(id));
  ipcMain.handle('presets:saveCustom', (_e, name, description) =>
    store.saveCustomPreset(name, description)
  );
  ipcMain.handle('presets:deleteCustom', (_e, id) => store.deleteCustomPreset(id));

  // Capture sources & displays
  ipcMain.handle('capture:getDisplays', () => {
    const primary = screen.getPrimaryDisplay();
    return screen.getAllDisplays().map((d, idx) => ({
      id: String(d.id),
      label: d.label || `Display ${idx + 1}`,
      isPrimary: d.id === primary.id,
      bounds: d.bounds,
      workArea: d.workArea,
      scaleFactor: d.scaleFactor,
    }));
  });

  ipcMain.handle('capture:listSources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: true,
    });
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();

    return sources
      .filter((s) => s.name !== 'QuickCast — Control Bar' && s.name !== 'QuickCast Camera Bubble')
      .map((s) => {
        const isScreen = s.id.startsWith('screen:');
        const matchedDisplay = isScreen
          ? displays.find((d) => String(d.id) === String(s.display_id)) || primary
          : null;
        return {
          id: s.id,
          name: s.name || (isScreen ? 'Display' : 'Window'),
          type: isScreen ? 'screen' : 'window',
          displayId: s.display_id || (matchedDisplay ? String(matchedDisplay.id) : null),
          isPrimary: matchedDisplay ? matchedDisplay.id === primary.id : false,
          thumbnailDataUrl: s.thumbnail ? s.thumbnail.toDataURL() : null,
          appIconDataUrl: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
        };
      });
  });

  ipcMain.handle('capture:setPendingDisplaySource', (_e, sourceId, includeSystemAudio) => {
    pendingDisplayRequest = {
      sourceId: sourceId || null,
      includeSystemAudio: Boolean(includeSystemAudio),
    };
    return true;
  });

  ipcMain.handle('capture:selectRegion', (_e, displayId = null) => {
    return new Promise((resolve) => {
      const displays = screen.getAllDisplays();
      const found = displayId ? displays.find((d) => String(d.id) === String(displayId)) : null;
      const target = found || screen.getPrimaryDisplay();
      const b = target.bounds;

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        ipcMain.removeListener('region:confirm', onConfirm);
        ipcMain.removeListener('region:cancel', onCancel);
        if (!pickerWin.isDestroyed()) pickerWin.close();
        resolve(val);
      };

      const pickerWin = new BrowserWindow({
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        resizable: false,
        movable: false,
        hasShadow: false,
        backgroundColor: '#00000000',
        webPreferences: {
          preload: path.join(__dirname, '..', 'preload', 'regionPreload.js'),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });

      const onConfirm = (_evt, region) => {
        if (!region) {
          done(null);
          return;
        }
        done({
          ...region,
          displayId: String(target.id),
        });
      };
      const onCancel = () => done(null);

      ipcMain.once('region:confirm', onConfirm);
      ipcMain.once('region:cancel', onCancel);
      pickerWin.on('closed', () => done(null));
      pickerWin.loadFile(path.join(__dirname, '..', 'renderer', 'region-selector.html'));
    });
  });

  ipcMain.handle('annotate:setDrawMode', (_e, active) => {
    return setAnnotateDrawMode(Boolean(active));
  });

  ipcMain.on('annotate:strokes', (_e, strokes) => {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('annotate:strokes-updated', Array.isArray(strokes) ? strokes : []);
    }
  });

  ipcMain.on('annotate:exitDrawMode', () => {
    setAnnotateDrawMode(false);
  });

  ipcMain.handle('camera:syncBubbleState', (_e, state) => {
    if (!bubbleWin || bubbleWin.isDestroyed()) return false;
    const { size, position, visible } = state || {};
    if (typeof visible === 'boolean') {
      if (visible) bubbleWin.showInactive();
      else bubbleWin.hide();
    }
    const d = getBubbleDiameterPx(size || store.getSettings().cameraSize);
    const area = getTargetDisplayBounds(activeRecording?.displayId);
    const curBounds = bubbleWin.getBounds();
    const nx = position?.nx !== undefined ? Number(position.nx) : (curBounds.x - area.x) / Math.max(1, area.width);
    const ny = position?.ny !== undefined ? Number(position.ny) : (curBounds.y - area.y) / Math.max(1, area.height);
    const clamped = clampBubbleBounds(area.x + nx * area.width, area.y + ny * area.height, d, area);
    bubbleWin.setBounds({ x: clamped.x, y: clamped.y, width: d, height: d });
    return true;
  });

  // Recording session & crash-safe chunk streaming
  ipcMain.handle('recording:beginSession', async (_e, meta) => {
    if (activeRecording) {
      throw new Error('A recording session is already active.');
    }

    const sessionId = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const dir = path.join(store.recoveryDir, sessionId);
    fs.mkdirSync(dir, { recursive: true });
    const webmPath = path.join(dir, 'capture.webm');
    const metaPath = path.join(dir, 'session.json');
    const fh = await fs.promises.open(webmPath, 'w');

    const sessionMeta = {
      sessionId,
      status: 'recording',
      createdAt: new Date().toISOString(),
      caseId: String(meta?.caseId || '').trim(),
      sourceId: meta?.sourceId || null,
      sourceName: meta?.sourceName || 'Primary Display',
      sourceType: meta?.sourceType === 'window' ? 'window' : 'screen',
      displayId: meta?.displayId || null,
      quality: meta?.quality === '720p' ? '720p' : '1080p',
      fps: Number(meta?.fps) === 60 ? 60 : 30,
      hardwareEncoding: meta?.hardwareEncoding === 'cpu' ? 'cpu' : 'auto',
      lowBitrateMode: Boolean(meta?.lowBitrateMode),
      width: Number(meta?.width) || 1920,
      height: Number(meta?.height) || 1080,
      fps: Number(meta?.fps) === 60 ? 60 : 30,
      durationSec: 0,
      chapters: [],
    };
    writeJsonAtomic(metaPath, sessionMeta);

    activeRecording = {
      sessionId,
      dir,
      webmPath,
      metaPath,
      fh,
      writeChain: Promise.resolve(),
      lastSyncAt: Date.now(),
      lastMetaWriteAt: Date.now(),
      lastChapterCount: 0,
      meta: sessionMeta,
      windowWatcherTimer: null,
      displayId: sessionMeta.displayId,
      windowHwnd: sessionMeta.sourceType === 'window' ? parseWindowHwnd(sessionMeta.sourceId) : null,
    };

    // Start native Windows click/keystroke overlay helper if enabled
    if (meta?.clickHighlight || meta?.keystrokeOverlay) {
      const helperRes = inputHelper.start({
        clickHighlight: Boolean(meta.clickHighlight),
        keystrokeOverlay: Boolean(meta.keystrokeOverlay),
        hwnd: activeRecording.windowHwnd,
      });
      if (helperRes && !helperRes.ok && mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('recording:input-warning', helperRes.reason || 'Input overlays unavailable.');
      }
    }

    // Watch for recorded application window closing mid-recording
    if (sessionMeta.sourceType === 'window' && sessionMeta.sourceId) {
      let missCount = 0;
      activeRecording.windowWatcherTimer = setInterval(async () => {
        if (!activeRecording) return;
        try {
          const wins = await desktopCapturer.getSources({
            types: ['window'],
            thumbnailSize: { width: 1, height: 1 },
          });
          const stillOpen = wins.some((w) => w.id === sessionMeta.sourceId);
          if (!stillOpen) {
            missCount += 1;
            if (missCount >= 1 && mainWin && !mainWin.isDestroyed()) {
              clearInterval(activeRecording.windowWatcherTimer);
              activeRecording.windowWatcherTimer = null;
              mainWin.webContents.send('recording:source-closed', {
                sourceName: sessionMeta.sourceName,
              });
            }
          } else {
            missCount = 0;
          }
        } catch {
          // ignore transient enumeration error
        }
      }, 1500);
    }

    // Show floating control bar & annotation overlay (excluded from capture)
    createAnnotateWindow(sessionMeta.displayId);
    createControlBarWindow(sessionMeta.displayId);
    if (mainWin && !mainWin.isDestroyed() && !mainWin.isMinimized()) {
      mainWin.minimize();
    }
    updateTrayMenu();

    return { sessionId };
  });

  ipcMain.handle('recording:appendChunk', async (_e, sessionId, chunkBuffer, metaUpdate) => {
    const rec = activeRecording;
    if (!rec || rec.sessionId !== sessionId) return false;
    const buf = Buffer.from(chunkBuffer);
    rec.writeChain = rec.writeChain.then(async () => {
      if (buf.length > 0) {
        await rec.fh.write(buf, 0, buf.length);
        const now = Date.now();
        if (now - rec.lastSyncAt >= 5000) {
          rec.lastSyncAt = now;
          await rec.fh.datasync().catch(() => {});
        }
      }
      if (metaUpdate) {
        const nextChapters = Array.isArray(metaUpdate.chapters) ? metaUpdate.chapters : rec.meta.chapters;
        rec.meta = {
          ...rec.meta,
          durationSec: Number(metaUpdate.durationSec) || rec.meta.durationSec,
          chapters: nextChapters,
          width: Number(metaUpdate.width) || rec.meta.width,
          height: Number(metaUpdate.height) || rec.meta.height,
        };
        const now = Date.now();
        if (now - rec.lastMetaWriteAt >= 5000 || nextChapters.length !== rec.lastChapterCount) {
          rec.lastMetaWriteAt = now;
          rec.lastChapterCount = nextChapters.length;
          await fs.promises.writeFile(rec.metaPath, JSON.stringify(rec.meta, null, 2), 'utf8').catch(() => {});
        }
      }
    });
    await rec.writeChain;
    return true;
  });

  ipcMain.handle('recording:finalizeSession', async (_e, sessionId, metaUpdate) => {
    if (!activeRecording || activeRecording.sessionId !== sessionId) {
      throw new Error('No matching active recording session.');
    }

    const rec = activeRecording;
    activeRecording = null;
    stopActiveInputAndWatchers();
    closeAnnotateWindow();
    closeControlBarWindow();
    updateTrayMenu();
    showMainWindow();

    try {
      await rec.writeChain;
      await rec.fh.datasync().catch(() => {});
      await rec.fh.close();
    } catch {
      // ignore
    }

    const mergedMeta = {
      ...rec.meta,
      ...(metaUpdate || {}),
    };
    writeJsonAtomic(rec.metaPath, { ...mergedMeta, status: 'finalizing' });

    const saveFolder = store.ensureSaveFolderExists();
    const createdAtDate = new Date(mergedMeta.createdAt || Date.now());
    const baseName = sharingService.formatRecordingBaseName(mergedMeta.caseId, createdAtDate);
    const outputMp4Path = sharingService.resolveUniquePath(saveFolder, baseName, '.mp4');

    const finInfo = await ffmpegService.finalizeRecording({
      rawWebmPath: rec.webmPath,
      outputMp4Path,
      chapters: mergedMeta.chapters || [],
      quality: mergedMeta.quality,
      fps: mergedMeta.fps || 30,
      hardwareEncoding: mergedMeta.hardwareEncoding || 'auto',
      lowBitrateMode: mergedMeta.lowBitrateMode,
      recoverMode: false,
      onProgress: (pct) => {
        if (mainWin && !mainWin.isDestroyed()) {
          mainWin.webContents.send('recording:finalize-progress', pct);
        }
      },
    });

    const id = `qc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const thumbPath = path.join(store.thumbsDir, `${id}.jpg`);
    try {
      await ffmpegService.generateThumbnail(outputMp4Path, thumbPath, finInfo.duration);
    } catch {
      // thumbnail failure is non-fatal
    }

    const recordPayload = {
      id,
      filePath: outputMp4Path,
      fileName: path.basename(outputMp4Path),
      caseId: mergedMeta.caseId || '',
      createdAt: createdAtDate.toISOString(),
      duration: finInfo.duration || mergedMeta.durationSec || 0,
      sizeBytes: finInfo.sizeBytes,
      width: finInfo.width || mergedMeta.width,
      height: finInfo.height || mergedMeta.height,
      fps: finInfo.fps || 30,
      sourceName: mergedMeta.sourceName || 'Display',
      sourceType: mergedMeta.sourceType || 'screen',
      chapters: mergedMeta.chapters || [],
      thumbPath: fs.existsSync(thumbPath) ? thumbPath : null,
      sidecarPath: null,
      isEdited: false,
    };

    if (recordPayload.caseId) {
      recordPayload.sidecarPath = sharingService.writeCaseSidecar(outputMp4Path, recordPayload);
    }

    const savedRecord = store.upsertRecording(recordPayload);

    try {
      fs.rmSync(rec.dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failure
    }

    return savedRecord;
  });

  ipcMain.handle('recording:cancelSession', async (_e, sessionId) => {
    if (!activeRecording || activeRecording.sessionId !== sessionId) return false;
    const rec = activeRecording;
    activeRecording = null;
    stopActiveInputAndWatchers();
    closeAnnotateWindow();
    closeControlBarWindow();
    updateTrayMenu();
    showMainWindow();
    try {
      await rec.writeChain;
      await rec.fh.close();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(rec.dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    return true;
  });

  ipcMain.on('recording:liveState', (_e, state) => {
    if (controlBarWin && !controlBarWin.isDestroyed()) {
      controlBarWin.webContents.send('control:state-update', state);
    }
  });

  ipcMain.on('control:command-from-bar', (_e, cmd) => {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('control:command', cmd);
    }
  });

  // Crash recovery
  ipcMain.handle('recovery:listPending', () => {
    const entries = [];
    if (!fs.existsSync(store.recoveryDir)) return entries;
    for (const dirName of fs.readdirSync(store.recoveryDir)) {
      if (activeRecording && activeRecording.sessionId === dirName) continue;
      const dir = path.join(store.recoveryDir, dirName);
      const webmPath = path.join(dir, 'capture.webm');
      const metaPath = path.join(dir, 'session.json');
      try {
        if (!fs.statSync(dir).isDirectory() || !fs.existsSync(webmPath)) continue;
        const stat = fs.statSync(webmPath);
        if (stat.size < 2048) {
          fs.rmSync(dir, { recursive: true, force: true });
          continue;
        }
        const meta = readJsonSafe(metaPath, { sessionId: dirName, createdAt: stat.mtime.toISOString() });
        entries.push({
          sessionId: dirName,
          createdAt: meta.createdAt || stat.mtime.toISOString(),
          durationSec: Number(meta.durationSec) || 0,
          sizeBytes: stat.size,
          caseId: meta.caseId || '',
          sourceName: meta.sourceName || 'Unfinished recording',
        });
      } catch {
        // ignore unreadable dir
      }
    }
    return entries.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  });

  ipcMain.handle('recovery:recover', async (_e, sessionId) => {
    const dir = path.join(store.recoveryDir, sessionId);
    const webmPath = path.join(dir, 'capture.webm');
    const metaPath = path.join(dir, 'session.json');
    if (!fs.existsSync(webmPath)) {
      throw new Error('Recovery data file not found.');
    }

    const meta = readJsonSafe(metaPath, {});
    const saveFolder = store.ensureSaveFolderExists();
    const createdAtDate = new Date(meta.createdAt || Date.now());
    const baseName = sharingService.formatRecordingBaseName(meta.caseId, createdAtDate);
    const outputMp4Path = sharingService.resolveUniquePath(saveFolder, baseName, '.mp4', ' - recovered');

    const finInfo = await ffmpegService.finalizeRecording({
      rawWebmPath: webmPath,
      outputMp4Path,
      chapters: meta.chapters || [],
      quality: meta.quality || '1080p',
      lowBitrateMode: Boolean(meta.lowBitrateMode),
      recoverMode: true,
      onProgress: (pct) => {
        if (mainWin && !mainWin.isDestroyed()) {
          mainWin.webContents.send('recording:finalize-progress', pct);
        }
      },
    });

    const id = `qc-rec-${Date.now()}`;
    const thumbPath = path.join(store.thumbsDir, `${id}.jpg`);
    try {
      await ffmpegService.generateThumbnail(outputMp4Path, thumbPath, finInfo.duration);
    } catch {
      // non-fatal
    }

    const recordPayload = {
      id,
      filePath: outputMp4Path,
      fileName: path.basename(outputMp4Path),
      caseId: meta.caseId || '',
      createdAt: createdAtDate.toISOString(),
      duration: finInfo.duration || meta.durationSec || 0,
      sizeBytes: finInfo.sizeBytes,
      width: finInfo.width || meta.width || 1920,
      height: finInfo.height || meta.height || 1080,
      fps: finInfo.fps || 30,
      sourceName: meta.sourceName || 'Recovered Recording',
      sourceType: meta.sourceType || 'screen',
      chapters: meta.chapters || [],
      thumbPath: fs.existsSync(thumbPath) ? thumbPath : null,
      sidecarPath: null,
      isEdited: false,
    };

    if (recordPayload.caseId) {
      recordPayload.sidecarPath = sharingService.writeCaseSidecar(outputMp4Path, recordPayload);
    }

    const saved = store.upsertRecording(recordPayload);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    return saved;
  });

  ipcMain.handle('recovery:discard', (_e, sessionId) => {
    const dir = path.join(store.recoveryDir, sessionId);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    return true;
  });

  // Library & Sharing
  ipcMain.handle('library:list', () => store.getLibrary());

  ipcMain.handle('library:syncFolder', async () => {
    const saveDir = store.ensureSaveFolderExists();
    const existing = new Set(store.getLibrary().map((r) => path.resolve(r.filePath).toLowerCase()));
    let added = 0;
    try {
      const files = fs.readdirSync(saveDir);
      for (const name of files) {
        if (!/\.mp4$/i.test(name)) continue;
        const full = path.join(saveDir, name);
        if (existing.has(path.resolve(full).toLowerCase())) continue;
        try {
          const stat = fs.statSync(full);
          if (!stat.isFile() || stat.size < 1024) continue;
          const probe = await ffmpegService.probeMedia(full);
          if (!probe.hasVideo || probe.duration <= 0) continue;
          const id = `qc-sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const thumbPath = path.join(store.thumbsDir, `${id}.jpg`);
          await ffmpegService.generateThumbnail(full, thumbPath, probe.duration).catch(() => {});
          store.upsertRecording({
            id,
            filePath: full,
            fileName: name,
            caseId: '',
            createdAt: stat.birthtime?.toISOString() || stat.mtime.toISOString(),
            duration: probe.duration,
            sizeBytes: stat.size,
            width: probe.width || 1920,
            height: probe.height || 1080,
            fps: probe.fps || 30,
            sourceName: 'Imported MP4',
            sourceType: 'screen',
            chapters: probe.chapters || [],
            thumbPath: fs.existsSync(thumbPath) ? thumbPath : null,
            sidecarPath: null,
            isEdited: /- edited/i.test(name),
          });
          added += 1;
        } catch {
          // ignore unreadable/non-video mp4
        }
      }
    } catch {
      // ignore folder read error
    }
    return { added, library: store.getLibrary() };
  });

  ipcMain.handle('library:pickImportMp4', async () => {
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Import MP4 Video(s) into QuickCast Library',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'MP4 Videos', extensions: ['mp4'] }],
    });
    if (res.canceled || !res.filePaths?.length) return [];
    return res.filePaths;
  });

  ipcMain.handle('library:importFiles', async (_e, filePaths) => {
    const saveDir = store.ensureSaveFolderExists();
    const list = Array.isArray(filePaths) ? filePaths : [];
    const imported = [];
    for (const srcPath of list) {
      if (!srcPath || !/\.mp4$/i.test(srcPath) || !fs.existsSync(srcPath)) continue;
      const inSaveDir = path.resolve(path.dirname(srcPath)).toLowerCase() === path.resolve(saveDir).toLowerCase();
      const base = path.basename(srcPath, path.extname(srcPath));
      const destPath = inSaveDir ? srcPath : sharingService.resolveUniquePath(saveDir, base, '.mp4');
      if (!inSaveDir) {
        fs.copyFileSync(srcPath, destPath);
      }
      const stat = fs.statSync(destPath);
      const probe = await ffmpegService.probeMedia(destPath);
      if (!probe.hasVideo || probe.duration <= 0) continue;
      const id = `qc-imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const thumbPath = path.join(store.thumbsDir, `${id}.jpg`);
      await ffmpegService.generateThumbnail(destPath, thumbPath, probe.duration).catch(() => {});
      const saved = store.upsertRecording({
        id,
        filePath: destPath,
        fileName: path.basename(destPath),
        caseId: '',
        createdAt: new Date().toISOString(),
        duration: probe.duration,
        sizeBytes: stat.size,
        width: probe.width || 1920,
        height: probe.height || 1080,
        fps: probe.fps || 30,
        sourceName: 'Imported MP4',
        sourceType: 'screen',
        chapters: probe.chapters || [],
        thumbPath: fs.existsSync(thumbPath) ? thumbPath : null,
        sidecarPath: null,
        isEdited: false,
      });
      imported.push(saved);
    }
    return { imported, library: store.getLibrary() };
  });

  ipcMain.handle('library:rename', (_e, id, payload) => {
    const rec = store.getRecordingById(id);
    if (!rec) throw new Error('Recording not found.');
    const updated = sharingService.renameRecordingFiles(rec, payload || {});
    return store.upsertRecording(updated);
  });

  ipcMain.handle('library:updateChapters', (_e, id, chapters) => {
    const rec = store.getRecordingById(id);
    if (!rec) throw new Error('Recording not found.');
    const updated = { ...rec, chapters: Array.isArray(chapters) ? chapters : [] };
    if (updated.caseId) {
      updated.sidecarPath = sharingService.writeCaseSidecar(updated.filePath, updated);
    }
    return store.upsertRecording(updated);
  });

  ipcMain.handle('library:delete', async (_e, id) => {
    const rec = store.getRecordingById(id);
    if (rec) {
      const unlinkWithRetry = async (target) => {
        if (!target || !fs.existsSync(target)) return;
        for (let attempt = 0; attempt < 4; attempt += 1) {
          try {
            fs.unlinkSync(target);
            return;
          } catch (err) {
            if ((err.code === 'EBUSY' || err.code === 'EPERM') && attempt < 3) {
              await new Promise((r) => setTimeout(r, 75));
              continue;
            }
            throw err;
          }
        }
      };

      await unlinkWithRetry(rec.filePath);
      for (const p of [rec.sidecarPath, rec.thumbPath]) {
        try {
          await unlinkWithRetry(p);
        } catch {
          // non-fatal for sidecar/thumb
        }
      }
      store.removeRecording(id);
    }
    return store.getLibrary();
  });

  ipcMain.handle('share:copyFile', async (_e, filePath) => {
    await sharingService.copyVideoFileToClipboard(filePath, clipboard);
    return true;
  });

  ipcMain.handle('share:copyPath', (_e, filePath) => {
    clipboard.writeText(String(filePath || ''));
    return true;
  });

  ipcMain.handle('share:openFolder', (_e, filePath) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.showItemInFolder(filePath);
      return true;
    }
    shell.openPath(store.ensureSaveFolderExists());
    return true;
  });

  // Editor FFmpeg operations
  ipcMain.handle('editor:detectSilences', async (_e, filePath, thresholdSec) => {
    return ffmpegService.detectSilences(filePath, thresholdSec);
  });

  ipcMain.handle('editor:getWaveform', async (_e, filePath) => {
    return ffmpegService.extractWaveformPeaks(filePath, 240);
  });

  ipcMain.handle('editor:cancelExport', () => {
    if (exportAbortController) {
      exportAbortController.abort();
      exportAbortController = null;
      if (activeExportOutputPath && fs.existsSync(activeExportOutputPath)) {
        try {
          fs.unlinkSync(activeExportOutputPath);
        } catch {
          // ignore partial cleanup error
        }
      }
      activeExportOutputPath = null;
      return true;
    }
    return false;
  });

  ipcMain.on('app:getVersionSync', (e) => {
    e.returnValue = app.getVersion();
  });

  ipcMain.handle('app:checkUpdates', async () => {
    return updateService.checkLatestGitHubRelease(app.getVersion());
  });

  ipcMain.handle('app:openExternal', (_e, targetUrl) => {
    const urlStr = String(targetUrl || '');
    if (urlStr.startsWith('https://github.com/smedikon/QuickCast') || urlStr.startsWith('https://smedikon.github.io/QuickCast')) {
      shell.openExternal(urlStr);
      return true;
    }
    return false;
  });

  ipcMain.handle('editor:export', async (_e, payload) => {
    const rec = store.getRecordingById(payload.recordingId);
    if (!rec) throw new Error('Source recording not found.');

    if (exportAbortController) {
      exportAbortController.abort();
    }
    exportAbortController = new AbortController();

    const format = payload.format === 'gif' ? 'gif' : 'mp4';
    const ext = format === 'gif' ? '.gif' : '.mp4';
    const dir = path.dirname(rec.filePath);
    const origBase = path.basename(rec.filePath, path.extname(rec.filePath));
    const cleanBase = origBase.replace(/ - edited(?: \(\d+\))?$/i, '');
    const outputPath = sharingService.resolveUniquePath(dir, cleanBase, ext, ' - edited');
    activeExportOutputPath = outputPath;

    let result;
    try {
      result = await ffmpegService.exportEditedMedia({
        inputPath: rec.filePath,
        outputPath,
        format,
        preset: payload.preset || 'teams',
        trimStart: payload.trimStart,
        trimEnd: payload.trimEnd,
        cuts: payload.cuts || [],
        blurs: payload.blurs || [],
        chapters: payload.chapters || [],
        signal: exportAbortController.signal,
        onProgress: (pct) => {
          if (mainWin && !mainWin.isDestroyed()) {
            mainWin.webContents.send('editor:export-progress', pct);
          }
        },
      });
    } finally {
      exportAbortController = null;
      activeExportOutputPath = null;
    }

    if (format === 'mp4') {
      const editedId = `qc-ed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const thumbPath = path.join(store.thumbsDir, `${editedId}.jpg`);
      try {
        await ffmpegService.generateThumbnail(outputPath, thumbPath, result.duration);
      } catch {
        // non-fatal
      }

      const editedRecord = {
        id: editedId,
        filePath: outputPath,
        fileName: path.basename(outputPath),
        caseId: rec.caseId || '',
        createdAt: new Date().toISOString(),
        duration: result.duration,
        sizeBytes: result.sizeBytes,
        width: result.width || rec.width,
        height: result.height || rec.height,
        fps: rec.fps || 30,
        sourceName: rec.sourceName,
        sourceType: rec.sourceType,
        chapters: result.chapters || [],
        thumbPath: fs.existsSync(thumbPath) ? thumbPath : null,
        sidecarPath: null,
        isEdited: true,
      };

      if (editedRecord.caseId) {
        editedRecord.sidecarPath = sharingService.writeCaseSidecar(outputPath, editedRecord);
      }

      const saved = store.upsertRecording(editedRecord);
      return {
        ...result,
        record: saved,
      };
    }

    return {
      ...result,
      record: null,
    };
  });
}

app.on('second-instance', () => {
  showMainWindow();
});

app.whenReady().then(() => {
  // Never autostart with Windows
  try {
    app.setLoginItemSettings({ openAtLogin: false });
  } catch {
    // ignore on non-Win/macOS dev
  }

  store = new LocalStore(app.getPath('userData'), app.getPath('videos'));

  inputHelper = new InputOverlayHelper(app.getPath('userData'));
  inputHelper.on('input-event', (evt) => {
    if (!activeRecording || !mainWin || mainWin.isDestroyed()) return;
    if (evt.type === 'click') {
      if (evt.nx === undefined || evt.ny === undefined) {
        const pt = screen.getCursorScreenPoint();
        const area = getTargetDisplayBounds(activeRecording.displayId);
        // Use full display bounds for full-screen coordinate normalization
        const displays = screen.getAllDisplays();
        const d =
          displays.find((disp) => String(disp.id) === String(activeRecording.displayId)) ||
          screen.getPrimaryDisplay();
        const b = d.bounds || area;
        evt.nx = Math.max(0, Math.min(1, (pt.x - b.x) / Math.max(1, b.width)));
        evt.ny = Math.max(0, Math.min(1, (pt.y - b.y) / Math.max(1, b.height)));
      }
    }
    mainWin.webContents.send('recording:input-event', evt);
  });

  setupDisplayMediaHandler();
  registerIpcHandlers();
  createMainWindow();
  createTray();
  registerHotkeys();
});

module.exports = {
  getMainWindow: () => mainWin,
  createControlBarWindow,
  setQuitting: (val) => {
    isQuitting = Boolean(val);
  },
};

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopActiveInputAndWatchers();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isQuitting) {
    app.quit();
  }
});

app.on('activate', () => {
  if (!mainWin) {
    createMainWindow();
  } else {
    showMainWindow();
  }
});
