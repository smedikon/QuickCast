const test = require('node:test');
const assert = require('node:assert/strict');

const darwin = require('../../src/main/platform/darwin');
const win32 = require('../../src/main/platform/win32');
const platformIndex = require('../../src/main/platform');

const REQUIRED_METHODS = [
  'getCapabilities',
  'getDefaultSaveFolder',
  'copyFileToClipboard',
  'revealInFileManager',
  'getHardwareEncoderCandidates',
  'getEncoderArgs',
  'checkPermissions',
  'requestPermission',
  'resetScreenPermission',
  'openPermissionSettings',
  'getWindowInfo',
  'listWindows',
  'startInputMonitor',
  'getClickContext',
  'applyCaptureExclusion',
  'checkSystemAudioSupport'
];

const CAPABILITY_KEYS = [
  'platform',
  'needsPermissionsFlow',
  'hasMenuBarToggle',
  'modSymbol',
  'modLabel',
  'fileManagerLabel',
  'hardwareEncoderLabel',
  'systemAudioHint'
];

test('Platform adapter contract: darwin and win32 export identical required methods', () => {
  for (const name of REQUIRED_METHODS) {
    assert.equal(typeof darwin[name], 'function', `darwin.${name} must be a function`);
    assert.equal(typeof win32[name], 'function', `win32.${name} must be a function`);
    assert.equal(typeof platformIndex[name], 'function', `platform/index.${name} must be a function`);
  }
});

test('Platform adapter contract: getPlatformAdapter dispatches darwin and win32', () => {
  assert.equal(platformIndex.getPlatformAdapter('darwin'), darwin);
  assert.equal(platformIndex.getPlatformAdapter('win32'), win32);
  assert.equal(typeof platformIndex.getPlatformAdapter(), 'object');
});

test('Platform adapter contract: getCapabilities returns identical key sets', () => {
  const dCap = darwin.getCapabilities();
  const wCap = win32.getCapabilities();

  assert.deepEqual(Object.keys(dCap).sort(), [...CAPABILITY_KEYS].sort());
  assert.deepEqual(Object.keys(wCap).sort(), [...CAPABILITY_KEYS].sort());

  assert.equal(dCap.platform, 'darwin');
  assert.equal(dCap.needsPermissionsFlow, true);
  assert.equal(dCap.hasMenuBarToggle, true);
  assert.equal(dCap.modSymbol, '⌘');
  assert.equal(dCap.modLabel, 'Cmd');
  assert.equal(dCap.fileManagerLabel, 'Reveal in Finder');
  assert.equal(dCap.hardwareEncoderLabel, 'Auto (VideoToolbox)');

  assert.equal(wCap.platform, 'win32');
  assert.equal(wCap.needsPermissionsFlow, false);
  assert.equal(wCap.hasMenuBarToggle, false);
  assert.equal(wCap.modSymbol, 'Ctrl+');
  assert.equal(wCap.modLabel, 'Ctrl');
  assert.equal(wCap.fileManagerLabel, 'Open folder');
  assert.equal(wCap.hardwareEncoderLabel, 'Auto (GPU if available)');
});

test('Platform adapter contract: permissions, audio support, encoder args, and capture exclusion shapes match', async () => {
  const dPerms = await darwin.checkPermissions({});
  const wPerms = await win32.checkPermissions({});
  for (const key of ['screen', 'camera', 'microphone', 'accessibility']) {
    assert.ok(key in dPerms, `darwin permissions missing ${key}`);
    assert.ok(key in wPerms, `win32 permissions missing ${key}`);
    assert.equal(typeof dPerms[key].status, 'string');
    assert.equal(typeof dPerms[key].granted, 'boolean');
    assert.equal(typeof wPerms[key].status, 'string');
    assert.equal(typeof wPerms[key].granted, 'boolean');
  }
  assert.equal(typeof dPerms.screen.needsRelaunch, 'boolean');
  assert.equal(typeof wPerms.screen.needsRelaunch, 'boolean');

  const dAudio = darwin.checkSystemAudioSupport();
  const wAudio = win32.checkSystemAudioSupport();
  for (const k of ['supported', 'native', 'nativeLoopbackSupported', 'mode', 'platform']) {
    assert.ok(k in dAudio, `darwin checkSystemAudioSupport missing ${k}`);
    assert.ok(k in wAudio, `win32 checkSystemAudioSupport missing ${k}`);
  }

  assert.equal(Array.isArray(darwin.getHardwareEncoderCandidates()), true);
  assert.equal(Array.isArray(win32.getHardwareEncoderCandidates()), true);
  assert.equal(Array.isArray(darwin.getEncoderArgs('libx264', '20', { maxH: 1080, fps: 30 })), true);
  assert.equal(Array.isArray(win32.getEncoderArgs('libx264', '20', { maxH: 1080, fps: 30 })), true);

  // applyCaptureExclusion handles missing/throwing window safely
  let excluded = null;
  const mockWin = { setContentProtection(val) { excluded = val; } };
  darwin.applyCaptureExclusion(mockWin, true);
  assert.equal(excluded, true);
  win32.applyCaptureExclusion(mockWin, false);
  assert.equal(excluded, false);
  assert.doesNotThrow(() => darwin.applyCaptureExclusion(null, true));
  assert.doesNotThrow(() => win32.applyCaptureExclusion({ setContentProtection() { throw new Error('boom'); } }, true));
});
