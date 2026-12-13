'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile, execFileSync } = require('child_process');

const CSHARP_HELPER_SOURCE = `
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace QuickCastInputHelper {
    class Program {
        [StructLayout(LayoutKind.Sequential)]
        public struct POINT {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct RECT {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [DllImport("user32.dll")]
        static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        static extern bool GetCursorPos(out POINT lpPoint);

        [DllImport("user32.dll")]
        static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        static extern bool IsWindow(IntPtr hWnd);

        [DllImport("dwmapi.dll")]
        static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;

        static string GetKeyLabel(int vk) {
            if (vk >= 0x41 && vk <= 0x5A) return ((char)vk).ToString();
            if (vk >= 0x30 && vk <= 0x39) return ((char)vk).ToString();
            if (vk >= 0x70 && vk <= 0x7B) return "F" + (vk - 0x6F);
            switch (vk) {
                case 0x08: return "Backspace";
                case 0x09: return "Tab";
                case 0x0D: return "Enter";
                case 0x1B: return "Esc";
                case 0x20: return "Space";
                case 0x21: return "PgUp";
                case 0x22: return "PgDn";
                case 0x23: return "End";
                case 0x24: return "Home";
                case 0x25: return "Left";
                case 0x26: return "Up";
                case 0x27: return "Right";
                case 0x28: return "Down";
                case 0x2D: return "Insert";
                case 0x2E: return "Delete";
                case 0xBA: return ";";
                case 0xBB: return "=";
                case 0xBC: return ",";
                case 0xBD: return "-";
                case 0xBE: return ".";
                case 0xBF: return "/";
                case 0xC0: return "\`";
                case 0xDB: return "[";
                case 0xDC: return "\\\\";
                case 0xDD: return "]";
                default: return null;
            }
        }

        static bool IsDown(int vk) {
            return (GetAsyncKeyState(vk) & 0x8000) != 0;
        }

        static void Main(string[] args) {
            bool trackClicks = true;
            bool trackKeys = false;
            IntPtr targetHwnd = IntPtr.Zero;

            for (int i = 0; i < args.Length; i++) {
                if (args[i] == "--clicks=0") trackClicks = false;
                if (args[i] == "--keys=1") trackKeys = true;
                if (args[i] == "--hwnd" && i + 1 < args.Length) {
                    long val = 0;
                    if (long.TryParse(args[i + 1], out val)) {
                        targetHwnd = new IntPtr(val);
                    }
                }
            }

            bool prevLeft = false;
            bool prevRight = false;
            bool[] prevKeys = new bool[256];

            while (true) {
                if (trackClicks) {
                    bool curLeft = IsDown(0x01);
                    bool curRight = IsDown(0x02);
                    if ((curLeft && !prevLeft) || (curRight && !prevRight)) {
                        POINT pt;
                        if (GetCursorPos(out pt)) {
                            string btn = (curLeft && !prevLeft) ? "left" : "right";
                            if (targetHwnd != IntPtr.Zero && IsWindow(targetHwnd)) {
                                RECT r;
                                if (DwmGetWindowAttribute(targetHwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT))) != 0) {
                                    GetWindowRect(targetHwnd, out r);
                                }
                                int w = Math.Max(1, r.Right - r.Left);
                                int h = Math.Max(1, r.Bottom - r.Top);
                                double nx = (double)(pt.X - r.Left) / w;
                                double ny = (double)(pt.Y - r.Top) / h;
                                Console.WriteLine(string.Format("{{\\"type\\":\\"click\\",\\"button\\":\\"{0}\\",\\"x\\":{1},\\"y\\":{2},\\"nx\\":{3:F4},\\"ny\\":{4:F4}}}", btn, pt.X, pt.Y, nx, ny));
                            } else {
                                Console.WriteLine(string.Format("{{\\"type\\":\\"click\\",\\"button\\":\\"{0}\\",\\"x\\":{1},\\"y\\":{2}}}", btn, pt.X, pt.Y));
                            }
                            Console.Out.Flush();
                        }
                    }
                    prevLeft = curLeft;
                    prevRight = curRight;
                }

                if (trackKeys) {
                    bool ctrl = IsDown(0x11) || IsDown(0xA2) || IsDown(0xA3);
                    bool alt = IsDown(0x12) || IsDown(0xA4) || IsDown(0xA5);
                    bool shift = IsDown(0x10) || IsDown(0xA0) || IsDown(0xA1);
                    bool win = IsDown(0x5B) || IsDown(0x5C);

                    for (int vk = 0x08; vk <= 0xDD; vk++) {
                        if (vk == 0x10 || vk == 0x11 || vk == 0x12 || vk == 0x5B || vk == 0x5C || (vk >= 0xA0 && vk <= 0xA5)) {
                            continue;
                        }
                        bool down = IsDown(vk);
                        if (down && !prevKeys[vk]) {
                            string lbl = GetKeyLabel(vk);
                            if (lbl != null) {
                                bool isSpecial = vk < 0x30 || (vk >= 0x70 && vk <= 0x7B);
                                if (ctrl || alt || win || isSpecial) {
                                    StringBuilder sb = new StringBuilder();
                                    if (ctrl) sb.Append("Ctrl+");
                                    if (alt) sb.Append("Alt+");
                                    if (shift && (ctrl || alt || win || isSpecial)) sb.Append("Shift+");
                                    if (win) sb.Append("Win+");
                                    sb.Append(lbl);
                                    Console.WriteLine("{\\"type\\":\\"key\\",\\"combo\\":\\"" + sb.ToString() + "\\"}");
                                    Console.Out.Flush();
                                }
                            }
                        }
                        prevKeys[vk] = down;
                    }
                }

                Thread.Sleep(16);
            }
        }
    }
}
`;

const SOURCE_HASH = crypto.createHash('sha256').update(CSHARP_HELPER_SOURCE).digest('hex').slice(0, 16);

function isStampCurrent(binDir) {
  try {
    const stampPath = path.join(binDir, 'qc-input-helper.sha256');
    if (!fs.existsSync(stampPath)) return false;
    return fs.readFileSync(stampPath, 'utf8').trim() === SOURCE_HASH;
  } catch {
    return false;
  }
}

function findDotNetCompiler() {
  const candidates = [
    'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
    'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function normalizeWin32InputEvent(evt) {
  if (!evt || typeof evt !== 'object') return evt;
  if (evt.type === 'key') {
    return { type: 'key', label: evt.label || evt.combo || '' };
  }
  return evt;
}

function getCapabilities() {
  return {
    platform: 'win32',
    needsPermissionsFlow: false,
    hasMenuBarToggle: false,
    modSymbol: 'Ctrl+',
    modLabel: 'Ctrl',
    fileManagerLabel: 'Open folder',
    hardwareEncoderLabel: 'Auto (GPU if available)',
    systemAudioHint: 'Uses native Windows WASAPI loopback audio (no extra drivers needed).'
  };
}

function getDefaultSaveFolder() {
  return path.join(os.homedir(), 'Videos', 'QuickCast');
}

function defaultRunPowershell(filePath) {
  return new Promise((resolve, reject) => {
    const escaped = String(filePath).replace(/'/g, "''");
    const psCmd = `Add-Type -AssemblyName System.Windows.Forms; $sc = New-Object System.Collections.Specialized.StringCollection; $sc.Add('${escaped}'); [System.Windows.Forms.Clipboard]::SetFileDropList($sc)`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-Command', psCmd],
      { windowsHide: true, timeout: 5000 },
      (err) => {
        if (err) reject(err);
        else resolve({ ok: true });
      }
    );
  });
}

async function copyFileToClipboard(filePath, clipboard, opts = {}) {
  const runPs = typeof opts.runPowershell === 'function' ? opts.runPowershell : defaultRunPowershell;
  try {
    await runPs(filePath);
    return { ok: true, method: 'powershell' };
  } catch {
    if (clipboard && typeof clipboard.writeBuffer === 'function') {
      clipboard.writeBuffer('FileNameW', Buffer.from(`${filePath}\0`, 'ucs2'));
      return { ok: true, method: 'FileNameW' };
    }
    return { ok: false };
  }
}

function revealInFileManager(filePath, shell) {
  if (shell && typeof shell.showItemInFolder === 'function') {
    shell.showItemInFolder(filePath);
  }
  return true;
}

function getHardwareEncoderCandidates() {
  return ['h264_nvenc', 'h264_qsv', 'h264_amf'];
}

function getEncoderArgs(encoderName, crf = '20', opts = {}) {
  const targetFps = Number(opts.fps) === 60 ? '60' : '30';
  const q = String(crf || '20');
  if (encoderName === 'h264_nvenc') {
    return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', q, '-pix_fmt', 'yuv420p', '-r', targetFps, '-tag:v', 'avc1'];
  }
  if (encoderName === 'h264_qsv') {
    return ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', q, '-pix_fmt', 'yuv420p', '-r', targetFps, '-tag:v', 'avc1'];
  }
  if (encoderName === 'h264_amf') {
    return ['-c:v', 'h264_amf', '-quality', 'speed', '-qp_i', q, '-qp_p', q, '-pix_fmt', 'yuv420p', '-r', targetFps, '-tag:v', 'avc1'];
  }
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', q, '-pix_fmt', 'yuv420p', '-r', targetFps, '-tag:v', 'avc1'];
}

async function checkPermissions() {
  const granted = { status: 'granted', granted: true, needsRelaunch: false };
  return {
    screen: { ...granted },
    camera: { ...granted },
    microphone: { ...granted },
    accessibility: { ...granted }
  };
}

async function requestPermission() {
  return { ok: true };
}

async function resetScreenPermission() {
  return { ok: true, reset: false };
}

const WIN32_PERMISSION_SETTINGS_URLS = {
  camera: 'ms-settings:privacy-webcam',
  microphone: 'ms-settings:privacy-microphone'
};

async function openPermissionSettings(kind, ctx = {}) {
  const url = WIN32_PERMISSION_SETTINGS_URLS[kind];
  if (url && ctx.shell && typeof ctx.shell.openExternal === 'function') {
    await ctx.shell.openExternal(url);
  }
  return { ok: true };
}

/** Extract canonical numeric HWND string from a number, numeric string, or 'window:<hwnd>:<idx>' id. */
function extractWindowHandle(val) {
  if (val === null || val === undefined) return '';
  const raw = String(val).trim();
  if (!raw) return '';
  if (raw.startsWith('window:')) {
    const part = raw.split(':')[1] || '';
    return /^\d+$/.test(part) ? part : '';
  }
  return /^\d+$/.test(raw) ? raw : '';
}

async function getWindowInfo(sourceId, ctx = {}) {
  const rawId = sourceId === null || sourceId === undefined ? '' : String(sourceId).trim();
  const targetHandle = extractWindowHandle(sourceId);
  if (!rawId && !targetHandle) {
    return { exists: false, uncertain: true };
  }
  if (ctx.desktopCapturer && typeof ctx.desktopCapturer.getSources === 'function') {
    try {
      const sources = await ctx.desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: { width: 0, height: 0 }
      });
      const match = Array.isArray(sources)
        ? sources.find(
            (s) => s && (s.id === rawId || (targetHandle && extractWindowHandle(s.id) === targetHandle))
          )
        : null;
      if (match) {
        return { exists: true, title: match.name };
      }
    } catch {
      return { exists: false, uncertain: true };
    }
  }
  // Chromium window enumeration omits minimized/occluded/hung windows, so a miss is not authoritative.
  return { exists: false, uncertain: true };
}

function ensureInputHelperCompiled(userDataDir) {
  if (process.platform !== 'win32') return { ok: false, reason: 'non-windows' };
  const binDir = path.join(userDataDir, 'bin');
  const exePath = path.join(binDir, 'qc-input-helper.exe');
  if (fs.existsSync(exePath) && isStampCurrent(binDir)) {
    return { ok: true, exePath };
  }
  const csc = findDotNetCompiler();
  if (!csc) {
    return { ok: false, reason: '.NET Framework compiler (csc.exe) was not found.' };
  }
  try {
    fs.mkdirSync(binDir, { recursive: true });
    const srcPath = path.join(binDir, 'qc-input-helper.cs');
    fs.writeFileSync(srcPath, CSHARP_HELPER_SOURCE, 'utf8');
    execFileSync(csc, ['/nologo', '/optimize+', `/out:${exePath}`, '/r:System.dll', srcPath], {
      windowsHide: true,
      timeout: 15000
    });
    if (fs.existsSync(exePath)) {
      fs.writeFileSync(path.join(binDir, 'qc-input-helper.sha256'), SOURCE_HASH, 'utf8');
      return { ok: true, exePath };
    }
    return { ok: false, reason: 'Failed to compile input overlay helper.' };
  } catch {
    return { ok: false, reason: 'Input overlay helper could not be compiled or was blocked.' };
  }
}

function startInputMonitor(opts = {}, onEvent = null) {
  let options = opts || {};
  let callback = onEvent;
  if (typeof opts === 'function') {
    callback = opts;
    options = {};
  }
  if (process.platform !== 'win32') {
    return { stop: () => {} };
  }
  const userDataDir = options.userDataDir || os.tmpdir();
  const clickHighlight = options.clickHighlight !== false;
  const keystrokeOverlay = Boolean(options.keystrokeOverlay);
  if (!clickHighlight && !keystrokeOverlay) {
    return { stop: () => {} };
  }

  const compiled = ensureInputHelperCompiled(userDataDir);
  if (!compiled.ok) {
    return { stop: () => {} };
  }

  const args = [
    `--clicks=${clickHighlight ? '1' : '0'}`,
    `--keys=${keystrokeOverlay ? '1' : '0'}`
  ];
  if (options.hwnd) {
    args.push('--hwnd', String(options.hwnd));
  }

  let proc = null;
  try {
    proc = spawn(compiled.exePath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
  } catch {
    return { stop: () => {} };
  }

  let buf = '';
  proc.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try {
        const evt = normalizeWin32InputEvent(JSON.parse(line));
        if (typeof callback === 'function') callback(evt);
      } catch {
        // ignore malformed line
      }
    }
  });
  proc.on('error', () => {});

  return {
    stop: () => {
      if (proc) {
        try { proc.kill(); } catch {}
        proc = null;
      }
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
  return {
    supported: true,
    native: true,
    nativeLoopbackSupported: true,
    mode: 'wasapi',
    platform: 'win32'
  };
}

module.exports = {
  CSHARP_HELPER_SOURCE,
  normalizeWin32InputEvent,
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
  startInputMonitor,
  applyCaptureExclusion,
  checkSystemAudioSupport
};
