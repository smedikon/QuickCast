'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile, execFileSync } = require('child_process');

const CSHARP_HELPER_SOURCE = `
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
#if HAS_UIA
using System.Windows;
using System.Windows.Automation;
#endif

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

        [DllImport("user32.dll")]
        static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        static extern IntPtr SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("dwmapi.dll")]
        static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        static extern IntPtr WindowFromPoint(POINT Point);

        [DllImport("user32.dll")]
        static extern IntPtr GetAncestor(IntPtr hwnd, uint gaFlags);

        const uint GA_ROOT = 2;

        [DllImport("user32.dll")]
        static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);

        const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        const int GWL_STYLE = -16;
        const int ES_PASSWORD = 0x0020;
        const uint EM_GETPASSWORDCHAR = 0x00D2;
        const uint SMTO_ABORTIFHUNG = 0x0002;

        static void EnablePerMonitorDpi() {
            try {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (IntPtr)(-4)
                if (SetProcessDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero) {
                    SetProcessDPIAware();
                }
            } catch {
                try { SetProcessDPIAware(); } catch {}
            }
        }

        static string EscapeJson(string s) {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"").Replace("\\r", " ").Replace("\\n", " ");
        }

        static void PrintWindowInfo(IntPtr hwnd) {
            EnablePerMonitorDpi();
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) {
                Console.WriteLine("{\\"exists\\":false,\\"uncertain\\":false}");
                return;
            }
            bool minimized = IsIconic(hwnd);
            bool visible = IsWindowVisible(hwnd) && !minimized;
            RECT r;
            if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT))) != 0) {
                GetWindowRect(hwnd, out r);
            }
            int w = Math.Max(0, r.Right - r.Left);
            int h = Math.Max(0, r.Bottom - r.Top);
            StringBuilder sb = new StringBuilder(512);
            GetWindowText(hwnd, sb, sb.Capacity);
            string title = EscapeJson(sb.ToString());
            Console.WriteLine(string.Format(
                "{{\\"exists\\":true,\\"uncertain\\":false,\\"isMinimized\\":{0},\\"isOnScreen\\":{1},\\"physX\\":{2},\\"physY\\":{3},\\"physWidth\\":{4},\\"physHeight\\":{5},\\"title\\":\\"{6}\\"}}",
                minimized ? "true" : "false",
                visible ? "true" : "false",
                r.Left,
                r.Top,
                w,
                h,
                title
            ));
        }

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

        static void PrintClickContext(int x, int y) {
            EnablePerMonitorDpi();
            IntPtr target = WindowFromPoint(new POINT { X = x, Y = y });
            if (target != IntPtr.Zero) {
                IntPtr root = GetAncestor(target, GA_ROOT);
                if (root != IntPtr.Zero) target = root;
            }
            if (target == IntPtr.Zero) target = GetForegroundWindow();
            uint pid = 0;
            if (target != IntPtr.Zero) GetWindowThreadProcessId(target, out pid);
            string appName = "";
            if (pid > 0) {
                try { appName = Process.GetProcessById((int)pid).ProcessName; } catch {}
            }
            StringBuilder winSb = new StringBuilder(512);
            if (target != IntPtr.Zero) GetWindowText(target, winSb, winSb.Capacity);
            string winTitle = winSb.ToString();

            string elementLabel = null;
            bool isPassword = false;
            string boundsJson = "null";

#if HAS_UIA
            try {
                AutomationElement el = AutomationElement.FromPoint(new System.Windows.Point(x, y));
                if (el != null) {
                    try { isPassword = el.Current.IsPassword; } catch {}
                    try {
                        string nm = el.Current.Name;
                        if (!string.IsNullOrWhiteSpace(nm)) elementLabel = nm.Trim();
                    } catch {}
                    try {
                        System.Windows.Rect br = el.Current.BoundingRectangle;
                        if (!br.IsEmpty && br.Width > 1 && br.Height > 1) {
                            boundsJson = string.Format("{{\\"physX\\":{0},\\"physY\\":{1},\\"physWidth\\":{2},\\"physHeight\\":{3}}}",
                                (int)Math.Round(br.Left), (int)Math.Round(br.Top), (int)Math.Round(br.Width), (int)Math.Round(br.Height));
                        }
                    } catch {}
                }
            } catch {}
#endif

            if (!isPassword) {
                try {
                    POINT pt = new POINT { X = x, Y = y };
                    IntPtr hw = WindowFromPoint(pt);
                    if (hw != IntPtr.Zero) {
                        int style = GetWindowLong(hw, GWL_STYLE);
                        if ((style & ES_PASSWORD) != 0) isPassword = true;
                        if (!isPassword) {
                            IntPtr res;
                            if (SendMessageTimeout(hw, EM_GETPASSWORDCHAR, IntPtr.Zero, IntPtr.Zero, SMTO_ABORTIFHUNG, 150, out res) != IntPtr.Zero && res != IntPtr.Zero) {
                                isPassword = true;
                            }
                        }
                        if (boundsJson == "null") {
                            RECT r;
                            if (GetWindowRect(hw, out r) && (r.Right - r.Left) > 1 && (r.Bottom - r.Top) > 1) {
                                boundsJson = string.Format("{{\\"physX\\":{0},\\"physY\\":{1},\\"physWidth\\":{2},\\"physHeight\\":{3}}}",
                                    r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top);
                            }
                        }
                    }
                } catch {}
            }

            string lblJson = elementLabel == null ? "null" : ("\\"" + EscapeJson(elementLabel.Length > 120 ? elementLabel.Substring(0, 120) : elementLabel) + "\\"");
            Console.WriteLine(string.Format(
                "{{\\"appName\\":\\"{0}\\",\\"windowTitle\\":\\"{1}\\",\\"ownerPid\\":{2},\\"elementLabel\\":{3},\\"isPasswordField\\":{4},\\"fieldBounds\\":{5}}}",
                EscapeJson(appName), EscapeJson(winTitle), pid, lblJson, isPassword ? "true" : "false", boundsJson
            ));
        }

        static void Main(string[] args) {
            bool trackClicks = true;
            bool trackKeys = false;
            bool dpiAware = false;
            IntPtr targetHwnd = IntPtr.Zero;
            IntPtr windowInfoHwnd = IntPtr.Zero;

            for (int i = 0; i < args.Length; i++) {
                if (args[i] == "--window-info" && i + 1 < args.Length) {
                    long val = 0;
                    if (long.TryParse(args[i + 1], out val)) {
                        windowInfoHwnd = new IntPtr(val);
                    }
                    PrintWindowInfo(windowInfoHwnd);
                    return;
                }
                if (args[i] == "--click-context" && i + 2 < args.Length) {
                    int cx = 0, cy = 0;
                    int.TryParse(args[i + 1], out cx);
                    int.TryParse(args[i + 2], out cy);
                    PrintClickContext(cx, cy);
                    return;
                }
                if (args[i] == "--dpi-aware=1") dpiAware = true;
                if (args[i] == "--clicks=0") trackClicks = false;
                if (args[i] == "--keys=1") trackKeys = true;
                if (args[i] == "--hwnd" && i + 1 < args.Length) {
                    long val = 0;
                    if (long.TryParse(args[i + 1], out val)) {
                        targetHwnd = new IntPtr(val);
                    }
                }
            }
            if (dpiAware) EnablePerMonitorDpi();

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

function convertPhysicalRectToDip(physRect, ctx = {}) {
  if (!physRect || !Number.isFinite(Number(physRect.physWidth)) || !Number.isFinite(Number(physRect.physHeight))) {
    return null;
  }
  const rect = {
    x: Math.round(Number(physRect.physX) || 0),
    y: Math.round(Number(physRect.physY) || 0),
    width: Math.max(0, Math.round(Number(physRect.physWidth) || 0)),
    height: Math.max(0, Math.round(Number(physRect.physHeight) || 0))
  };
  if (ctx.screen && typeof ctx.screen.screenToDipRect === 'function') {
    try {
      const dip = ctx.screen.screenToDipRect(null, rect);
      if (dip && Number.isFinite(dip.width) && Number.isFinite(dip.height)) {
        return {
          x: Math.round(dip.x),
          y: Math.round(dip.y),
          width: Math.round(dip.width),
          height: Math.round(dip.height)
        };
      }
    } catch {
      // fall back below
    }
  }
  let sf = 1;
  if (ctx.screen && typeof ctx.screen.getDisplayNearestPoint === 'function') {
    try {
      const d = ctx.screen.getDisplayNearestPoint({ x: rect.x, y: rect.y });
      if (d && Number.isFinite(d.scaleFactor) && d.scaleFactor > 0) {
        sf = d.scaleFactor;
      }
    } catch {
      // ignore
    }
  }
  return {
    x: Math.round(rect.x / sf),
    y: Math.round(rect.y / sf),
    width: Math.round(rect.width / sf),
    height: Math.round(rect.height / sf)
  };
}

function runWindowInfoHelperExec(hwndStr, userDataDir) {
  return new Promise((resolve, reject) => {
    const compiled = ensureInputHelperCompiled(userDataDir);
    if (!compiled.ok) {
      return reject(new Error(compiled.reason || 'helper unavailable'));
    }
    execFile(compiled.exePath, ['--window-info', String(hwndStr)], { windowsHide: true, timeout: 1500 }, (err, stdout) => {
      if (err) return reject(err);
      try {
        resolve(JSON.parse(String(stdout || '').trim() || '{}'));
      } catch {
        reject(new Error('invalid helper JSON'));
      }
    });
  });
}

async function getWindowInfo(sourceId, ctx = {}) {
  const rawId = sourceId === null || sourceId === undefined ? '' : String(sourceId).trim();
  const targetHandle = extractWindowHandle(sourceId);
  if (!rawId && !targetHandle) {
    return { exists: false, uncertain: true };
  }

  const shouldUseHelper =
    targetHandle &&
    (typeof ctx.runWindowInfoHelper === 'function' || (process.platform === 'win32' && ctx.userDataDir));

  if (shouldUseHelper) {
    try {
      const rawInfo = typeof ctx.runWindowInfoHelper === 'function'
        ? await ctx.runWindowInfoHelper(targetHandle)
        : await runWindowInfoHelperExec(targetHandle, ctx.userDataDir);
      if (rawInfo && rawInfo.exists === false) {
        return { exists: false, uncertain: Boolean(rawInfo.uncertain) };
      }
      if (rawInfo && rawInfo.exists === true) {
        const dip = convertPhysicalRectToDip(rawInfo, ctx);
        return {
          exists: true,
          uncertain: false,
          isMinimized: Boolean(rawInfo.isMinimized),
          isOnScreen: rawInfo.isOnScreen !== false && !rawInfo.isMinimized,
          ...(dip || {}),
          title: rawInfo.title || ''
        };
      }
    } catch {
      // Fall back to desktopCapturer below
    }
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

const failedCompileCache = new Map();

function ensureInputHelperCompiled(userDataDir) {
  if (process.platform !== 'win32') return { ok: false, reason: 'non-windows' };
  const binDir = path.join(userDataDir, 'bin');
  const exePath = path.join(binDir, 'qc-input-helper.exe');
  if (fs.existsSync(exePath) && isStampCurrent(binDir)) {
    return { ok: true, exePath };
  }
  const cachedFail = failedCompileCache.get(binDir);
  if (cachedFail && cachedFail.hash === SOURCE_HASH) {
    return cachedFail.result;
  }
  const csc = findDotNetCompiler();
  if (!csc) {
    const res = { ok: false, reason: '.NET Framework compiler (csc.exe) was not found.' };
    failedCompileCache.set(binDir, { hash: SOURCE_HASH, result: res });
    return res;
  }
  try {
    fs.mkdirSync(binDir, { recursive: true });
    const srcPath = path.join(binDir, 'qc-input-helper.cs');
    fs.writeFileSync(srcPath, CSHARP_HELPER_SOURCE, 'utf8');
    const cscArgs = ['/nologo', '/optimize+', `/out:${exePath}`, '/r:System.dll'];
    const wpfDir = path.join(path.dirname(csc), 'WPF');
    const uiaClient = path.join(wpfDir, 'UIAutomationClient.dll');
    const uiaTypes = path.join(wpfDir, 'UIAutomationTypes.dll');
    const winBase = path.join(wpfDir, 'WindowsBase.dll');
    if (fs.existsSync(uiaClient) && fs.existsSync(uiaTypes) && fs.existsSync(winBase)) {
      cscArgs.push('/d:HAS_UIA', `/r:${uiaClient}`, `/r:${uiaTypes}`, `/r:${winBase}`);
    }
    cscArgs.push(srcPath);
    execFileSync(csc, cscArgs, {
      windowsHide: true,
      timeout: 15000
    });
    if (fs.existsSync(exePath)) {
      fs.writeFileSync(path.join(binDir, 'qc-input-helper.sha256'), SOURCE_HASH, 'utf8');
      failedCompileCache.delete(binDir);
      return { ok: true, exePath };
    }
    const res = { ok: false, reason: 'Failed to compile input overlay helper.' };
    failedCompileCache.set(binDir, { hash: SOURCE_HASH, result: res });
    return res;
  } catch {
    const res = { ok: false, reason: 'Input overlay helper could not be compiled or was blocked.' };
    failedCompileCache.set(binDir, { hash: SOURCE_HASH, result: res });
    return res;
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
  if (options.dpiAware) {
    args.push('--dpi-aware=1');
  }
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

function runClickContextHelperExec(x, y, userDataDir) {
  return new Promise((resolve, reject) => {
    const compiled = ensureInputHelperCompiled(userDataDir);
    if (!compiled.ok) return reject(new Error(compiled.reason || 'helper unavailable'));
    execFile(compiled.exePath, ['--click-context', String(Math.round(x)), String(Math.round(y))], { windowsHide: true, timeout: 350 }, (err, stdout) => {
      if (err) return reject(err);
      try {
        resolve(JSON.parse(String(stdout || '').trim() || '{}'));
      } catch {
        reject(new Error('invalid helper JSON'));
      }
    });
  });
}

async function getClickContext(x, y, ctx = {}) {
  let physX = Math.round(Number(x) || 0);
  let physY = Math.round(Number(y) || 0);
  if (ctx.screen && typeof ctx.screen.dipToScreenPoint === 'function' && !ctx.alreadyPhysical) {
    try {
      const p = ctx.screen.dipToScreenPoint({ x: physX, y: physY });
      physX = Math.round(p.x);
      physY = Math.round(p.y);
    } catch {
      // keep raw
    }
  }
  try {
    const raw = typeof ctx.runClickContextHelper === 'function'
      ? await ctx.runClickContextHelper(physX, physY)
      : (process.platform === 'win32' && ctx.userDataDir ? await runClickContextHelperExec(physX, physY, ctx.userDataDir) : null);
    if (!raw || typeof raw !== 'object') {
      return { appName: '', windowTitle: '', ownerPid: null, elementLabel: null, isPasswordField: false, fieldBounds: null };
    }
    const fieldBounds = raw.fieldBounds && typeof raw.fieldBounds === 'object'
      ? (Number.isFinite(raw.fieldBounds.physWidth) ? convertPhysicalRectToDip(raw.fieldBounds, ctx) : raw.fieldBounds)
      : null;
    return {
      appName: String(raw.appName || ''),
      windowTitle: String(raw.windowTitle || ''),
      ownerPid: Number.isFinite(raw.ownerPid) ? raw.ownerPid : null,
      elementLabel: raw.elementLabel ? String(raw.elementLabel) : null,
      isPasswordField: Boolean(raw.isPasswordField),
      fieldBounds
    };
  } catch {
    return { appName: '', windowTitle: '', ownerPid: null, elementLabel: null, isPasswordField: false, fieldBounds: null };
  }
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
  getClickContext,
  applyCaptureExclusion,
  checkSystemAudioSupport,
  convertPhysicalRectToDip
};
