const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const darwin = require('../../src/main/platform/darwin');

test('darwin: getDefaultSaveFolder points to ~/Movies/QuickCast', () => {
  assert.equal(darwin.getDefaultSaveFolder(), path.join(os.homedir(), 'Movies', 'QuickCast'));
});

test('darwin: hardware encoder candidates and encoder args', () => {
  assert.deepEqual(darwin.getHardwareEncoderCandidates(), ['h264_videotoolbox']);

  const vtArgs = darwin.getEncoderArgs('h264_videotoolbox', '20', { maxH: 720, fps: 60 });
  assert.ok(vtArgs.includes('h264_videotoolbox'));
  assert.equal(vtArgs[vtArgs.indexOf('-b:v') + 1], '3200k');
  assert.equal(vtArgs[vtArgs.indexOf('-r') + 1], '60');
  assert.ok(vtArgs.includes('-allow_sw'));
  assert.equal(vtArgs[vtArgs.indexOf('-tag:v') + 1], 'avc1');

  const swArgs = darwin.getEncoderArgs('libx264', '22', { maxH: 1080, fps: 30 });
  assert.ok(swArgs.includes('libx264'));
  assert.equal(swArgs[swArgs.indexOf('-crf') + 1], '22');
  assert.equal(swArgs[swArgs.indexOf('-r') + 1], '30');
});

test('darwin: revealInFileManager calls shell.showItemInFolder', () => {
  let revealed = null;
  const ok = darwin.revealInFileManager('/tmp/demo.mp4', {
    showItemInFolder(p) { revealed = p; }
  });
  assert.equal(ok, true);
  assert.equal(revealed, '/tmp/demo.mp4');
});

test('darwin: checkPermissions computes needsRelaunch when granted mid-session', async () => {
  const report = await darwin.checkPermissions({
    systemPreferences: {
      getMediaAccessStatus(kind) {
        return kind === 'microphone' ? 'denied' : 'granted';
      },
      isTrustedAccessibilityClient() {
        return true;
      }
    },
    desktopCapturer: {
      async getSources() {
        return [{ thumbnail: { isEmpty: () => true } }];
      }
    },
    checkScreenPreflight: async () => true,
    screenGrantedAtLaunch: false
  });

  assert.equal(report.screen.needsRelaunch, true);
  assert.equal(report.screen.granted, false);
  assert.equal(report.camera.granted, true);
  assert.equal(report.microphone.granted, false);
  assert.equal(report.accessibility.granted, true);
});

test('darwin: openPermissionSettings opens macOS Privacy deep links', async () => {
  let openedUrl = null;
  const res = await darwin.openPermissionSettings('accessibility', {
    shell: {
      async openExternal(url) { openedUrl = url; }
    }
  });
  assert.equal(res.ok, true);
  assert.ok(openedUrl.includes('Privacy_Accessibility'));
});

test('darwin: checkSystemAudioSupport returns darwinMajor and sck/blackhole mode', () => {
  const info = darwin.checkSystemAudioSupport();
  assert.equal(info.platform, 'darwin');
  assert.equal(typeof info.darwinMajor, 'number');
  assert.equal(info.mode, info.darwinMajor >= 23 ? 'sck' : 'blackhole');
  assert.equal(info.supported, info.darwinMajor >= 23);
});

test('darwin: requestPermission("screen") uses desktopCapturer.getSources in-process instead of spawning helper', async () => {
  let receivedOpts = null;
  const res = await darwin.requestPermission('screen', {
    desktopCapturer: {
      async getSources(opts) {
        receivedOpts = opts;
        return [{ id: 'screen:0', name: 'Display 1' }];
      }
    }
  });
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(receivedOpts, {
    types: ['screen', 'window'],
    thumbnailSize: { width: 160, height: 90 }
  });
});

test('darwin: checkPermissions derives preflightOk from systemPreferences without spawning helper', async () => {
  const report = await darwin.checkPermissions({
    systemPreferences: {
      getMediaAccessStatus(kind) {
        return kind === 'screen' ? 'granted' : 'not-determined';
      },
      isTrustedAccessibilityClient() {
        return false;
      }
    },
    desktopCapturer: {
      async getSources() {
        return [];
      }
    }
  });
  assert.equal(report.screen.preflightOk, true);
  assert.equal(report.screen.needsRelaunch, true);
  assert.equal(report.screen.granted, false);
});

test('darwin: getClickContext returns normalized context shape and falls back safely', async () => {
  const ctx = await darwin.getClickContext(100, 200, {
    runHelper: async () => ({
      appName: 'Google Chrome',
      windowTitle: 'Settings',
      ownerPid: 4321,
      elementLabel: 'Sign In',
      isPasswordField: false,
      fieldBounds: { x: 90, y: 180, width: 120, height: 32 }
    })
  });
  assert.equal(ctx.appName, 'Google Chrome');
  assert.equal(ctx.elementLabel, 'Sign In');
  assert.equal(ctx.isPasswordField, false);

  const fallback = await darwin.getClickContext(100, 200, {
    runHelper: async () => { throw new Error('timeout'); }
  });
  assert.equal(fallback.elementLabel, null);
  assert.equal(fallback.isPasswordField, false);
});

test('darwin: native quickcast-tcc.node addon resolves and exports in-process TCC APIs with clean install_name', (t) => {
  if (process.platform !== 'darwin') {
    t.skip('macOS native TCC addon test runs on darwin');
    return;
  }
  const addonPath = darwin.resolveTccAddonPath();
  assert.ok(addonPath, 'quickcast-tcc.node must resolve on macOS');
  const otoolOut = execFileSync('/usr/bin/otool', ['-L', addonPath], { encoding: 'utf8' });
  assert.match(otoolOut, /@loader_path\/quickcast-tcc\.node/, 'quickcast-tcc.node must use @loader_path install_name');
  const addon = darwin.loadTccAddon();
  assert.ok(addon, 'quickcast-tcc.node must load cleanly');
  assert.equal(typeof addon.preflightScreenCapture, 'function');
  assert.equal(typeof addon.requestScreenCapture, 'function');
  assert.equal(typeof addon.requestScreenCaptureAsync, 'function');
  assert.equal(typeof addon.preflightScreenCapture(), 'boolean');
});

test('darwin: requestPermission("screen") awaits async native TCC request before desktopCapturer.getSources', async () => {
  const order = [];
  const res = await darwin.requestPermission('screen', {
    requestScreenCapture: async () => {
      await new Promise((r) => setTimeout(r, 10));
      order.push('native-tcc');
      return false;
    },
    desktopCapturer: {
      async getSources(opts) {
        order.push(['desktopCapturer', opts.types]);
        return [{ id: 'screen:0', name: 'Display 1' }];
      }
    },
    settleMs: 0
  });
  assert.deepEqual(res, { ok: true });
  assert.equal(order[0], 'native-tcc');
  assert.deepEqual(order[1], ['desktopCapturer', ['screen', 'window']]);
});

test('darwin: resetScreenPermission runs tccutil reset ScreenCapture com.quickcast.mac and re-requests screen capture', async () => {
  const execCalls = [];
  let nativeCalled = false;
  let desktopCalled = false;
  const res = await darwin.resetScreenPermission({
    execFileImpl: (cmd, args, opts, cb) => {
      execCalls.push({ cmd, args, opts });
      cb(null, '', '');
    },
    requestScreenCapture: async () => {
      nativeCalled = true;
      return false;
    },
    desktopCapturer: {
      async getSources() {
        desktopCalled = true;
        return [];
      }
    },
    settleMs: 0
  });
  assert.deepEqual(res, { ok: true, reset: true });
  assert.equal(execCalls.length, 1);
  assert.equal(execCalls[0].cmd, '/usr/bin/tccutil');
  assert.deepEqual(execCalls[0].args, ['reset', 'ScreenCapture', 'com.quickcast.mac']);
  assert.equal(nativeCalled, true);
  assert.equal(desktopCalled, true);
});

test('darwin: getWindowInfo returns uncertain: true when helper fails or times out', async () => {
  const errInfo = await darwin.getWindowInfo(123, {
    runHelper: async () => {
      throw new Error('timeout');
    }
  });
  assert.equal(errInfo.exists, false);
  assert.equal(errInfo.uncertain, true);
});
