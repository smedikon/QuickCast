'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { EventEmitter } = require('events');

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
                                Console.WriteLine(string.Format("{{\\"type\\":\\"click\\",\\"button\\":\\"{0}\\",\\"nx\\":{1:F4},\\"ny\\":{2:F4}}}", btn, nx, ny));
                            } else {
                                Console.WriteLine(string.Format("{{\\"type\\":\\"click\\",\\"button\\":\\"{0}\\"}}", btn));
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
    'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

class InputOverlayHelper extends EventEmitter {
  constructor(userDataDir) {
    super();
    this.userDataDir = userDataDir;
    this.binDir = path.join(userDataDir, 'bin');
    this.exePath = path.join(this.binDir, 'qc-input-helper.exe');
    this.proc = null;
  }

  ensureCompiled() {
    if (process.platform !== 'win32') return { ok: false, reason: 'non-windows' };
    if (fs.existsSync(this.exePath) && isStampCurrent(this.binDir)) {
      return { ok: true };
    }

    const csc = findDotNetCompiler();
    if (!csc) {
      return { ok: false, reason: '.NET Framework compiler (csc.exe) was not found.' };
    }

    try {
      fs.mkdirSync(this.binDir, { recursive: true });
      const srcPath = path.join(this.binDir, 'qc-input-helper.cs');
      fs.writeFileSync(srcPath, CSHARP_HELPER_SOURCE, 'utf8');
      execFileSync(
        csc,
        ['/nologo', '/optimize+', `/out:${this.exePath}`, '/r:System.dll', srcPath],
        { windowsHide: true, timeout: 15000 }
      );
      if (fs.existsSync(this.exePath)) {
        fs.writeFileSync(path.join(this.binDir, 'qc-input-helper.sha256'), SOURCE_HASH, 'utf8');
        return { ok: true };
      }
      return { ok: false, reason: 'Failed to compile input overlay helper.' };
    } catch {
      return { ok: false, reason: 'Input overlay helper could not be compiled or was blocked.' };
    }
  }

  start({ clickHighlight, keystrokeOverlay, hwnd = null }) {
    this.stop();
    if (process.platform !== 'win32') return { ok: true };
    if (!clickHighlight && !keystrokeOverlay) return { ok: true };
    const compiled = this.ensureCompiled();
    if (!compiled.ok) return compiled;

    const args = [
      `--clicks=${clickHighlight ? '1' : '0'}`,
      `--keys=${keystrokeOverlay ? '1' : '0'}`,
    ];
    if (hwnd) {
      args.push('--hwnd', String(hwnd));
    }

    try {
      this.proc = spawn(this.exePath, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      this.proc = null;
      return { ok: false, reason: 'Could not start input overlay helper.' };
    }

    let buf = '';
    this.proc.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const evt = JSON.parse(line);
          this.emit('input-event', evt);
        } catch {
          // ignore malformed line
        }
      }
    });

    this.proc.on('error', () => {
      this.proc = null;
    });
    this.proc.on('exit', () => {
      this.proc = null;
    });
    return { ok: true };
  }

  stop() {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}

module.exports = {
  InputOverlayHelper,
  SOURCE_HASH,
  isStampCurrent,
};
