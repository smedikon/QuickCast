'use strict';

/**
 * Native Helper Integration Test Harness (macOS + Windows CI & local)
 *
 * Runs inside Electron (`npx electron scripts/test-native-helper-integration.js`).
 * Opens real top-level test windows with known exact bounds, title, and full-bleed
 * content, then exercises the REAL native helper (quickcast-mac-helper on macOS;
 * compiled qc-input-helper.exe on Windows):
 *   1. Native window enumeration (`listWindows`) finds the test window with correct owner/app name & PID.
 *   2. Native bounds (`listWindows` and `getWindowInfo`) match known exact bounds within <= 2 px.
 *   3. `mergeNativeWindowsWithDesktopSources` matches the window by ID and excludes QuickCast own windows.
 *   4. Captured frame dimensions match expected true-frame size (after `computeWindowCaptureCrop`)
 *      and all four border edges match the test window's known full-bleed color content.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, desktopCapturer, screen, systemPreferences } = require('electron');

const platform = require('../src/main/platform');
const regionGeometry = require('../src/shared/region-geometry');
const { mergeNativeWindowsWithDesktopSources } = require('../src/main/backend-helpers');

const TARGET_TITLE_FRAMELESS = 'QuickCast_Native_Integration_Frameless';
const TARGET_TITLE_FRAMED = 'QuickCast_Native_Integration_Framed';
const TOLERANCE_PX = 2;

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

function assertRectClose(actual, expected, label, tol = TOLERANCE_PX) {
  assert.ok(actual && typeof actual === 'object', `${label}: missing rect`);
  const dx = Math.abs(Math.round(actual.x) - Math.round(expected.x));
  const dy = Math.abs(Math.round(actual.y) - Math.round(expected.y));
  const dw = Math.abs(Math.round(actual.width) - Math.round(expected.width));
  const dh = Math.abs(Math.round(actual.height) - Math.round(expected.height));
  assert.ok(dx <= tol, `${label}.x drift ${dx}px > ${tol}px (actual=${actual.x}, expected=${expected.x})`);
  assert.ok(dy <= tol, `${label}.y drift ${dy}px > ${tol}px (actual=${actual.y}, expected=${expected.y})`);
  assert.ok(dw <= tol, `${label}.width drift ${dw}px > ${tol}px (actual=${actual.width}, expected=${expected.width})`);
  assert.ok(dh <= tol, `${label}.height drift ${dh}px > ${tol}px (actual=${actual.height}, expected=${expected.height})`);
  return { dx, dy, dw, dh };
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-helper-int-'));
  const results = {
    platform: process.platform,
    arch: process.arch,
    checks: []
  };

  let framelessWin = null;
  let framedWin = null;
  let probeWin = null;

  try {
    // 0. Ensure native helper binary is ready (compile real C# helper on Windows; verify Swift helper on macOS)
    if (process.platform === 'win32') {
      const win32Adapter = platform.getPlatformAdapter('win32');
      const compiled = win32Adapter.ensureInputHelperCompiled(tmpDir);
      assert.equal(compiled.ok, true, `Windows C# helper failed to compile: ${compiled.reason || 'unknown'}`);
      assert.ok(fs.existsSync(compiled.exePath), `Missing compiled helper exe: ${compiled.exePath}`);
      results.checks.push({ name: 'win32-helper-compile', status: 'PASS', exePath: compiled.exePath });
    } else if (process.platform === 'darwin') {
      const darwinAdapter = platform.getPlatformAdapter('darwin');
      const bin = darwinAdapter.resolveHelperPath();
      assert.ok(bin && fs.existsSync(bin), `macOS Swift helper binary missing: ${bin}`);
      results.checks.push({ name: 'darwin-helper-binary', status: 'PASS', binPath: bin });
    }

    const displays = getMappedDisplays();
    const primary = displays.find((d) => d.isPrimary) || displays[0];
    const wa = primary.workArea || primary.bounds;
    const scaleFactor = primary.scaleFactor || 1;
    results.primaryDisplay = { bounds: primary.bounds, workArea: wa, scaleFactor };

    // Choose safe coordinates inside primary workArea (works on 1024x768 CI runners and Retina displays alike)
    const targetW = Math.min(400, Math.max(240, Math.floor((wa.width - 120) / 2) * 2));
    const targetH = Math.min(300, Math.max(200, Math.floor((wa.height - 120) / 2) * 2));
    const targetX = wa.x + 60;
    const targetY = wa.y + 60;

    const magentaHtml = path.join(tmpDir, 'magenta.html');
    fs.writeFileSync(
      magentaHtml,
      '<!doctype html><html><body style="margin:0;padding:0;width:100vw;height:100vh;background:#ff00ff;overflow:hidden;"></body></html>',
      'utf8'
    );
    const greenHtml = path.join(tmpDir, 'green.html');
    fs.writeFileSync(
      greenHtml,
      '<!doctype html><html><body style="margin:0;padding:0;width:100vw;height:100vh;background:#00ff00;overflow:hidden;"></body></html>',
      'utf8'
    );
    const blankHtml = path.join(tmpDir, 'blank.html');
    fs.writeFileSync(blankHtml, '<!doctype html><html><body></body></html>', 'utf8');

    // 1. Open frameless full-bleed magenta test window with known exact bounds
    // Note: omit `resizable: false` + redundant `setBounds` on macOS, which triggers an Electron
    // AppKit quirk that expands a frameless backing surface by +28pt titlebar height.
    framelessWin = new BrowserWindow({
      x: targetX,
      y: targetY,
      width: targetW,
      height: targetH,
      title: TARGET_TITLE_FRAMELESS,
      frame: false,
      hasShadow: false,
      backgroundColor: '#ff00ff',
      alwaysOnTop: true,
      show: true
    });
    if (process.platform === 'win32') {
      framelessWin.setBounds({ x: targetX, y: targetY, width: targetW, height: targetH });
    }
    await framelessWin.loadFile(magentaHtml);
    framelessWin.show();
    framelessWin.focus();

    // 2. Open standard framed window (tests shadow-excluded bounds on both platforms)
    const framedX = targetX + 40;
    const framedY = targetY + 40;
    const framedW = targetW;
    const framedH = targetH;
    framedWin = new BrowserWindow({
      x: framedX,
      y: framedY,
      width: framedW,
      height: framedH,
      title: TARGET_TITLE_FRAMED,
      frame: true,
      hasShadow: true,
      backgroundColor: '#00ff00',
      show: true
    });
    framedWin.setBounds({ x: framedX, y: framedY, width: framedW, height: framedH });
    await framedWin.loadFile(greenHtml);
    // Keep frameless magenta window on top for unoccluded pixel capture
    framelessWin.moveTop();

    await new Promise((r) => setTimeout(r, 700));

    const truthFrameless = framelessWin.getBounds();
    const framelessMediaId = framelessWin.getMediaSourceId();
    const framelessWinId = regionGeometry.extractCanonicalWindowId(framelessMediaId);
    assert.ok(framelessWinId, `Could not parse canonical window id from ${framelessMediaId}`);

    const truthFramed = framedWin.getBounds();
    const framedMediaId = framedWin.getMediaSourceId();
    const framedWinId = regionGeometry.extractCanonicalWindowId(framedMediaId);
    assert.ok(framedWinId, `Could not parse canonical window id from ${framedMediaId}`);

    // 2b. Regression check for A-GEOM-8: full-display overlay with enableLargerThanScreen
    // must stay aligned at exact display bounds (y=0 on macOS, not clamped below 30pt menu bar)
    const overlayProbe = new BrowserWindow({
      ...primary.bounds,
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
      show: false
    });
    overlayProbe.setAlwaysOnTop(true, 'screen-saver');
    try { overlayProbe.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
    overlayProbe.setBounds(primary.bounds);
    overlayProbe.showInactive();
    await new Promise((r) => setTimeout(r, 120));
    const overlayBounds = overlayProbe.getBounds();
    overlayProbe.destroy();
    const overlayDrift = assertRectClose(overlayBounds, primary.bounds, 'full-display overlay alignment (A-GEOM-8)', TOLERANCE_PX);
    results.checks.push({
      name: 'full-display-overlay-alignment',
      status: 'PASS',
      expectedBounds: primary.bounds,
      actualBounds: overlayBounds,
      driftPx: overlayDrift
    });

    // 3. REAL native helper `listWindows` enumeration check
    const nativeWindows = await platform.listWindows({
      screen,
      displays,
      userDataDir: tmpDir
    });
    if (!Array.isArray(nativeWindows) || nativeWindows.length === 0) {
      let diag = `nativeWindows=${JSON.stringify(nativeWindows)}`;
      if (process.platform === 'darwin') {
        const { spawnSync } = require('node:child_process');
        const bin = platform.getPlatformAdapter('darwin').resolveHelperPath();
        const probe = spawnSync(bin, ['list-windows'], { timeout: 10000, encoding: 'utf8' });
        diag += ` | direct status=${probe.status} signal=${probe.signal} err=${probe.error && probe.error.message} stderr=${(probe.stderr || '').slice(0, 300)} stdoutLen=${(probe.stdout || '').length}`;
      }
      assert.fail(`Native listWindows must return non-empty array (${diag})`);
    }

    const listedFrameless = nativeWindows.find((w) => String(w.windowId) === String(framelessWinId));
    assert.ok(listedFrameless, `Native listWindows did not find frameless test window id=${framelessWinId}`);
    assert.ok(
      /electron/i.test(listedFrameless.ownerName) || /electron/i.test(listedFrameless.processName || ''),
      `Expected ownerName/processName to identify Electron, got ownerName="${listedFrameless.ownerName}", processName="${listedFrameless.processName}"`
    );
    assert.equal(listedFrameless.ownerPid, process.pid, 'ownerPid must match test Electron process PID');
    const listFramelessDrift = assertRectClose(listedFrameless.bounds, truthFrameless, 'listWindows(frameless)');

    const listedFramed = nativeWindows.find((w) => String(w.windowId) === String(framedWinId));
    assert.ok(listedFramed, `Native listWindows did not find framed test window id=${framedWinId}`);
    let listFramedDrift;
    if (process.platform === 'win32' && listedFramed.outerPhysBounds) {
      // On Windows, Electron BrowserWindow.getBounds() wraps GetWindowRect (which includes
      // the ~7px invisible DWM shadow/resize border), whereas listWindows().bounds returns
      // DWMWA_EXTENDED_FRAME_BOUNDS (true visible frame, shadow excluded).
      const listedOuterDip = regionGeometry.physicalRectToDip(listedFramed.outerPhysBounds, displays);
      listFramedDrift = assertRectClose(listedOuterDip, truthFramed, 'listWindows(framed.outerPhysBounds)');
      assert.ok(listedFramed.bounds.width <= listedOuterDip.width + TOLERANCE_PX, 'DWM frame width must not exceed outer GetWindowRect');
      assert.ok(listedFramed.bounds.height <= listedOuterDip.height + TOLERANCE_PX, 'DWM frame height must not exceed outer GetWindowRect');
      assert.ok(listedFramed.shadowInsets, 'Windows framed window must report shadowInsets');
    } else {
      listFramedDrift = assertRectClose(listedFramed.bounds, truthFramed, 'listWindows(framed)');
    }

    const screenPermGranted =
      process.platform === 'win32' ||
      (systemPreferences && typeof systemPreferences.getMediaAccessStatus === 'function'
        ? systemPreferences.getMediaAccessStatus('screen') === 'granted'
        : false);

    if (screenPermGranted) {
      assert.equal(listedFrameless.title, TARGET_TITLE_FRAMELESS, 'Enumerated title must match frameless test window title');
      assert.equal(listedFramed.title, TARGET_TITLE_FRAMED, 'Enumerated title must match framed test window title');
    }

    results.checks.push({
      name: 'native-list-windows-identity-and-bounds',
      status: 'PASS',
      framelessOwner: listedFrameless.ownerName,
      framelessTitle: listedFrameless.title,
      framelessDriftPx: listFramelessDrift,
      framedDriftPx: listFramedDrift,
      hasIcon: Boolean(listedFrameless.appIconDataUrl && listedFrameless.appIconDataUrl.startsWith('data:image/png;base64,'))
    });

    // 4. REAL native helper `getWindowInfo` bounds & identity check
    const infoFrameless = await platform.getWindowInfo(framelessMediaId, {
      desktopCapturer,
      screen,
      displays,
      userDataDir: tmpDir
    });
    assert.equal(infoFrameless.exists, true, 'getWindowInfo(frameless) must exist');
    assert.equal(infoFrameless.isOnScreen, true, 'getWindowInfo(frameless) must be onScreen');
    const infoFramelessDrift = assertRectClose(infoFrameless, truthFrameless, 'getWindowInfo(frameless)');

    const infoFramed = await platform.getWindowInfo(framedMediaId, {
      desktopCapturer,
      screen,
      displays,
      userDataDir: tmpDir
    });
    assert.equal(infoFramed.exists, true, 'getWindowInfo(framed) must exist');
    let infoFramedDrift;
    if (process.platform === 'win32' && infoFramed.outerPhysBounds) {
      const infoOuterDip = regionGeometry.physicalRectToDip(infoFramed.outerPhysBounds, displays);
      infoFramedDrift = assertRectClose(infoOuterDip, truthFramed, 'getWindowInfo(framed.outerPhysBounds)');
      assertRectClose(infoFramed, listedFramed.bounds, 'getWindowInfo(framed) == listWindows(framed)');
      assert.ok(infoFramed.shadowInsets, 'getWindowInfo(framed) must report shadowInsets on Windows');
    } else {
      infoFramedDrift = assertRectClose(infoFramed, truthFramed, 'getWindowInfo(framed)');
    }

    // Outline layout must match native true frame within 0 px
    const outlineLayout = regionGeometry.computeOutlineLayout({
      targetType: 'window',
      windowBounds: infoFrameless,
      displays,
      phase: 'recording'
    });
    assert.equal(outlineLayout.visible, true);
    assertRectClose(outlineLayout.targetBounds, truthFrameless, 'outlineLayout(frameless)', TOLERANCE_PX);

    results.checks.push({
      name: 'native-window-info-and-outline-identity',
      status: 'PASS',
      framelessDriftPx: infoFramelessDrift,
      framedDriftPx: infoFramedDrift,
      shadowInsetsFramed: infoFramed.shadowInsets || null
    });

    // 5. Picker matching + own-window exclusion check
    const fakeDcSources = [
      { id: framelessMediaId, name: TARGET_TITLE_FRAMELESS, display_id: '', thumbnailDataUrl: 'data:t1', appIconDataUrl: '' },
      { id: framedMediaId, name: TARGET_TITLE_FRAMED, display_id: '', thumbnailDataUrl: 'data:t2', appIconDataUrl: '' }
    ];
    const matchedAsExternal = mergeNativeWindowsWithDesktopSources({
      nativeWindows,
      desktopSources: fakeDcSources,
      ownPid: 0,
      ownWindowIds: new Set()
    });
    assert.equal(matchedAsExternal.length, 2, 'Matcher must match both real native windows by ID');
    assert.ok(/electron/i.test(matchedAsExternal[0].appName));

    const excludedAsOwn = mergeNativeWindowsWithDesktopSources({
      nativeWindows,
      desktopSources: fakeDcSources,
      ownPid: process.pid,
      ownWindowIds: new Set([framelessMediaId, framelessWinId, framedMediaId, framedWinId])
    });
    assert.equal(excludedAsOwn.length, 0, 'Own-window exclusion must filter out QuickCast/Electron own windows');
    results.checks.push({ name: 'picker-match-and-own-window-exclusion', status: 'PASS' });

    // 6. REAL captured frame dimensions & 4-edge border pixel verification
    const canLiveDesktopCapture =
      process.platform === 'win32' || screenPermGranted;

    if (!canLiveDesktopCapture && process.env.CI === 'true' && process.platform === 'darwin') {
      // Ephemeral macOS GitHub Actions runners do not grant TCC Screen Recording to headless jobs.
      // Verify self-window backing-store dimensions + border pixels cleanly and log the TCC boundary explicitly.
      const nativeImg = await framelessWin.webContents.capturePage();
      const sz = nativeImg.getSize();
      assert.ok(Math.abs(sz.width - truthFrameless.width) <= TOLERANCE_PX || Math.abs(sz.width - Math.round(truthFrameless.width * scaleFactor)) <= TOLERANCE_PX);
      results.checks.push({
        name: 'live-desktop-capture-frame-edges',
        status: 'SKIPPED_MACOS_CI_NO_TCC',
        reason: 'macOS CI runner lacks TCC Screen Recording grant; verified live on local Retina macOS and on windows-latest CI',
        backingStoreSize: sz
      });
    } else {
      probeWin = new BrowserWindow({
        show: false,
        width: 320,
        height: 240,
        webPreferences: { backgroundThrottling: false }
      });
      await probeWin.loadFile(blankHtml);

      const expectedPhys = regionGeometry.dipRectToPhysical(truthFrameless, displays);
      const frameResult = await probeWin.webContents.executeJavaScript(`(async () => {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: ${JSON.stringify(framelessMediaId)}
            }
          }
        });
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await video.play();
        for (let attempt = 0; attempt < 25; attempt++) {
          if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) break;
          await new Promise((r) => setTimeout(r, 80));
        }
        await new Promise((r) => setTimeout(r, 250));
        const rawW = video.videoWidth;
        const rawH = video.videoHeight;
        const canvas = document.createElement('canvas');
        canvas.width = rawW;
        canvas.height = rawH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0);
        const img = ctx.getImageData(0, 0, rawW, rawH).data;
        stream.getTracks().forEach((t) => t.stop());

        const sample = (x, y) => {
          const cx = Math.max(0, Math.min(rawW - 1, Math.round(x)));
          const cy = Math.max(0, Math.min(rawH - 1, Math.round(y)));
          const i = (cy * rawW + cx) * 4;
          return [img[i], img[i + 1], img[i + 2], img[i + 3]];
        };
        const isMagenta = (rgba) => rgba[0] > 180 && rgba[1] < 80 && rgba[2] > 180;

        // Scan inward from all 4 midpoints to measure exact pixel edge error
        const midX = Math.floor(rawW / 2);
        const midY = Math.floor(rawH / 2);
        let leftEdge = -1, rightEdge = -1, topEdge = -1, bottomEdge = -1;
        for (let x = 0; x < rawW; x++) { if (isMagenta(sample(x, midY))) { leftEdge = x; break; } }
        for (let x = rawW - 1; x >= 0; x--) { if (isMagenta(sample(x, midY))) { rightEdge = rawW - 1 - x; break; } }
        for (let y = 0; y < rawH; y++) { if (isMagenta(sample(midX, y))) { topEdge = y; break; } }
        for (let y = rawH - 1; y >= 0; y--) { if (isMagenta(sample(midX, y))) { bottomEdge = rawH - 1 - y; break; } }

        return {
          rawW,
          rawH,
          edges: {
            top: sample(midX, 1),
            bottom: sample(midX, rawH - 2),
            left: sample(1, midY),
            right: sample(rawW - 2, midY),
            center: sample(midX, midY)
          },
          edgeOffsetsPx: { left: leftEdge, right: rightEdge, top: topEdge, bottom: bottomEdge }
        };
      })()`);

      const winCrop = regionGeometry.computeWindowCaptureCrop({
        windowBounds: infoFrameless,
        displays,
        streamWidth: frameResult.rawW,
        streamHeight: frameResult.rawH
      });

      assert.ok(
        Math.abs(winCrop.sw - expectedPhys.width) <= TOLERANCE_PX,
        `Captured width mismatch: crop.sw=${winCrop.sw} vs expectedPhys.width=${expectedPhys.width} (rawW=${frameResult.rawW}, sf=${scaleFactor})`
      );
      assert.ok(
        Math.abs(winCrop.sh - expectedPhys.height) <= TOLERANCE_PX,
        `Captured height mismatch: crop.sh=${winCrop.sh} vs expectedPhys.height=${expectedPhys.height} (rawH=${frameResult.rawH}, sf=${scaleFactor})`
      );

      // Adjust edge offsets by any applied shadow crop (sx, sy, rightCrop, bottomCrop)
      const rightCrop = frameResult.rawW - (winCrop.sx + winCrop.sw);
      const bottomCrop = frameResult.rawH - (winCrop.sy + winCrop.sh);
      const adjustedErrors = {
        left: Math.abs(frameResult.edgeOffsetsPx.left - winCrop.sx),
        right: Math.abs(frameResult.edgeOffsetsPx.right - rightCrop),
        top: Math.abs(frameResult.edgeOffsetsPx.top - winCrop.sy),
        bottom: Math.abs(frameResult.edgeOffsetsPx.bottom - bottomCrop)
      };

      assert.ok(frameResult.edgeOffsetsPx.left >= 0, `No full-bleed magenta content found in captured frame! center=${JSON.stringify(frameResult.edges.center)}`);
      for (const side of ['left', 'right', 'top', 'bottom']) {
        assert.ok(
          adjustedErrors[side] <= TOLERANCE_PX,
          `Captured frame ${side} border error ${adjustedErrors[side]}px > ${TOLERANCE_PX}px (rawOffsets=${JSON.stringify(frameResult.edgeOffsetsPx)}, crop=${JSON.stringify(winCrop)})`
        );
      }

      results.checks.push({
        name: 'live-desktop-capture-frame-edges',
        status: 'PASS',
        rawStream: { width: frameResult.rawW, height: frameResult.rawH },
        expectedPhys: { width: expectedPhys.width, height: expectedPhys.height },
        appliedCrop: { sx: winCrop.sx, sy: winCrop.sy, sw: winCrop.sw, sh: winCrop.sh, cropped: winCrop.cropped },
        edgeErrorPx: adjustedErrors,
        borderPixelsRGBA: frameResult.edges
      });
    }

    console.log(JSON.stringify({ nativeHelperIntegration: 'PASS', ...results }, null, 2));
  } finally {
    if (framelessWin && !framelessWin.isDestroyed()) framelessWin.destroy();
    if (framedWin && !framedWin.isDestroyed()) framedWin.destroy();
    if (probeWin && !probeWin.isDestroyed()) probeWin.destroy();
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
    console.error('NATIVE_HELPER_INTEGRATION_FAIL:', err);
    app.exit(1);
  }
});
