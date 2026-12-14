'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, spawn } = require('child_process');
const { PERMISSION_SETTINGS_URLS, buildPermissionsReport } = require('../backend-helpers');

function resolveHelperPath() {
  if (process.resourcesPath) {
    const prodPath = path.join(process.resourcesPath, 'bin', 'quickcast-mac-helper');
    if (fs.existsSync(prodPath)) {
      return prodPath;
    }
  }
  const archPath = path.resolve(__dirname, '..', '..', '..', 'build', 'bin', process.arch, 'quickcast-mac-helper');
  if (fs.existsSync(archPath)) {
    return archPath;
  }
  return null;
}

function resolveTccAddonPath() {
  if (process.resourcesPath) {
    const prodPath = path.join(process.resourcesPath, 'bin', 'quickcast-tcc.node');
    if (fs.existsSync(prodPath)) {
      return prodPath;
    }
  }
  const archPath = path.resolve(__dirname, '..', '..', '..', 'build', 'bin', process.arch, 'quickcast-tcc.node');
  if (fs.existsSync(archPath)) {
    return archPath;
  }
  return null;
}

let cachedTccAddon = undefined;
function loadTccAddon() {
  if (cachedTccAddon !== undefined) {
    return cachedTccAddon;
  }
  if (process.platform !== 'darwin') {
    cachedTccAddon = null;
    return null;
  }
  const addonPath = resolveTccAddonPath();
  if (!addonPath) {
    cachedTccAddon = null;
    return null;
  }
  try {
    const mod = require(addonPath);
    if (
      mod &&
      typeof mod.preflightScreenCapture === 'function' &&
      typeof mod.requestScreenCapture === 'function'
    ) {
      cachedTccAddon = mod;
      return mod;
    }
  } catch {
    // Fall back gracefully if native addon cannot be loaded
  }
  cachedTccAddon = null;
  return null;
}

function isElectronRuntime() {
  return Boolean(process.versions && process.versions.electron);
}

function checkNativeScreenPreflight() {
  if (!isElectronRuntime()) return null;
  const addon = loadTccAddon();
  if (!addon) return null;
  try {
    return Boolean(addon.preflightScreenCapture());
  } catch {
    return null;
  }
}

async function requestNativeScreenCapture() {
  if (!isElectronRuntime()) return null;
  const addon = loadTccAddon();
  if (!addon) return null;
  try {
    if (typeof addon.requestScreenCaptureAsync === 'function') {
      const res = await addon.requestScreenCaptureAsync();
      return Boolean(res && res.granted);
    }
    return Boolean(addon.requestScreenCapture());
  } catch {
    return null;
  }
}

function runHelper(args, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const bin = resolveHelperPath();
    if (!bin) {
      return reject(new Error('quickcast-mac-helper binary not found.'));
    }
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        return reject(new Error(stderr || err.message));
      }
      try {
        resolve(JSON.parse(stdout.trim() || '{}'));
      } catch {
        resolve({ raw: stdout.trim() });
      }
    });
  });
}

function getCapabilities() {
  return {
    platform: 'darwin',
    needsPermissionsFlow: true,
    hasMenuBarToggle: true,
    modSymbol: '⌘',
    modLabel: 'Cmd',
    fileManagerLabel: 'Reveal in Finder',
    hardwareEncoderLabel: 'Auto (VideoToolbox)',
    systemAudioHint: 'Uses native macOS system audio capture (or BlackHole if installed).'
  };
}

function getDefaultSaveFolder() {
  return path.join(os.homedir(), 'Movies', 'QuickCast');
}

async function copyFileToClipboard(filePath) {
  return runHelper(['copy-file', filePath], 5000);
}

function revealInFileManager(filePath, shell) {
  if (shell && typeof shell.showItemInFolder === 'function') {
    shell.showItemInFolder(filePath);
  }
  return true;
}

function getHardwareEncoderCandidates() {
  return ['h264_videotoolbox'];
}

function getEncoderArgs(encoderName, crf = '20', opts = {}) {
  const maxH = opts.maxH || 1080;
  const targetFps = Number(opts.fps) === 60 ? '60' : '30';
  if (encoderName === 'h264_videotoolbox') {
    const kbps = maxH <= 720 ? 3200 : 6000;
    return [
      '-c:v',
      'h264_videotoolbox',
      '-b:v',
      `${kbps}k`,
      '-maxrate',
      `${Math.round(kbps * 1.5)}k`,
      '-bufsize',
      `${kbps * 2}k`,
      '-allow_sw',
      '1',
      '-pix_fmt',
      'yuv420p',
      '-r',
      targetFps,
      '-tag:v',
      'avc1'
    ];
  }
  return [
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    String(crf || '20'),
    '-pix_fmt',
    'yuv420p',
    '-r',
    targetFps,
    '-tag:v',
    'avc1'
  ];
}

async function checkPermissions(ctx = {}) {
  const sysPrefs = ctx.systemPreferences;
  const desktopCapturer = ctx.desktopCapturer;
  const micStatus = sysPrefs ? sysPrefs.getMediaAccessStatus('microphone') : 'not-determined';
  const camStatus = sysPrefs ? sysPrefs.getMediaAccessStatus('camera') : 'not-determined';
  const screenStatus = sysPrefs ? sysPrefs.getMediaAccessStatus('screen') : 'not-determined';

  const preflightOk =
    typeof ctx.checkScreenPreflight === 'function'
      ? await ctx.checkScreenPreflight()
      : screenStatus === 'granted' || checkNativeScreenPreflight() === true;

  let testCaptureOk = false;
  if (desktopCapturer && typeof desktopCapturer.getSources === 'function') {
    try {
      const srcs = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 64, height: 36 }
      });
      testCaptureOk = Array.isArray(srcs) && srcs.length > 0 && srcs.some((s) => s.thumbnail && !s.thumbnail.isEmpty());
    } catch {
      testCaptureOk = false;
    }
  }

  const axTrusted = sysPrefs ? sysPrefs.isTrustedAccessibilityClient(false) : false;
  const screenGrantedAtLaunch =
    ctx.screenGrantedAtLaunch !== undefined && ctx.screenGrantedAtLaunch !== null
      ? ctx.screenGrantedAtLaunch
      : screenStatus === 'granted' || preflightOk === true || testCaptureOk;

  return buildPermissionsReport({
    platform: 'darwin',
    screenStatus,
    camStatus,
    micStatus,
    preflightOk,
    testCaptureOk,
    screenGrantedAtLaunch,
    axTrusted
  });
}

async function requestPermission(kind, ctx = {}) {
  const sysPrefs = ctx.systemPreferences;
  const desktopCapturer = ctx.desktopCapturer;
  if (kind === 'camera' && sysPrefs) {
    await sysPrefs.askForMediaAccess('camera');
  } else if (kind === 'microphone' && sysPrefs) {
    await sysPrefs.askForMediaAccess('microphone');
  } else if (kind === 'accessibility' && sysPrefs) {
    sysPrefs.isTrustedAccessibilityClient(true);
  } else if (kind === 'screen') {
    let nativeGranted = null;
    if (typeof ctx.requestScreenCapture === 'function') {
      try {
        nativeGranted = Boolean(await ctx.requestScreenCapture());
      } catch {
        nativeGranted = null;
      }
    } else {
      nativeGranted = await requestNativeScreenCapture();
    }
    if (desktopCapturer && typeof desktopCapturer.getSources === 'function') {
      try {
        await desktopCapturer.getSources({
          types: ['screen', 'window'],
          thumbnailSize: { width: 160, height: 90 }
        });
      } catch {
        // triggers macOS TCC registration for QuickCast.app
      }
    }
    const settleMs = typeof ctx.settleMs === 'number' ? ctx.settleMs : nativeGranted === false ? 350 : 0;
    if (settleMs > 0) {
      await new Promise((r) => setTimeout(r, settleMs));
    }
  }
  return { ok: true };
}

async function resetScreenPermission(ctx = {}) {
  const execFileImpl = typeof ctx.execFileImpl === 'function' ? ctx.execFileImpl : execFile;
  await new Promise((resolve) => {
    execFileImpl(
      '/usr/bin/tccutil',
      ['reset', 'ScreenCapture', 'com.quickcast.mac'],
      { timeout: 4000 },
      () => resolve()
    );
  });
  await requestPermission('screen', ctx);
  return { ok: true, reset: true };
}

async function openPermissionSettings(kind, ctx = {}) {
  const url = PERMISSION_SETTINGS_URLS[kind] || PERMISSION_SETTINGS_URLS.screen;
  if (ctx.shell && typeof ctx.shell.openExternal === 'function') {
    await ctx.shell.openExternal(url);
  }
  return { ok: true };
}

async function getWindowInfo(sourceId, ctx = {}) {
  const rawId = String(sourceId || '');
  const cgWindowId = rawId.startsWith('window:') ? rawId.split(':')[1] : rawId;
  if (!cgWindowId) return { exists: false, uncertain: true };
  const run = typeof ctx.runHelper === 'function' ? ctx.runHelper : runHelper;
  try {
    const info = await run(['window-info', String(cgWindowId)], 2500);
    if (!info || info.exists === false) return info || { exists: false, uncertain: false };
    const bounds = Number.isFinite(Number(info.width)) && Number.isFinite(Number(info.height))
      ? {
          x: Math.round(Number(info.x) || 0),
          y: Math.round(Number(info.y) || 0),
          width: Math.round(Number(info.width) || 0),
          height: Math.round(Number(info.height) || 0)
        }
      : null;
    return {
      ...info,
      windowId: String(cgWindowId),
      ...(bounds || {}),
      bounds,
      ownerPid: Number.isFinite(Number(info.ownerPid)) ? Number(info.ownerPid) : null,
      bundleId: typeof info.bundleId === 'string' ? info.bundleId : ''
    };
  } catch {
    return { exists: false, uncertain: true };
  }
}

async function listWindows(ctx = {}) {
  const run = typeof ctx.runHelper === 'function' ? ctx.runHelper : runHelper;
  try {
    const res = await run(['list-windows'], 10000);
    if (!res || !Array.isArray(res.windows)) return null;
    return res.windows
      .filter((w) => w && w.windowId != null && Number(w.width) >= 2 && Number(w.height) >= 2)
      .map((w) => {
        const bounds = {
          x: Math.round(Number(w.x) || 0),
          y: Math.round(Number(w.y) || 0),
          width: Math.round(Number(w.width) || 0),
          height: Math.round(Number(w.height) || 0)
        };
        return {
          windowId: String(w.windowId),
          ownerName: String(w.ownerName || ''),
          processName: String(w.ownerName || ''),
          ownerPid: Number.isFinite(Number(w.ownerPid)) ? Number(w.ownerPid) : null,
          bundleId: String(w.bundleId || ''),
          title: String(w.title || ''),
          isOnScreen: w.isOnScreen !== false,
          isMinimized: false,
          ...bounds,
          bounds,
          appIconDataUrl: typeof w.appIconDataUrl === 'string' ? w.appIconDataUrl : ''
        };
      });
  } catch {
    return null;
  }
}

async function getClickContext(x, y, ctx = {}) {
  const run = typeof ctx.runHelper === 'function' ? ctx.runHelper : runHelper;
  try {
    const res = await run(['click-context', String(Math.round(Number(x) || 0)), String(Math.round(Number(y) || 0))], 350);
    return {
      appName: String((res && res.appName) || ''),
      windowTitle: String((res && res.windowTitle) || ''),
      ownerPid: Number.isFinite(res && res.ownerPid) ? res.ownerPid : null,
      elementLabel: res && res.elementLabel ? String(res.elementLabel) : null,
      isPasswordField: Boolean(res && res.isPasswordField),
      fieldBounds: res && res.fieldBounds && typeof res.fieldBounds === 'object' ? res.fieldBounds : null
    };
  } catch {
    return {
      appName: '',
      windowTitle: '',
      ownerPid: null,
      elementLabel: null,
      isPasswordField: false,
      fieldBounds: null
    };
  }
}

function startInputMonitor(opts, onEvent) {
  let options = opts || {};
  let callback = onEvent;
  if (typeof opts === 'function') {
    callback = opts;
    options = {};
  }
  if (options.systemPreferences && !options.systemPreferences.isTrustedAccessibilityClient(false)) {
    return { axTrusted: false, stop: () => {} };
  }
  const bin = resolveHelperPath();
  if (!bin) {
    return { axTrusted: false, stop: () => {} };
  }
  const proc = spawn(bin, ['monitor-input'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '';
  proc.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      try {
        const parsed = JSON.parse(line);
        if (typeof callback === 'function') callback(parsed);
      } catch {
        // ignore malformed line
      }
    }
  });
  proc.on('error', () => {});

  return {
    stop: () => {
      try { proc.stdin.end(); } catch {}
      try { proc.kill('SIGTERM'); } catch {}
    }
  };
}

function applyCaptureExclusion(win, exclude) {
  try {
    if (win && typeof win.setContentProtection === 'function') {
      win.setContentProtection(Boolean(exclude));
    }
  } catch {
    // ignore
  }
}

function checkSystemAudioSupport() {
  const darwinMajor = parseInt(os.release().split('.')[0], 10) || 22;
  const supported = darwinMajor >= 23;
  return {
    supported,
    native: supported,
    nativeLoopbackSupported: supported,
    mode: supported ? 'sck' : 'blackhole',
    platform: 'darwin',
    darwinMajor
  };
}

module.exports = {
  resolveHelperPath,
  resolveTccAddonPath,
  loadTccAddon,
  getCapabilities,
  getDefaultSaveFolder,
  copyFileToClipboard,
  revealInFileManager,
  getHardwareEncoderCandidates,
  getEncoderArgs,
  checkPermissions,
  requestPermission,
  resetScreenPermission,
  openPermissionSettings,
  getWindowInfo,
  listWindows,
  startInputMonitor,
  getClickContext,
  applyCaptureExclusion,
  checkSystemAudioSupport
};
