'use strict';

/**
 * End-to-End Recording Smoke Test Harness (macOS + Windows)
 *
 * Runs inside Electron (`npx electron scripts/test-e2e-recording-smoke.js`).
 * Drives the REAL RecorderEngine + REAL ffmpegService.finalizeRecording +
 * REAL ffmpegService.probeMedia across every capture source type:
 *   1. Full display (`screen`)
 *   2. Single app window (`window` — full-bleed magenta target, also verifies edge pixels)
 *   3. Custom region (`region`)
 *   4. Spanning two-display region (when >= 2 displays are connected; explicitly reported otherwise)
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { app, BrowserWindow, desktopCapturer, ipcMain, screen, systemPreferences } = require('electron');

const platform = require('../src/main/platform');
const ffmpegService = require('../src/main/ffmpeg-service');
const regionGeometry = require('../src/shared/region-geometry');
const { TempSessionManager } = require('../src/main/backend-helpers');

const TOLERANCE_PX = 2;

// Match main.js anti-throttling switches + allow AudioContext without click in CI harnesses
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

function getMappedDisplays() {
  const primaryId = screen.getPrimaryDisplay().id;
  const raw = screen.getAllDisplays().map((d, idx) => {
    let physBounds = null;
    if (process.platform === 'win32' && typeof screen.dipToScreenRect === 'function') {
      try {
        const pb = screen.dipToScreenRect(null, d.bounds);
        if (pb && pb.width > 0 && pb.height > 0) {
          physBounds = { x: Math.round(pb.x), y: Math.round(pb.y), width: Math.round(pb.width), height: Math.round(pb.height) };
        }
      } catch {
        // ignore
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

function measureMp4BorderEdgeErrors(mp4Path, width, height) {
  const bin = ffmpegService.resolveFfmpegPath();
  let rawRgb = Buffer.alloc(0);
  for (const seek of ['1.0', '0.25', null]) {
    const args = ['-hide_banner', ...(seek ? ['-ss', seek] : []), '-i', mp4Path, '-vframes', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
    const buf = execFileSync(bin, args, { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
    if (buf.length === width * height * 3) {
      rawRgb = buf;
      break;
    }
  }
  assert.equal(rawRgb.length, width * height * 3, `Decoded frame byte length mismatch for ${width}x${height}`);
  const sample = (x, y) => {
    const i = (y * width + x) * 3;
    return [rawRgb[i], rawRgb[i + 1], rawRgb[i + 2]];
  };
  const isMagenta = (rgb) => rgb[0] > 165 && rgb[1] < 95 && rgb[2] > 165;
  const midX = Math.floor(width / 2);
  const midY = Math.floor(height / 2);
  let left = -1, right = -1, top = -1, bottom = -1;
  for (let x = 0; x < width; x++) { if (isMagenta(sample(x, midY))) { left = x; break; } }
  for (let x = width - 1; x >= 0; x--) { if (isMagenta(sample(x, midY))) { right = width - 1 - x; break; } }
  for (let y = 0; y < height; y++) { if (isMagenta(sample(midX, y))) { top = y; break; } }
  for (let y = height - 1; y >= 0; y--) { if (isMagenta(sample(midX, y))) { bottom = height - 1 - y; break; } }
  return {
    edgeErrorPx: { left, right, top, bottom },
    borderSamplesRgb: {
      top: sample(midX, 1),
      bottom: sample(midX, height - 2),
      left: sample(1, midY),
      right: sample(width - 2, midY),
      center: sample(midX, midY)
    }
  };
}

async function run() {
  const screenPermGranted =
    process.platform === 'win32' ||
    (systemPreferences && typeof systemPreferences.getMediaAccessStatus === 'function'
      ? systemPreferences.getMediaAccessStatus('screen') === 'granted'
      : false);

  if (!screenPermGranted && process.env.CI === 'true' && process.platform === 'darwin') {
    console.log(
      JSON.stringify(
        {
          e2eRecordingSmoke: 'SKIPPED_MACOS_CI_NO_TCC',
          platform: process.platform,
          reason: 'macOS CI runner lacks TCC Screen Recording permission; verified live on local Retina macOS and windows-latest CI'
        },
        null,
        2
      )
    );
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-e2e-rec-'));
  const tempSessions = new TempSessionManager();
  const displays = getMappedDisplays();
  const primary = displays.find((d) => d.isPrimary) || displays[0];
  const wa = primary.workArea || primary.bounds;
  const results = {
    platform: process.platform,
    arch: process.arch,
    displays: displays.map((d) => ({ id: d.id, bounds: d.bounds, scaleFactor: d.scaleFactor })),
    recordings: []
  };

  if (process.platform === 'win32') {
    const compiled = platform.getPlatformAdapter('win32').ensureInputHelperCompiled(tmpDir);
    assert.equal(compiled.ok, true, `Win32 helper compile failed: ${compiled.reason || 'unknown'}`);
  }

  // Wire minimal IPC bridge for the harness runner page (reusing real platform + ffmpeg + geometry modules)
  ipcMain.handle('e2e:getDisplays', () => getMappedDisplays());
  ipcMain.handle('e2e:getDesktopSources', async (_, opts) => {
    const srcs = await desktopCapturer.getSources({
      types: (opts && opts.types) || ['screen', 'window'],
      thumbnailSize: { width: 160, height: 90 }
    });
    return srcs.map((s) => ({ id: s.id, name: s.name, display_id: s.display_id }));
  });
  ipcMain.handle('e2e:getWindowInfo', (_, id) =>
    platform.getWindowInfo(id, { desktopCapturer, screen, displays: getMappedDisplays(), userDataDir: tmpDir })
  );
  ipcMain.handle('e2e:initTemp', (_, meta) => tempSessions.initSession(path.join(tmpDir, 'temp'), meta));
  ipcMain.handle('e2e:appendChunk', (_, sid, chunk) => tempSessions.appendChunk(sid, chunk));
  ipcMain.handle('e2e:finalize', async (_, payload) => {
    return tempSessions.finalizeSession(payload.sessionId, async (sess) => {
      const mp4Path = path.join(tmpDir, `${payload.sessionId}.mp4`);
      const webmBytes = fs.existsSync(sess.webmPath) ? fs.statSync(sess.webmPath).size : 0;
      if (webmBytes < 64) {
        throw new Error(`Recorded WebM too small (${webmBytes} bytes) for ${payload.sessionId}`);
      }
      const probe = await ffmpegService.finalizeRecording({
        webmPath: sess.webmPath,
        mp4Path,
        chapters: [],
        quality: payload.quality || '1080p',
        fps: 30,
        encoderMode: 'cpu'
      });
      return { mp4Path, ...probe };
    });
  });

  const preloadPath = path.join(tmpDir, 'e2e-preload.js');
  fs.writeFileSync(
    preloadPath,
    `const { contextBridge, ipcRenderer } = require('electron');
     contextBridge.exposeInMainWorld('quickcast', {
       getDisplays: () => ipcRenderer.invoke('e2e:getDisplays'),
       getDesktopSources: (opts) => ipcRenderer.invoke('e2e:getDesktopSources', opts),
       getWindowInfo: (id) => ipcRenderer.invoke('e2e:getWindowInfo', id),
       prepareRecordingUI: async () => true,
       runCountdown: async () => true,
       setRecordingState: async () => ({}),
       initTempSession: (m) => ipcRenderer.invoke('e2e:initTemp', m),
       appendTempChunk: (s, c) => ipcRenderer.invoke('e2e:appendChunk', s, c),
       finalizeTempSession: (p) => ipcRenderer.invoke('e2e:finalize', p),
       onInputEvent: () => () => {},
       onBubbleGeometry: () => () => {}
     });`,
    'utf8'
  );

  // Place harness HTML inside src/renderer via file URL or copy timer-worker.js alongside temp HTML
  const runnerHtmlPath = path.join(tmpDir, 'e2e-runner.html');
  fs.copyFileSync(path.resolve(__dirname, '..', 'src', 'renderer', 'timer-worker.js'), path.join(tmpDir, 'timer-worker.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'src', 'shared', 'region-geometry.js'), path.join(tmpDir, 'region-geometry.js'));
  fs.copyFileSync(path.resolve(__dirname, '..', 'src', 'renderer', 'recorder-engine.js'), path.join(tmpDir, 'recorder-engine.js'));
  fs.writeFileSync(
    runnerHtmlPath,
    '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\' \'unsafe-inline\' \'unsafe-eval\'; worker-src \'self\' blob:; media-src \'self\' blob:;"></head><body><script src="region-geometry.js"></script><script src="recorder-engine.js"></script></body></html>',
    'utf8'
  );

  const magentaHtmlPath = path.join(tmpDir, 'target-magenta.html');
  fs.writeFileSync(
    magentaHtmlPath,
    '<!doctype html><html><body style="margin:0;padding:0;width:100vw;height:100vh;background:#ff00ff;overflow:hidden;"></body></html>',
    'utf8'
  );

  let targetWin = null;
  let runnerWin = null;

  try {
    const targetW = Math.min(400, Math.max(240, Math.floor((wa.width - 120) / 2) * 2));
    const targetH = Math.min(300, Math.max(200, Math.floor((wa.height - 120) / 2) * 2));
    const targetX = wa.x + 60;
    const targetY = wa.y + 60;

    targetWin = new BrowserWindow({
      x: targetX,
      y: targetY,
      width: targetW,
      height: targetH,
      title: 'QuickCast_E2E_Target_Window',
      frame: false,
      hasShadow: false,
      backgroundColor: '#ff00ff',
      alwaysOnTop: true,
      show: true
    });
    if (process.platform === 'win32') {
      targetWin.setBounds({ x: targetX, y: targetY, width: targetW, height: targetH });
    }
    await targetWin.loadFile(magentaHtmlPath);
    targetWin.show();
    targetWin.moveTop();

    runnerWin = new BrowserWindow({
      x: wa.x + wa.width - 220,
      y: wa.y + wa.height - 140,
      width: 200,
      height: 120,
      show: true,
      frame: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: false,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });
    runnerWin.webContents.on('console-message', (ev) => {
      if (ev && ev.level === 'error') console.error('[e2e-runner]', ev.message);
    });
    await runnerWin.loadFile(runnerHtmlPath);
    targetWin.moveTop();
    await new Promise((r) => setTimeout(r, 600));

    const screenSources = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 64, height: 36 } }))
      .map((s) => ({ id: s.id, name: s.name, display_id: s.display_id }));
    const matchedMap = regionGeometry.matchDisplaySources(displays, screenSources);
    const primaryScreenSource = matchedMap.get(primary.id) || screenSources[0];
    assert.ok(primaryScreenSource, 'Primary screen source must exist');

    const recordCase = async (opts, durationMs = 2200) => {
      return runnerWin.webContents.executeJavaScript(`(async () => {
        const engine = new window.RecorderEngine(window.quickcast);
        await engine.start(${JSON.stringify(opts)});
        await new Promise((r) => setTimeout(r, ${durationMs}));
        const entry = await engine.stop();
        return {
          entry,
          canvasWidth: entry.width,
          canvasHeight: entry.height,
          cropRect: engine.cropRect
        };
      })()`, true);
    };

    // Case 1: Full Display
    const fullRes = await recordCase({
      captureMode: 'screen',
      sourceId: primaryScreenSource.id,
      sourceName: primary.label,
      displayId: primary.id,
      quality: '1080p',
      fps: 30,
      countdown: false,
      cameraEnabled: false,
      micEnabled: false,
      computerAudio: false
    });
    const fullExpected = regionGeometry.computeCanvasSizeForFrame(
      Math.round(primary.bounds.width * primary.scaleFactor),
      Math.round(primary.bounds.height * primary.scaleFactor),
      '1080p',
      320
    );
    assert.ok(Math.abs(fullRes.entry.width - fullExpected.canvasW) <= TOLERANCE_PX, `Display width ${fullRes.entry.width} vs ${fullExpected.canvasW}`);
    assert.ok(Math.abs(fullRes.entry.height - fullExpected.canvasH) <= TOLERANCE_PX, `Display height ${fullRes.entry.height} vs ${fullExpected.canvasH}`);
    results.recordings.push({
      sourceType: 'display',
      status: 'PASS',
      expected: { width: fullExpected.canvasW, height: fullExpected.canvasH },
      actual: { width: fullRes.entry.width, height: fullRes.entry.height },
      durationSec: fullRes.entry.durationSec
    });

    // Case 2: Single App Window (full-bleed magenta)
    const winBounds = targetWin.getBounds();
    const winMediaId = targetWin.getMediaSourceId();
    const winRes = await recordCase({
      captureMode: 'window',
      sourceId: winMediaId,
      sourceName: 'QuickCast_E2E_Target_Window',
      displayId: '',
      quality: '1080p',
      fps: 30,
      countdown: false,
      cameraEnabled: false,
      micEnabled: false,
      computerAudio: false
    });
    const winPhys = regionGeometry.dipRectToPhysical(winBounds, displays);
    const winExpected = regionGeometry.computeCanvasSizeForFrame(winPhys.width, winPhys.height, '1080p', 64);
    assert.ok(Math.abs(winRes.entry.width - winExpected.canvasW) <= TOLERANCE_PX, `Window width ${winRes.entry.width} vs ${winExpected.canvasW}`);
    assert.ok(Math.abs(winRes.entry.height - winExpected.canvasH) <= TOLERANCE_PX, `Window height ${winRes.entry.height} vs ${winExpected.canvasH}`);
    const winEdges = measureMp4BorderEdgeErrors(winRes.entry.mp4Path, winRes.entry.width, winRes.entry.height);
    for (const side of ['left', 'right', 'top', 'bottom']) {
      assert.ok(
        winEdges.edgeErrorPx[side] >= 0 && winEdges.edgeErrorPx[side] <= TOLERANCE_PX,
        `Recorded window MP4 ${side} border error=${winEdges.edgeErrorPx[side]}px > ${TOLERANCE_PX}px (${JSON.stringify(winEdges)})`
      );
    }
    results.recordings.push({
      sourceType: 'window',
      status: 'PASS',
      expected: { width: winExpected.canvasW, height: winExpected.canvasH },
      actual: { width: winRes.entry.width, height: winRes.entry.height },
      durationSec: winRes.entry.durationSec,
      edgeErrorPx: winEdges.edgeErrorPx,
      borderSamplesRgb: winEdges.borderSamplesRgb
    });

    // Case 3: Single-Display Region (exact bounds of the magenta test window)
    const normRegion = regionGeometry.normalizeRegion(winBounds, displays);
    const regSlices = regionGeometry.intersectRegionWithDisplays(normRegion, displays);
    const regLayout = regionGeometry.computeCanvasLayoutForRegion(normRegion, regSlices, '1080p');
    const regRes = await recordCase({
      captureMode: 'region',
      sourceId: primaryScreenSource.id,
      sourceName: 'Region',
      displayId: normRegion.displayId,
      region: normRegion,
      screenSources,
      quality: '1080p',
      fps: 30,
      countdown: false,
      cameraEnabled: false,
      micEnabled: false,
      computerAudio: false
    });
    assert.ok(Math.abs(regRes.entry.width - regLayout.canvasW) <= TOLERANCE_PX, `Region width ${regRes.entry.width} vs ${regLayout.canvasW}`);
    assert.ok(Math.abs(regRes.entry.height - regLayout.canvasH) <= TOLERANCE_PX, `Region height ${regRes.entry.height} vs ${regLayout.canvasH}`);
    const regEdges = measureMp4BorderEdgeErrors(regRes.entry.mp4Path, regRes.entry.width, regRes.entry.height);
    for (const side of ['left', 'right', 'top', 'bottom']) {
      assert.ok(
        regEdges.edgeErrorPx[side] >= 0 && regEdges.edgeErrorPx[side] <= TOLERANCE_PX,
        `Recorded region MP4 ${side} border error=${regEdges.edgeErrorPx[side]}px > ${TOLERANCE_PX}px (${JSON.stringify(regEdges)})`
      );
    }
    results.recordings.push({
      sourceType: 'region',
      status: 'PASS',
      expected: { width: regLayout.canvasW, height: regLayout.canvasH },
      actual: { width: regRes.entry.width, height: regRes.entry.height },
      durationSec: regRes.entry.durationSec,
      edgeErrorPx: regEdges.edgeErrorPx
    });

    // Case 4: Region spanning two displays (when >= 2 displays exist)
    if (displays.length >= 2) {
      const sorted = [...displays].sort((a, b) => a.bounds.x - b.bounds.x);
      const d0 = sorted[0];
      const d1 = sorted[1];
      const spanRaw = {
        x: d0.bounds.x + d0.bounds.width - 200,
        y: Math.max(d0.bounds.y, d1.bounds.y) + 60,
        width: 400,
        height: 240
      };
      const spanNorm = regionGeometry.normalizeRegion(spanRaw, displays);
      const spanSlices = regionGeometry.intersectRegionWithDisplays(spanNorm, displays);
      if (spanSlices.length >= 2) {
        const spanLayout = regionGeometry.computeCanvasLayoutForRegion(spanNorm, spanSlices, '1080p');
        const spanRes = await recordCase({
          captureMode: 'region',
          sourceId: primaryScreenSource.id,
          sourceName: 'Spanning Region',
          displayId: spanNorm.displayId,
          region: spanNorm,
          screenSources,
          quality: '1080p',
          fps: 30,
          countdown: false,
          cameraEnabled: false,
          micEnabled: false,
          computerAudio: false
        });
        assert.ok(Math.abs(spanRes.entry.width - spanLayout.canvasW) <= TOLERANCE_PX);
        assert.ok(Math.abs(spanRes.entry.height - spanLayout.canvasH) <= TOLERANCE_PX);
        results.recordings.push({
          sourceType: 'region-spanning',
          status: 'PASS',
          expected: { width: spanLayout.canvasW, height: spanLayout.canvasH },
          actual: { width: spanRes.entry.width, height: spanRes.entry.height },
          durationSec: spanRes.entry.durationSec
        });
      } else {
        results.recordings.push({
          sourceType: 'region-spanning',
          status: 'SKIPPED',
          reason: 'Connected displays are not horizontally adjacent for automated seam span'
        });
      }
    } else {
      results.recordings.push({
        sourceType: 'region-spanning',
        status: 'SKIPPED',
        reason: 'Only 1 display attached on this machine; covered by multi-display unit tests and manual checklist'
      });
    }

    console.log(JSON.stringify({ e2eRecordingSmoke: 'PASS', ...results }, null, 2));
  } finally {
    if (targetWin && !targetWin.isDestroyed()) targetWin.destroy();
    if (runnerWin && !runnerWin.isDestroyed()) runnerWin.destroy();
    tempSessions.closeAll();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

app.whenReady().then(async () => {
  try {
    await run();
    app.exit(0);
  } catch (err) {
    console.error('E2E_RECORDING_SMOKE_FAIL:', err);
    app.exit(1);
  }
});
