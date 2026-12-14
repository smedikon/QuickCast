'use strict';

const darwin = require('./darwin');
const win32 = require('./win32');

const ADAPTER_METHODS = [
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

function getPlatformAdapter(platformName = process.platform) {
  if (platformName === 'win32') return win32;
  return darwin;
}

const currentAdapter = getPlatformAdapter(process.platform);
const boundDefaults = {};
for (const method of ADAPTER_METHODS) {
  boundDefaults[method] = (...args) => currentAdapter[method](...args);
}

module.exports = {
  getPlatformAdapter,
  ...boundDefaults
};
