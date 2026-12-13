const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const { LocalStore, DEFAULT_HOTKEYS, formatDateFolderName } = require('../../src/main/store');
const ffmpegService = require('../../src/main/ffmpeg-service');
const backendHelpers = require('../../src/main/backend-helpers');
const platform = require('../../src/main/platform');

function makeTmpDir(prefix = 'qc-backend-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createSampleMp4(outPath, { durationSec = 0.6, withTone = true } = {}) {
  const ffmpeg = ffmpegService.resolveFfmpegPath();
  const audioInput = withTone
    ? ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${durationSec}`]
    : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000'];

  execFileSync(
    ffmpeg,
    [
      '-y',
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      `color=c=blue:s=320x180:r=30:d=${durationSec}`,
      ...audioInput,
      '-t',
      String(durationSec),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      outPath
    ],
    { stdio: 'pipe' }
  );
}

test('1. Safe Rename & Delete: retries brief EBUSY/EPERM locks and surfaces real errors without orphaned entries', async () => {
  const tmpDir = makeTmpDir();
  const userDataDir = path.join(tmpDir, 'userData');
  const saveDir = path.join(tmpDir, 'Movies');
  fs.mkdirSync(saveDir, { recursive: true });

  const store = new LocalStore(userDataDir);
  store.updateSettings({ saveFolder: saveDir });

  const mp4Path = path.join(saveDir, 'Original Clip.mp4');
  const txtPath = path.join(saveDir, 'Original Clip.txt');
  fs.writeFileSync(mp4Path, 'fake-mp4-data');
  fs.writeFileSync(txtPath, 'metadata');

  store.upsertRecording({
    id: 'rec-1',
    filePath: mp4Path,
    fileName: 'Original Clip.mp4',
    caseId: 'CASE-1',
    createdAt: new Date().toISOString(),
    durationSec: 5,
    sizeBytes: 13,
    width: 1920,
    height: 1080,
    sourceName: 'Display 1',
    sourceTitle: 'Display 1',
    chapters: [],
    thumbnailPath: ''
  });

  const origRename = fs.promises.rename;
  let renameAttempts = 0;
  fs.promises.rename = async (src, dst) => {
    renameAttempts += 1;
    if (renameAttempts <= 2) {
      const err = new Error('resource busy or locked');
      err.code = 'EBUSY';
      throw err;
    }
    return origRename.call(fs.promises, src, dst);
  };

  try {
    const updated = await store.renameRecording('rec-1', 'Renamed Clip', 'CASE-2');
    assert.equal(renameAttempts >= 3, true);
    assert.equal(updated.fileName, 'Renamed Clip.mp4');
    assert.equal(updated.caseId, 'CASE-2');
    assert.equal(fs.existsSync(path.join(saveDir, 'Renamed Clip.mp4')), true);
    assert.equal(fs.existsSync(mp4Path), false);
    assert.equal(fs.existsSync(path.join(saveDir, 'Renamed Clip.txt')), true);
  } finally {
    fs.promises.rename = origRename;
  }

  const origUnlink = fs.promises.unlink;
  fs.promises.unlink = async () => {
    const err = new Error('operation not permitted');
    err.code = 'EPERM';
    throw err;
  };

  try {
    await assert.rejects(() => store.deleteRecording('rec-1'), /operation not permitted/);
    assert.ok(store.getRecordingById('rec-1'), 'Entry should remain in store if file unlink failed');
  } finally {
    fs.promises.unlink = origUnlink;
  }

  const deleted = await store.deleteRecording('rec-1');
  assert.equal(deleted, true);
  assert.equal(store.getRecordingById('rec-1'), null);
  assert.equal(fs.existsSync(path.join(saveDir, 'Renamed Clip.mp4')), false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('2. Start/Stop Re-entrancy Guard: blocks overlapping toggle-record and deduplicates finalize', async () => {
  const guard = new backendHelpers.RecordingLifecycleGuard();
  assert.equal(guard.canToggleRecord(), true);
  guard.setStatus('countdown');
  assert.equal(guard.canToggleRecord(), false);
  assert.equal(guard.canStartRecording(), false);
  guard.setStatus('recording');
  assert.equal(guard.canToggleRecord(), true);
  guard.setStatus('finalizing');
  assert.equal(guard.canToggleRecord(), false);

  const tmpDir = makeTmpDir();
  const mgr = new backendHelpers.TempSessionManager({ datasyncIntervalMs: 5000 });
  const { sessionId } = await mgr.initSession(tmpDir, { sourceName: 'Display 1' });
  await mgr.appendChunk(sessionId, Buffer.alloc(5000, 1));

  let finalizeCalls = 0;
  const doFinalize = () =>
    mgr.finalizeSession(sessionId, async () => {
      finalizeCalls += 1;
      await new Promise((r) => setTimeout(r, 40));
      return { id: 'final-1' };
    });

  const [r1, r2] = await Promise.all([doFinalize(), doFinalize()]);
  assert.equal(finalizeCalls, 1);
  assert.deepEqual(r1, { id: 'final-1' });
  assert.deepEqual(r2, { id: 'final-1' });

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('3. Crash Recovery: scans both flat macOS layout and nested legacy Windows recovery layout', async () => {
  const tmpDir = makeTmpDir();
  const macTempDir = path.join(tmpDir, 'mac-temp');
  const winRecoveryDir = path.join(tmpDir, 'win-recovery');
  fs.mkdirSync(macTempDir, { recursive: true });
  fs.mkdirSync(path.join(winRecoveryDir, 'win-sess-1'), { recursive: true });

  const mgr = new backendHelpers.TempSessionManager({ datasyncIntervalMs: 10000 });
  const { sessionId, webmPath, metaPath } = await mgr.initSession(macTempDir, {
    caseId: 'INC-42',
    sourceTitle: 'Window A',
    quality: '1080p'
  });
  assert.equal(fs.existsSync(metaPath), true);
  await mgr.appendChunk(sessionId, Buffer.alloc(5000, 0xaa));
  const sess = mgr.activeSessions.get(sessionId);
  await sess.fh.close();
  mgr.activeSessions.delete(sessionId);

  // Also create a legacy nested Windows recovery session
  const winWebm = path.join(winRecoveryDir, 'win-sess-1', 'capture.webm');
  const winMeta = path.join(winRecoveryDir, 'win-sess-1', 'session.json');
  fs.writeFileSync(winWebm, Buffer.alloc(5000, 0xbb));
  fs.writeFileSync(winMeta, JSON.stringify({ caseId: 'WIN-99', sourceName: 'Legacy Win', quality: '720p' }));

  const recoverable = backendHelpers.listRecoverableSessions([macTempDir, winRecoveryDir], mgr.activeSessions);
  assert.equal(recoverable.length, 2);
  const macRec = recoverable.find((r) => r.sessionId === sessionId);
  const winRec = recoverable.find((r) => r.sessionId === 'win-sess-1');
  assert.ok(macRec);
  assert.equal(macRec.webmPath, webmPath);
  assert.equal(macRec.caseId, 'INC-42');
  assert.ok(winRec);
  assert.equal(winRec.webmPath, winWebm);
  assert.equal(winRec.caseId, 'WIN-99');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('4. Multi-Monitor Floating Bar Placement & Annotator Bounds', () => {
  const primary = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 25, width: 1920, height: 1055 }
  };
  const secondary = {
    id: 2,
    bounds: { x: 1920, y: 0, width: 2560, height: 1440 },
    workArea: { x: 1920, y: 25, width: 2560, height: 1415 }
  };
  const displays = [primary, secondary];
  const getDisplayMatching = (rect) =>
    displays.find(
      (d) =>
        rect.x >= d.bounds.x &&
        rect.x < d.bounds.x + d.bounds.width &&
        rect.y >= d.bounds.y &&
        rect.y < d.bounds.y + d.bounds.height
    ) || primary;

  const dispForScreen = backendHelpers.resolveTargetDisplay({
    sourceId: 'screen:2:0',
    displays,
    primaryDisplay: primary,
    getDisplayMatching
  });
  assert.equal(dispForScreen.id, 2);

  const barBounds = backendHelpers.computeControlBarBounds(dispForScreen);
  assert.ok(barBounds.x >= secondary.workArea.x);
  assert.ok(barBounds.y >= secondary.workArea.y);

  const regionBounds = backendHelpers.computeAnnotatorBounds({
    sourceType: 'region',
    region: { x: 1500.4, y: 100.6, width: 640.2, height: 360.8 },
    displayObj: secondary
  });
  assert.deepEqual(regionBounds, { x: 1500, y: 101, width: 640, height: 361 });
});

test('5. Thumbnail Letterbox Color & Cancel Export', async () => {
  assert.ok(ffmpegService.THUMBNAIL_VF.includes('pad=480:270'));
  assert.ok(ffmpegService.THUMBNAIL_VF.includes('#090B0E'));

  const tmpDir = makeTmpDir();
  const partialOut = path.join(tmpDir, 'partial-export.mp4');
  fs.writeFileSync(partialOut, 'partial');

  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () =>
      ffmpegService.exportEditedVideo({
        inputPath: path.join(tmpDir, 'nonexistent.mp4'),
        outputPath: partialOut,
        signal: controller.signal
      }),
    (err) => err.cancelled === true || err.name === 'AbortError'
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('6. Manual Check for Updates targets smedikon/QuickCast and preload exposes APIs', async () => {
  let fetchCalls = 0;
  let openedUrl = null;

  const mockFetch = async (url) => {
    fetchCalls += 1;
    assert.ok(url.includes('api.github.com/repos/smedikon/QuickCast/releases/latest'));
    return {
      ok: true,
      json: async () => ({
        tag_name: 'v1.2.1',
        html_url: 'https://github.com/smedikon/QuickCast/releases/tag/v1.2.1',
        name: 'QuickCast v1.2.1'
      })
    };
  };

  const res = await backendHelpers.checkForUpdates({
    currentVersion: '1.2.0',
    fetchImpl: mockFetch,
    openExternal: async (u) => {
      openedUrl = u;
    }
  });

  assert.equal(fetchCalls, 1);
  assert.equal(res.ok, true);
  assert.equal(res.updateAvailable, true);
  assert.equal(res.latestVersion, '1.2.1');
  assert.equal(openedUrl, 'https://github.com/smedikon/QuickCast/releases/tag/v1.2.1');

  const preloadSrc = fs.readFileSync(path.resolve(__dirname, '..', '..', 'src', 'preload', 'main-preload.js'), 'utf8');
  assert.ok(preloadSrc.includes('checkForUpdates'));
  assert.ok(preloadSrc.includes('cancelExport'));
});

test('7. macOS Permissions & Swift helper at native/macos/quickcast-mac-helper.swift', () => {
  const report = backendHelpers.buildPermissionsReport({
    platform: 'darwin',
    screenStatus: 'granted',
    camStatus: 'granted',
    micStatus: 'denied',
    preflightOk: true,
    testCaptureOk: true,
    screenGrantedAtLaunch: true,
    axTrusted: false
  });
  assert.equal(report.screen.granted, true);
  assert.equal(report.microphone.granted, false);
  assert.equal(report.accessibility.granted, false);

  const swiftSrc = fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'native', 'macos', 'quickcast-mac-helper.swift'),
    'utf8'
  );
  assert.ok(/if\s+axTrusted\s*\{[\s\S]*addGlobalMonitorForEvents/.test(swiftSrc));
  assert.ok(swiftSrc.includes('NSPasteboard.general'));
});

test('8. Store defaults, hotkeys, FFmpeg args, waveform, and Save Folder sync/import', async () => {
  const tmpDir = makeTmpDir();
  const userDataDir = path.join(tmpDir, 'userData');
  const saveDir = path.join(tmpDir, 'SaveFolder');
  const thumbDir = path.join(tmpDir, 'Thumbs');
  const extDir = path.join(tmpDir, 'External');
  fs.mkdirSync(saveDir, { recursive: true });
  fs.mkdirSync(thumbDir, { recursive: true });
  fs.mkdirSync(extDir, { recursive: true });

  const store = new LocalStore(userDataDir);
  const settings = store.getSettings();
  assert.equal(settings.fps, 30);
  assert.equal(settings.encoderMode, 'auto');
  assert.deepEqual(settings.hotkeys, DEFAULT_HOTKEYS);

  const hw60 = ffmpegService.getStandardH264Args(1080, true, 60);
  const expectedHw = platform.getHardwareEncoderCandidates()[0];
  assert.ok(hw60.includes(expectedHw), `Expected ${expectedHw} in ${hw60.join(' ')}`);
  assert.equal(hw60[hw60.indexOf('-r') + 1], '60');

  const cpu30 = ffmpegService.getStandardH264Args(720, false, 30);
  assert.ok(cpu30.includes('libx264'));
  assert.equal(cpu30[cpu30.indexOf('-r') + 1], '30');

  store.updateSettings({ saveFolder: saveDir });
  const existingMp4 = path.join(saveDir, 'Existing Demo.mp4');
  createSampleMp4(existingMp4, { durationSec: 0.5, withTone: true });

  const peaks = await ffmpegService.getWaveform(existingMp4, 24);
  assert.equal(peaks.length, 24);
  assert.ok(peaks.some((v) => v > 0.1));

  const synced = await backendHelpers.syncLibraryFolder({
    store,
    ffmpegService,
    thumbCacheDir: thumbDir
  });
  assert.equal(synced.length, 1);

  const extMp4 = path.join(extDir, 'Existing Demo.mp4');
  createSampleMp4(extMp4, { durationSec: 0.5, withTone: false });
  const imported = await backendHelpers.importMp4Files({
    filePaths: [extMp4],
    store,
    ffmpegService,
    thumbCacheDir: thumbDir
  });
  assert.equal(imported.length, 1);
  assert.equal(imported[0].fileName, 'Existing Demo (2).mp4');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('9. registerHotkeysWithRegistry rejects duplicate accelerators across QuickCast actions', () => {
  const registered = [];
  let unregisteredCount = 0;
  const registry = {
    unregisterAll() {
      unregisteredCount += 1;
    },
    register(acc) {
      registered.push(acc);
      return true;
    }
  };

  const res = backendHelpers.registerHotkeysWithRegistry(
    {
      startStop: 'CommandOrControl+Shift+R',
      pauseResume: 'commandorcontrol+shift+r',
      chapterMarker: 'CommandOrControl+Shift+M',
      toggleDraw: 'CommandOrControl+Shift+D'
    },
    registry,
    () => {}
  );

  assert.equal(unregisteredCount, 1);
  assert.equal(res.ok, false);
  assert.deepEqual(registered, []);
  assert.ok(res.conflicts.includes('startStop') || res.conflicts.includes('pauseResume'));
  assert.match(res.error, /already assigned/i);
});

test('10. FFmpeg buildCropFilter, active process tracking, and real MP4 + GIF crop dimensions', async () => {
  assert.equal(typeof ffmpegService.killAllActiveProcesses, 'function');
  assert.equal(typeof ffmpegService.buildCropFilter, 'function');

  assert.equal(ffmpegService.buildCropFilter(null, 1920, 1080), null);
  assert.equal(ffmpegService.buildCropFilter({ x: 0, y: 0, width: 1, height: 1 }, 1920, 1080), null);
  assert.equal(
    ffmpegService.buildCropFilter({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, 320, 180),
    'crop=160:90:32:18'
  );
  // Clamps to source bounds and rounds to even integers >= 16
  assert.equal(
    ffmpegService.buildCropFilter({ x: 301, y: 171, width: 50, height: 50 }, 320, 180),
    'crop=20:16:300:164'
  );

  const tmpDir = makeTmpDir('qc-crop-test-');
  const srcMp4 = path.join(tmpDir, 'source.mp4');
  const outMp4 = path.join(tmpDir, 'cropped.mp4');
  const outGif = path.join(tmpDir, 'cropped.gif');
  createSampleMp4(srcMp4, { durationSec: 0.5, withTone: true });

  try {
    const mp4Res = await ffmpegService.exportEditedVideo({
      inputPath: srcMp4,
      outputPath: outMp4,
      trimStart: 0,
      trimEnd: 0.5,
      blurs: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2, start: 0, end: 0.5 }],
      crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
      encoderMode: 'cpu'
    });
    assert.equal(mp4Res.usedStreamCopy, false);
    const mp4Probe = await ffmpegService.probeMedia(outMp4);
    assert.equal(mp4Probe.width, 160);
    assert.equal(mp4Probe.height, 90);

    const gifRes = await ffmpegService.exportGif({
      inputPath: srcMp4,
      outputPath: outGif,
      trimStart: 0,
      trimEnd: 0.5,
      blurs: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2, start: 0, end: 0.5 }],
      crop: { x: 32, y: 18, width: 160, height: 90 }
    });
    assert.ok(gifRes.sizeBytes > 0);
    const gifBuf = fs.readFileSync(outGif);
    assert.equal(gifBuf.toString('ascii', 0, 3), 'GIF');
    assert.equal(gifBuf.readUInt16LE(6), 160);
    assert.equal(gifBuf.readUInt16LE(8), 90);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('11. Store persists lastUsed.regionsByDisplay and lastUsed.region safely across updates and reloads', () => {
  const tmpDir = makeTmpDir('qc-region-store-');
  const userDataDir = path.join(tmpDir, 'userData');
  try {
    const store1 = new LocalStore(userDataDir);
    assert.deepEqual(store1.getSettings().lastUsed.regionsByDisplay, {});

    const rect1 = { x: 10, y: 20, width: 640, height: 360, displayId: '1', scaleFactor: 2 };
    const rect2 = { x: 50, y: 60, width: 800, height: 600, displayId: '2', scaleFactor: 1 };

    store1.updateSettings({
      lastUsed: {
        region: rect1,
        regionsByDisplay: { '1': rect1 }
      }
    });
    store1.updateSettings({
      lastUsed: {
        region: rect2,
        regionsByDisplay: { '2': rect2 }
      }
    });

    const store2 = new LocalStore(userDataDir);
    const loaded = store2.getSettings().lastUsed;
    assert.deepEqual(loaded.region, rect2);
    assert.deepEqual(loaded.regionsByDisplay['1'], rect1);
    assert.deepEqual(loaded.regionsByDisplay['2'], rect2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('12. E3 Multi-section export produces one joined MP4/GIF with remapped chapters and falls back to computeKeptIntervals', async () => {
  const fallback = ffmpegService.resolveKeptIntervals({
    trimStart: 1,
    trimEnd: 8,
    cuts: [{ start: 3, end: 5 }],
    durationSec: 10
  });
  assert.deepEqual(fallback, ffmpegService.computeKeptIntervals(1, 8, [{ start: 3, end: 5 }]));

  const tmpDir = makeTmpDir('qc-multisection-export-');
  const srcMp4 = path.join(tmpDir, 'source.mp4');
  const outMp4 = path.join(tmpDir, 'joined.mp4');
  const outGif = path.join(tmpDir, 'joined.gif');
  createSampleMp4(srcMp4, { durationSec: 6, withTone: true });
  const origSize = fs.statSync(srcMp4).size;

  const keptIntervals = [
    { start: 0.5, end: 2.0 },
    { start: 3.5, end: 5.0 }
  ];
  const chapters = [
    { timeSec: 1.0, title: 'Sec 1' },
    { timeSec: 2.5, title: 'Cut Out' },
    { timeSec: 4.0, title: 'Sec 2' }
  ];

  try {
    const mp4Res = await ffmpegService.exportEditedVideo({
      inputPath: srcMp4,
      outputPath: outMp4,
      keptIntervals,
      chapters,
      encoderMode: 'cpu'
    });
    assert.equal(fs.existsSync(outMp4), true);
    assert.equal(mp4Res.usedStreamCopy, false);
    assert.equal(Math.abs(mp4Res.durationSec - 3.0) < 0.05, true);

    const probed = await ffmpegService.probeMedia(outMp4);
    assert.ok(Math.abs(probed.durationSec - 3.0) <= 0.5, `Expected ~3.0s joined MP4, got ${probed.durationSec}s`);
    assert.equal(probed.hasAudio, true);
    assert.equal(probed.chapters.length, 2);
    assert.equal(probed.chapters[0].title, 'Sec 1');
    assert.ok(Math.abs(probed.chapters[0].timeSec - 0.5) <= 0.6, `Unexpected ch0 timeSec: ${probed.chapters[0].timeSec}`);
    assert.equal(probed.chapters[1].title, 'Sec 2');
    assert.ok(Math.abs(probed.chapters[1].timeSec - 2.0) <= 0.6, `Unexpected ch1 timeSec: ${probed.chapters[1].timeSec}`);
    assert.equal(fs.statSync(srcMp4).size, origSize);

    const gifRes = await ffmpegService.exportGif({
      inputPath: srcMp4,
      outputPath: outGif,
      keptIntervals
    });
    assert.equal(fs.existsSync(outGif), true);
    assert.ok(gifRes.sizeBytes > 0);
    assert.equal(Math.abs(gifRes.durationSec - 3.0) < 0.05, true);
    assert.equal(fs.readFileSync(outGif).toString('ascii', 0, 3), 'GIF');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('12. E4 organizeByDateFolders defaults to false, migrates legacy settings, and persists boolean coercion', () => {
  const tmpDir = makeTmpDir('qc-e4-settings-');
  const userDataDir = path.join(tmpDir, 'userData');
  const legacySaveDir = path.join(tmpDir, 'LegacySave');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(legacySaveDir, { recursive: true });

  try {
    // Legacy settings.json lacking organizeByDateFolders
    fs.writeFileSync(
      path.join(userDataDir, 'settings.json'),
      JSON.stringify({ saveFolder: legacySaveDir, defaultQuality: '1080p' }),
      'utf8'
    );

    const store1 = new LocalStore(userDataDir);
    assert.equal(store1.getSettings().organizeByDateFolders, false);

    store1.updateSettings({ organizeByDateFolders: 1 });
    assert.equal(store1.getSettings().organizeByDateFolders, true);

    const store2 = new LocalStore(userDataDir);
    assert.equal(store2.getSettings().organizeByDateFolders, true);

    store2.updateSettings({ organizeByDateFolders: false });
    assert.equal(store2.getSettings().organizeByDateFolders, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('13. E4 save path resolution handles setting off/on, midnight rollover using start date, and sidecar placement', () => {
  const tmpDir = makeTmpDir('qc-e4-paths-');
  const userDataDir = path.join(tmpDir, 'userData');
  const saveDir = path.join(tmpDir, 'SaveFolder');
  fs.mkdirSync(saveDir, { recursive: true });

  try {
    const store = new LocalStore(userDataDir);
    store.updateSettings({ saveFolder: saveDir });

    const startedAt = new Date(2026, 11, 12, 23, 59, 50); // 2026-12-12 23:59:50 local
    const finishedAt = new Date(2026, 11, 13, 0, 0, 30); // 2026-12-13 00:00:30 local

    assert.equal(formatDateFolderName(startedAt), '2026-12-12');
    assert.equal(store.formatDateFolderName(startedAt), '2026-12-12');

    // Setting OFF: saves directly in saveFolder using fallbackDate (current behavior)
    assert.equal(store.resolveRecordingSaveDir(startedAt), saveDir);
    const offPath = store.resolveRecordingOutputPath({
      caseId: '',
      startedAt,
      fallbackDate: finishedAt
    });
    assert.equal(offPath, path.join(saveDir, 'QuickCast 2026-12-13 0000.mp4'));
    assert.equal(fs.existsSync(path.join(saveDir, '2026-12-12')), false);

    // Setting ON: saves in <saveFolder>/YYYY-MM-DD using recording start date
    store.updateSettings({ organizeByDateFolders: true });
    // Toggling ON must not eagerly create empty date folders
    assert.equal(fs.existsSync(path.join(saveDir, '2026-12-12')), false);
    assert.equal(store.resolveRecordingSaveDir(startedAt), path.join(saveDir, '2026-12-12'));

    const onPath = store.resolveRecordingOutputPath({
      caseId: 'CASE-42',
      startedAt,
      fallbackDate: finishedAt
    });
    assert.equal(onPath, path.join(saveDir, '2026-12-12', 'CASE-42 - QuickCast 2026-12-12 2359.mp4'));
    assert.equal(fs.existsSync(path.join(saveDir, '2026-12-12')), true);

    // Collision deduplication and recovery suffix inside date folder
    fs.writeFileSync(onPath, 'stub', 'utf8');
    const onPathDup = store.resolveRecordingOutputPath({
      caseId: 'CASE-42',
      startedAt,
      fallbackDate: finishedAt
    });
    assert.equal(onPathDup, path.join(saveDir, '2026-12-12', 'CASE-42 - QuickCast 2026-12-12 2359 (2).mp4'));

    const recoveredPath = store.resolveRecordingOutputPath({
      caseId: 'CASE-42',
      startedAt,
      fallbackDate: finishedAt,
      suffix: ' - recovered'
    });
    assert.equal(
      recoveredPath,
      path.join(saveDir, '2026-12-12', 'CASE-42 - QuickCast 2026-12-12 2359 - recovered.mp4')
    );

    // Sidecar .txt sits alongside the MP4 inside the date folder
    const txtPath = store.writeSidecarTxt(onPath, {
      caseId: 'CASE-42',
      recordedAtIso: startedAt.toISOString(),
      durationSec: 40,
      sourceTitle: 'Display 1',
      width: 1920,
      height: 1080,
      chapters: []
    });
    assert.equal(txtPath, path.join(saveDir, '2026-12-12', 'CASE-42 - QuickCast 2026-12-12 2359.txt'));
    assert.equal(fs.existsSync(txtPath), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('14. E4 syncLibraryFolder discovers recordings in both root and YYYY-MM-DD folders without moving existing files', async () => {
  const tmpDir = makeTmpDir('qc-e4-sync-');
  const userDataDir = path.join(tmpDir, 'userData');
  const saveDir = path.join(tmpDir, 'SaveFolder');
  const thumbDir = path.join(tmpDir, 'Thumbs');
  const dateDir = path.join(saveDir, '2026-12-12');
  const tempDir = path.join(saveDir, '.quickcast-temp');
  const otherDir = path.join(saveDir, 'archive');
  const nestedDir = path.join(dateDir, 'nested');

  fs.mkdirSync(dateDir, { recursive: true });
  fs.mkdirSync(tempDir, { recursive: true });
  fs.mkdirSync(otherDir, { recursive: true });
  fs.mkdirSync(nestedDir, { recursive: true });
  fs.mkdirSync(thumbDir, { recursive: true });

  try {
    const store = new LocalStore(userDataDir);
    store.updateSettings({ saveFolder: saveDir, organizeByDateFolders: false });

    const rootMp4 = path.join(saveDir, 'root-clip.mp4');
    const dateMp4 = path.join(dateDir, 'date-clip.mp4');
    const tempMp4 = path.join(tempDir, 'temp-clip.mp4');
    const otherMp4 = path.join(otherDir, 'ignored-clip.mp4');
    const nestedMp4 = path.join(nestedDir, 'deep-clip.mp4');

    createSampleMp4(rootMp4, { durationSec: 0.4, withTone: false });
    createSampleMp4(dateMp4, { durationSec: 0.4, withTone: false });
    createSampleMp4(tempMp4, { durationSec: 0.4, withTone: false });
    createSampleMp4(otherMp4, { durationSec: 0.4, withTone: false });
    createSampleMp4(nestedMp4, { durationSec: 0.4, withTone: false });

    // Even with organizeByDateFolders OFF, sync discovers both root and YYYY-MM-DD clips
    const syncedOff = await backendHelpers.syncLibraryFolder({
      store,
      ffmpegService,
      thumbCacheDir: thumbDir
    });
    const syncedPaths = syncedOff.map((i) => path.resolve(i.filePath)).sort();
    assert.deepEqual(syncedPaths, [path.resolve(dateMp4), path.resolve(rootMp4)].sort());

    // Toggling ON and back OFF never moves or deletes existing files
    store.updateSettings({ organizeByDateFolders: true });
    const syncedOn = await backendHelpers.syncLibraryFolder({
      store,
      ffmpegService,
      thumbCacheDir: thumbDir
    });
    assert.equal(syncedOn.length, 2);
    assert.equal(fs.existsSync(rootMp4), true);
    assert.equal(fs.existsSync(dateMp4), true);

    store.updateSettings({ organizeByDateFolders: false });
    const reloaded = new LocalStore(userDataDir);
    const listed = reloaded.listLibrary();
    assert.equal(listed.length, 2);

    // Rename & delete work in place inside the date folder
    const dateEntry = listed.find((i) => path.resolve(i.filePath) === path.resolve(dateMp4));
    assert.ok(dateEntry);
    const renamed = await reloaded.renameRecording(dateEntry.id, 'renamed-date-clip');
    const renamedPath = path.join(dateDir, 'renamed-date-clip.mp4');
    assert.equal(path.resolve(renamed.filePath), path.resolve(renamedPath));
    assert.equal(fs.existsSync(renamedPath), true);

    const deleted = await reloaded.deleteRecording(dateEntry.id);
    assert.equal(deleted, true);
    assert.equal(fs.existsSync(renamedPath), false);
    assert.equal(fs.existsSync(rootMp4), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
