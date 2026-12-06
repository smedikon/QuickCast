'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const store = require('../src/main/store');
const sharingService = require('../src/main/sharingService');
const ffmpegService = require('../src/main/ffmpegService');
const { InputOverlayHelper, SOURCE_HASH, isStampCurrent } = require('../src/main/inputOverlayHelper');
const { compareVersions } = require('../src/main/updateService');

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickcast-unit-'));
  console.log(`Running QuickCast unit tests in ${tmpDir}`);

  try {
    // 1. writeJsonAtomic + readJsonSafe
    const jsonPath = path.join(tmpDir, 'nested', 'state.json');
    for (let i = 0; i < 10; i += 1) {
      store.writeJsonAtomic(jsonPath, { count: i, ok: true });
    }
    const readBack = store.readJsonSafe(jsonPath, null);
    assert.deepStrictEqual(readBack, { count: 9, ok: true });
    console.log('✓ store.writeJsonAtomic verified');

    // 2. sharingService.renameRecordingFiles + caseId sidecar sync
    const mp4Path = path.join(tmpDir, 'QuickCast 2026-12-05 1000.mp4');
    fs.writeFileSync(mp4Path, Buffer.from('fake-mp4-data'));
    const rec = {
      id: 'rec-1',
      filePath: mp4Path,
      fileName: path.basename(mp4Path),
      caseId: '',
      createdAt: new Date().toISOString(),
      duration: 12.5,
      width: 1920,
      height: 1080,
      fps: 30,
      sourceName: 'Desktop App',
      sourceType: 'window',
      chapters: [],
    };
    const renamed = sharingService.renameRecordingFiles(rec, {
      newFileName: 'Case-104 - Demo',
      newCaseId: 'Case-104',
    });
    assert(!fs.existsSync(mp4Path), 'Old MP4 path should be renamed away');
    assert(fs.existsSync(renamed.filePath), 'New MP4 path should exist');
    assert(renamed.sidecarPath && fs.existsSync(renamed.sidecarPath), 'Sidecar .txt should exist');
    assert(fs.readFileSync(renamed.sidecarPath, 'utf8').includes('Case-104'));
    console.log('✓ sharingService.renameRecordingFiles verified');

    // 3. Thumbnail pad color uses Console graphite (#090B0E), not legacy purple (#211230)
    const ffmpegSrc = fs.readFileSync(path.join(__dirname, '../src/main/ffmpegService.js'), 'utf8');
    assert(!ffmpegSrc.includes('#211230'), 'Legacy purple thumbnail pad color must be removed');
    assert(ffmpegSrc.includes('#090B0E'), 'Thumbnail pad color should use Console #090B0E');
    assert.strictEqual(ffmpegService.THUMBNAIL_PAD_COLOR, '#090B0E');
    console.log('✓ ffmpegService Console thumbnail pad color verified');

    // 4. InputOverlayHelper source hash stamp validation
    const helperDir = path.join(tmpDir, 'helper-bin');
    fs.mkdirSync(helperDir, { recursive: true });
    assert.strictEqual(isStampCurrent(helperDir), false, 'Missing stamp must trigger recompile');
    fs.writeFileSync(path.join(helperDir, 'qc-input-helper.sha256'), 'stale-hash', 'utf8');
    assert.strictEqual(isStampCurrent(helperDir), false, 'Stale stamp must trigger recompile');
    fs.writeFileSync(path.join(helperDir, 'qc-input-helper.sha256'), SOURCE_HASH, 'utf8');
    assert.strictEqual(isStampCurrent(helperDir), true, 'Matching stamp should be current');
    const helper = new InputOverlayHelper(tmpDir);
    assert.strictEqual(typeof helper.start, 'function');
    console.log('✓ InputOverlayHelper source-hash stamp invalidation verified');

    // 5. compareVersions semver helper
    assert(compareVersions('1.0.1', '1.0.0') > 0);
    assert(compareVersions('v1.0.1', '1.0.1') === 0);
    assert(compareVersions('1.0.1', 'v1.1.0') < 0);
    assert(compareVersions('1.10.0', '1.2.0') > 0);
    console.log('✓ updateService.compareVersions verified');

    // 6. Recorder & Editor regression invariants
    const recorderSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/js/recorder.js'), 'utf8');
    assert(recorderSrc.includes('ensureCamVideoElement'), 'Recorder must support enabling camera mid-recording');
    assert(recorderSrc.includes('state.recCamVideo'), 'Recorder compositor must read dynamic recCamVideo');
    assert(recorderSrc.includes('loopback'), 'Recorder must warn on computer audio loopback fallback');

    const editorSrc = fs.readFileSync(path.join(__dirname, '../src/renderer/js/editor.js'), 'utf8');
    assert(editorSrc.includes('releaseVideoHandle'), 'Editor must release video handle before rename/delete');
    assert(editorSrc.includes('pausePlayback'), 'Editor must expose pausePlayback on tab switch');
    assert(editorSrc.includes('cancelExport'), 'Editor must wire Cancel Export');

    const indexHtml = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
    assert(indexHtml.includes('btnCancelExport'), 'UI must include Cancel Export button');
    assert(indexHtml.includes('btnCheckUpdates'), 'Settings must include manual Check for updates button');
    assert(indexHtml.includes('btnSourceRegion'), 'UI must include Region capture button');
    assert(indexHtml.includes('btnFps60'), 'UI must include 60 fps toggle');
    assert(indexHtml.includes('btnImportMp4'), 'Library must include Import MP4 button');
    assert(indexHtml.includes('timelineWaveform'), 'Editor must include timelineWaveform canvas');
    console.log('✓ Recorder, Editor, and UI regression invariants verified');

    // 7. v1.1.0 Store upgrade defaults & Region crop & Hardware encoder & Waveform peaks
    const legacyDir = path.join(tmpDir, 'legacy-store');
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(
      path.join(legacyDir, 'settings.json'),
      JSON.stringify({ quality: '720p', hotkeys: { toggleRecord: 'CommandOrControl+Shift+X' } }),
      'utf8'
    );
    const upgradedStore = new store.LocalStore(legacyDir, path.join(tmpDir, 'videos'));
    const upg = upgradedStore.getSettings();
    assert.strictEqual(upg.fps, 30);
    assert.strictEqual(upg.hardwareEncoding, 'auto');
    assert.strictEqual(upg.hotkeys.toggleRecord, 'CommandOrControl+Shift+X');
    assert.strictEqual(upg.hotkeys.toggleAnnotate, 'CommandOrControl+Shift+D');

    const crop = ffmpegService.computeRegionCrop(1920, 1080, { nx: 0.1, ny: 0.1, nw: 0.5, nh: 0.5 });
    assert.strictEqual(crop.w % 2, 0);
    assert.strictEqual(crop.h % 2, 0);
    assert(crop.w > 900 && crop.h > 500);

    const enc = await ffmpegService.detectHardwareEncoder();
    assert(['libx264', 'h264_nvenc', 'h264_qsv', 'h264_amf'].includes(enc));

    const waveMp4 = path.join(tmpDir, 'wave_test.mp4');
    await ffmpegService.runFfmpeg([
      '-y', '-hide_banner',
      '-f', 'lavfi', '-i', 'color=c=black:s=320x180:d=2:r=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', waveMp4,
    ]);
    const peaks = await ffmpegService.extractWaveformPeaks(waveMp4, 40);
    assert.strictEqual(peaks.length, 40);
    assert(peaks.every((p) => p >= 0 && p <= 1));
    assert(fs.existsSync(path.join(__dirname, '../src/renderer/region-selector.html')));
    assert(fs.existsSync(path.join(__dirname, '../src/renderer/annotate-overlay.html')));
    console.log('✓ v1.1.0 store upgrade, region crop, encoder detection, and waveform extraction verified');

    console.log('\nALL UNIT TESTS PASSED!');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
