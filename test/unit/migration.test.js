const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
  LocalStore,
  migrateLegacySettings,
  migrateLegacyLibrary,
  writeJsonAtomic
} = require('../../src/main/store');

function makeTmpDir(prefix = 'qc-mig-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('migrateLegacySettings: migrates Windows v1.1.1 settings cleanly and preserves unknown fields', () => {
  const legacyWinSettings = {
    saveFolder: 'C:\\Users\\Alice\\Videos\\QuickCast',
    quality: '720p',
    fps: 60,
    hardwareEncoding: 'cpu',
    countdown: false,
    micEnabled: false,
    selectedMicId: 'mic-123',
    computerAudio: true,
    cameraEnabled: true,
    selectedCameraId: 'cam-456',
    cameraSize: 'L',
    cameraPosition: { preset: 'top-left', nx: 0.03, ny: 0.05 },
    cameraMirror: false,
    clickHighlight: true,
    keystrokeOverlay: true,
    sourceType: 'window',
    selectedSourceId: 'window:777:0',
    activePresetId: 'bug-report',
    hasSeenWelcome: true,
    hotkeys: {
      toggleRecord: 'CommandOrControl+Shift+1',
      togglePause: 'CommandOrControl+Shift+2',
      addChapter: 'CommandOrControl+Shift+3',
      toggleAnnotate: 'CommandOrControl+Shift+4'
    },
    customPresets: [],
    presets: [
      { id: 'bug-report', name: 'Bug report', builtin: true, settings: {} },
      { id: 'custom-win-1', name: 'My Win Preset', builtin: false, settings: { quality: '720p' } }
    ],
    unknownLegacyFlag: 'keep-me'
  };

  const migrated = migrateLegacySettings(legacyWinSettings, '/tmp/default');
  assert.equal(migrated.defaultQuality, '720p');
  assert.equal(migrated.lastUsed.quality, '720p');
  assert.equal(migrated.encoderMode, 'cpu');
  assert.equal(migrated.bubbleSize, 'L');
  assert.equal(migrated.bubbleCorner, 'top-left');
  assert.equal(migrated.bubbleMirrored, false);
  assert.equal(migrated.computerAudioDefault, true);
  assert.equal(migrated.lastUsed.computerAudio, true);
  assert.equal(migrated.lastUsed.micEnabled, false);
  assert.equal(migrated.lastUsed.micDeviceId, 'mic-123');
  assert.equal(migrated.lastUsed.cameraEnabled, true);
  assert.equal(migrated.lastUsed.cameraDeviceId, 'cam-456');
  assert.equal(migrated.lastUsed.clickHighlight, true);
  assert.equal(migrated.lastUsed.keystrokeOverlay, true);
  assert.equal(migrated.lastUsed.captureMode, 'window');
  assert.equal(migrated.lastUsed.sourceId, 'window:777:0');
  assert.equal(migrated.lastUsed.presetId, 'bug-report');
  assert.equal(migrated.welcomeDismissed, true);
  assert.equal(migrated.hotkeys.startStop, 'CommandOrControl+Shift+1');
  assert.equal(migrated.hotkeys.pauseResume, 'CommandOrControl+Shift+2');
  assert.equal(migrated.hotkeys.chapterMarker, 'CommandOrControl+Shift+3');
  assert.equal(migrated.hotkeys.toggleDraw, 'CommandOrControl+Shift+4');
  assert.equal(migrated.customPresets.length, 1);
  assert.equal(migrated.customPresets[0].id, 'custom-win-1');
  assert.equal(migrated.unknownLegacyFlag, 'keep-me');
});

test('migrateLegacySettings: is idempotent and does not overwrite already-migrated unified fields', () => {
  const unified = {
    saveFolder: '/Users/alice/Movies/QuickCast',
    defaultQuality: '1080p',
    encoderMode: 'auto',
    bubbleSize: 'S',
    bubbleCorner: 'top-right',
    bubbleMirrored: true,
    computerAudioDefault: false,
    welcomeDismissed: true,
    hotkeys: {
      startStop: 'CommandOrControl+Shift+9',
      pauseResume: 'CommandOrControl+Shift+P',
      chapterMarker: 'CommandOrControl+Shift+M',
      toggleDraw: 'CommandOrControl+Shift+D'
    },
    lastUsed: {
      quality: '720p',
      computerAudio: false,
      captureMode: 'region'
    },
    customPresets: [{ id: 'c1', name: 'Existing', builtin: false }],
    // stale legacy keys should NOT overwrite unified keys
    quality: '720p',
    hardwareEncoding: 'cpu',
    hotkeysLegacyFlag: true
  };

  const once = migrateLegacySettings(unified, '/tmp/default');
  const twice = migrateLegacySettings(once, '/tmp/default');
  assert.deepEqual(twice, once);
  assert.equal(once.defaultQuality, '1080p');
  assert.equal(once.encoderMode, 'auto');
  assert.equal(once.bubbleSize, 'S');
  assert.equal(once.hotkeys.startStop, 'CommandOrControl+Shift+9');
  assert.equal(once.lastUsed.captureMode, 'region');
});

test('migrateLegacyLibrary: migrates Windows array format to { items } and maps duration/thumbPath/chapters', () => {
  const legacyArray = [
    {
      id: 'win-1',
      filePath: '/tmp/clip.mp4',
      fileName: 'clip.mp4',
      duration: 12.5,
      thumbPath: '/tmp/clip.jpg',
      chapters: [{ time: 3.2, title: 'Intro' }],
      extraField: 'preserved'
    }
  ];

  const migrated = migrateLegacyLibrary(legacyArray);
  assert.equal(Array.isArray(migrated.items), true);
  assert.equal(migrated.items.length, 1);
  assert.equal(migrated.items[0].durationSec, 12.5);
  assert.equal(migrated.items[0].thumbnailPath, '/tmp/clip.jpg');
  assert.deepEqual(migrated.items[0].chapters, [{ timeSec: 3.2, title: 'Intro' }]);
  assert.equal(migrated.items[0].extraField, 'preserved');

  // Idempotent on already-migrated object
  const twice = migrateLegacyLibrary(migrated);
  assert.deepEqual(twice, migrated);
});

test('LocalStore: backs up malformed JSON before returning defaults and writes atomically with EBUSY retry', () => {
  const tmpDir = makeTmpDir();
  const userDataDir = path.join(tmpDir, 'userData');
  fs.mkdirSync(userDataDir, { recursive: true });

  const settingsPath = path.join(userDataDir, 'settings.json');
  const libraryPath = path.join(userDataDir, 'library.json');
  fs.writeFileSync(settingsPath, '{broken json', 'utf8');
  fs.writeFileSync(libraryPath, 'not valid json', 'utf8');

  const store = new LocalStore(userDataDir);
  assert.equal(store.getSettings().defaultQuality, '1080p');
  assert.deepEqual(store.listLibrary(), []);

  const files = fs.readdirSync(userDataDir);
  assert.ok(files.some((f) => f.startsWith('settings.json.corrupt-') && f.endsWith('.bak')));
  assert.ok(files.some((f) => f.startsWith('library.json.corrupt-') && f.endsWith('.bak')));

  // Verify writeJsonAtomic retries on EBUSY
  const target = path.join(tmpDir, 'atomic.json');
  const origRename = fs.renameSync;
  let attempts = 0;
  fs.renameSync = (src, dst) => {
    attempts += 1;
    if (attempts <= 2) {
      const err = new Error('busy');
      err.code = 'EBUSY';
      throw err;
    }
    return origRename.call(fs, src, dst);
  };
  try {
    writeJsonAtomic(target, { ok: true });
    assert.equal(attempts, 3);
    assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), { ok: true });
  } finally {
    fs.renameSync = origRename;
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
