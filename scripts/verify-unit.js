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

function run() {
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
    console.log('✓ Recorder, Editor, and UI regression invariants verified');

    console.log('\nALL UNIT TESTS PASSED!');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run();
