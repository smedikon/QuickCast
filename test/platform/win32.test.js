const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');

const win32 = require('../../src/main/platform/win32');

test('win32: getDefaultSaveFolder points to ~/Videos/QuickCast', () => {
  assert.equal(win32.getDefaultSaveFolder(), path.join(os.homedir(), 'Videos', 'QuickCast'));
});

test('win32: hardware encoder candidates and encoder args for nvenc, qsv, amf, libx264', () => {
  assert.deepEqual(win32.getHardwareEncoderCandidates(), ['h264_nvenc', 'h264_qsv', 'h264_amf']);

  const nvenc = win32.getEncoderArgs('h264_nvenc', '19', { fps: 60 });
  assert.ok(nvenc.includes('h264_nvenc'));
  assert.equal(nvenc[nvenc.indexOf('-preset') + 1], 'p4');
  assert.equal(nvenc[nvenc.indexOf('-cq') + 1], '19');
  assert.equal(nvenc[nvenc.indexOf('-r') + 1], '60');
  assert.equal(nvenc[nvenc.indexOf('-tag:v') + 1], 'avc1');

  const qsv = win32.getEncoderArgs('h264_qsv', '21', { fps: 30 });
  assert.ok(qsv.includes('h264_qsv'));
  assert.equal(qsv[qsv.indexOf('-global_quality') + 1], '21');

  const amf = win32.getEncoderArgs('h264_amf', '22', { fps: 30 });
  assert.ok(amf.includes('h264_amf'));
  assert.equal(amf[amf.indexOf('-qp_i') + 1], '22');
  assert.equal(amf[amf.indexOf('-qp_p') + 1], '22');

  const x264 = win32.getEncoderArgs('libx264', '20', { fps: 30 });
  assert.ok(x264.includes('libx264'));
  assert.equal(x264[x264.indexOf('-crf') + 1], '20');
});

test('win32: checkPermissions, requestPermission, openPermissionSettings, checkSystemAudioSupport', async () => {
  const perms = await win32.checkPermissions({});
  for (const k of ['screen', 'camera', 'microphone', 'accessibility']) {
    assert.deepEqual(perms[k], { status: 'granted', granted: true, needsRelaunch: false });
  }
  assert.deepEqual(await win32.requestPermission('screen', {}), { ok: true });
  assert.deepEqual(await win32.resetScreenPermission({}), { ok: true, reset: false });
  assert.deepEqual(await win32.openPermissionSettings('screen', {}), { ok: true });

  const audio = win32.checkSystemAudioSupport();
  assert.deepEqual(audio, {
    supported: true,
    native: true,
    nativeLoopbackSupported: true,
    mode: 'wasapi',
    platform: 'win32'
  });
});

test('win32: getWindowInfo checks desktopCapturer window sources when provided', async () => {
  const found = await win32.getWindowInfo('window:123:0', {
    desktopCapturer: {
      async getSources() {
        return [{ id: 'window:123:0', name: 'Notepad' }];
      }
    }
  });
  assert.deepEqual(found, { exists: true, title: 'Notepad' });

  const missing = await win32.getWindowInfo('window:999:0', {});
  assert.equal(missing.exists, false);
});

test('win32: getWindowInfo matches the HWND whether given as number, string, or source id (recorder passes a number)', async () => {
  let requested = null;
  const desktopCapturer = {
    async getSources(opts) {
      requested = opts;
      return [{ id: 'window:123:0', name: 'Notepad' }];
    }
  };
  for (const id of [123, '123', 'window:123:0']) {
    const info = await win32.getWindowInfo(id, { desktopCapturer });
    assert.equal(info.exists, true, `id ${JSON.stringify(id)} must resolve`);
    assert.equal(info.title, 'Notepad');
  }
  assert.deepEqual(requested.thumbnailSize, { width: 0, height: 0 }, 'liveness probe must not render thumbnails');
});

test('win32: getWindowInfo miss is uncertain (enumeration hides minimized or hung windows)', async () => {
  const info = await win32.getWindowInfo(456, {
    desktopCapturer: { async getSources() { return [{ id: 'window:123:0', name: 'Notepad' }]; } }
  });
  assert.equal(info.exists, false);
  assert.equal(info.uncertain, true);

  const errInfo = await win32.getWindowInfo(456, {
    desktopCapturer: { async getSources() { throw new Error('enumeration failed'); } }
  });
  assert.equal(errInfo.exists, false);
  assert.equal(errInfo.uncertain, true);
});

test('win32: copyFileToClipboard falls back to FileNameW buffer when PowerShell fails', async () => {
  let writtenFormat = null;
  let writtenBuf = null;
  const mockClipboard = {
    writeBuffer(fmt, buf) {
      writtenFormat = fmt;
      writtenBuf = buf;
    }
  };
  await win32.copyFileToClipboard('C:\\Videos\\demo.mp4', mockClipboard, {
    runPowershell: async () => { throw new Error('ps unavailable'); }
  });
  assert.equal(writtenFormat, 'FileNameW');
  assert.equal(writtenBuf.toString('ucs2'), 'C:\\Videos\\demo.mp4\0');
});

test('win32: C# InputOverlayHelper normalizes key combos, includes screen x/y coords, and never logs plain text', () => {
  assert.ok(win32.CSHARP_HELPER_SOURCE.includes('pt.X'));
  assert.ok(win32.CSHARP_HELPER_SOURCE.includes('pt.Y'));
  assert.ok(win32.CSHARP_HELPER_SOURCE.includes('if (ctrl || alt || win || isSpecial)'));

  const click = win32.normalizeWin32InputEvent({ type: 'click', button: 'left', x: 400, y: 300, nx: 0.5, ny: 0.5 });
  assert.deepEqual(click, { type: 'click', button: 'left', x: 400, y: 300, nx: 0.5, ny: 0.5 });

  const key = win32.normalizeWin32InputEvent({ type: 'key', combo: 'Ctrl+Shift+R' });
  assert.deepEqual(key, { type: 'key', label: 'Ctrl+Shift+R' });
});

test('win32: openPermissionSettings opens ms-settings privacy URLs for camera and microphone', async () => {
  const opened = [];
  const mockShell = {
    async openExternal(url) {
      opened.push(url);
    }
  };
  assert.deepEqual(await win32.openPermissionSettings('camera', { shell: mockShell }), { ok: true });
  assert.deepEqual(await win32.openPermissionSettings('microphone', { shell: mockShell }), { ok: true });
  assert.deepEqual(await win32.openPermissionSettings('screen', { shell: mockShell }), { ok: true });
  assert.deepEqual(await win32.openPermissionSettings('camera', {}), { ok: true });
  assert.deepEqual(opened, ['ms-settings:privacy-webcam', 'ms-settings:privacy-microphone']);
});

test('win32: getWindowInfo converts DWM physical bounds to logical DIPs and surfaces minimized/destroyed states', async () => {
  const info = await win32.getWindowInfo('window:4242:0', {
    runWindowInfoHelper: async (hwnd) => {
      assert.equal(hwnd, '4242');
      return {
        exists: true,
        uncertain: false,
        isMinimized: false,
        isOnScreen: true,
        physX: -2880,
        physY: 150,
        physWidth: 1500,
        physHeight: 900,
        title: 'Editor Window'
      };
    },
    screen: {
      screenToDipRect: (_, r) => ({
        x: Math.round(r.x / 1.5),
        y: Math.round(r.y / 1.5),
        width: Math.round(r.width / 1.5),
        height: Math.round(r.height / 1.5)
      })
    }
  });
  assert.deepEqual(info, {
    exists: true,
    uncertain: false,
    isMinimized: false,
    isOnScreen: true,
    x: -1920,
    y: 100,
    width: 1000,
    height: 600,
    title: 'Editor Window'
  });

  const destroyed = await win32.getWindowInfo(4242, {
    runWindowInfoHelper: async () => ({ exists: false, uncertain: false })
  });
  assert.deepEqual(destroyed, { exists: false, uncertain: false });

  const fallback = await win32.getWindowInfo(4242, {
    runWindowInfoHelper: async () => {
      throw new Error('csc.exe blocked');
    },
    desktopCapturer: {
      async getSources() {
        return [{ id: 'window:4242:0', name: 'Fallback Window' }];
      }
    }
  });
  assert.deepEqual(fallback, { exists: true, title: 'Fallback Window' });
});

test('win32: C# helper supports --dpi-aware=1, --click-context, and UIA password detection, and getClickContext converts DIPs', async () => {
  assert.ok(win32.CSHARP_HELPER_SOURCE.includes('--dpi-aware=1'));
  assert.ok(win32.CSHARP_HELPER_SOURCE.includes('--click-context'));
  assert.ok(win32.CSHARP_HELPER_SOURCE.includes('HAS_UIA'));

  const ctx = await win32.getClickContext(300, 450, {
    runClickContextHelper: async () => ({
      appName: 'msedge',
      windowTitle: 'Login',
      ownerPid: 555,
      elementLabel: 'Password',
      isPasswordField: true,
      fieldBounds: { physX: 150, physY: 300, physWidth: 300, physHeight: 45 }
    }),
    screen: {
      screenToDipRect: (_, r) => ({
        x: Math.round(r.x / 1.5),
        y: Math.round(r.y / 1.5),
        width: Math.round(r.width / 1.5),
        height: Math.round(r.height / 1.5)
      })
    }
  });
  assert.equal(ctx.appName, 'msedge');
  assert.equal(ctx.isPasswordField, true);
  assert.deepEqual(ctx.fieldBounds, { x: 100, y: 200, width: 200, height: 30 });
  assert.match(win32.CSHARP_HELPER_SOURCE, /WindowFromPoint\(new POINT \{ X = x, Y = y \}\)/);
  assert.match(win32.CSHARP_HELPER_SOURCE, /GetAncestor\(target, GA_ROOT\)/);
});

test('Fix 3 regression (A-GEOM-1, A-GEOM-2): win32.convertPhysicalRectToDip routes mixed-DPI layouts through region-geometry and exposes shadowInsets', async () => {
  const displays = [
    { id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: '2', isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1.5 }
  ];
  const dip = win32.convertPhysicalRectToDip(
    { physX: 2070, physY: 150, physWidth: 1200, physHeight: 900 },
    { displays }
  );
  assert.deepEqual(dip, { x: 2020, y: 100, width: 800, height: 600 });

  const info = await win32.getWindowInfo('window:8888:0', {
    displays,
    runWindowInfoHelper: async () => ({
      exists: true,
      uncertain: false,
      isMinimized: false,
      isOnScreen: true,
      physX: 2070,
      physY: 150,
      physWidth: 1200,
      physHeight: 900,
      outerPhysX: 2059,
      outerPhysY: 150,
      outerPhysWidth: 1222,
      outerPhysHeight: 911,
      ownerPid: 4321,
      ownerName: 'Microsoft Edge',
      processName: 'msedge',
      title: 'Docs'
    })
  });
  assert.equal(info.x, 2020);
  assert.equal(info.y, 100);
  assert.equal(info.width, 800);
  assert.equal(info.height, 600);
  assert.equal(info.ownerName, 'Microsoft Edge');
  assert.equal(info.ownerPid, 4321);
  assert.deepEqual(info.shadowInsets, { left: 11, top: 0, right: 11, bottom: 11 });
  assert.deepEqual(info.physBounds, { x: 2070, y: 150, width: 1200, height: 900 });
  assert.deepEqual(info.outerPhysBounds, { x: 2059, y: 150, width: 1222, height: 911 });
});

test('Review regression (B4): Win32 C# helper forces BOM-free UTF-8 stdout encoding for non-ASCII window titles', () => {
  assert.match(
    win32.CSHARP_HELPER_SOURCE,
    /static void Main\(string\[\] args\)\s*\{\s*try\s*\{\s*Console\.OutputEncoding\s*=\s*new UTF8Encoding\(false\);/,
    'Win32 C# helper Main() must set Console.OutputEncoding = new UTF8Encoding(false)'
  );
});
