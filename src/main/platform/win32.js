'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile, execFileSync } = require('child_process');
const regionGeometry = require('../../shared/region-geometry');

const CSHARP_HELPER_SOURCE = `
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
#if HAS_DRAWING
using System.Drawing;
using System.Drawing.Imaging;
#endif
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

        delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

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

        [DllImport("dwmapi.dll")]
        static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        static extern IntPtr WindowFromPoint(POINT Point);

        [DllImport("user32.dll")]
        static extern IntPtr GetAncestor(IntPtr hwnd, uint gaFlags);

        [DllImport("user32.dll")]
        static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "GetClassLong")]
        static extern uint GetClassLong32(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "GetClassLongPtr")]
        static extern IntPtr GetClassLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool CloseHandle(IntPtr hObject);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern bool QueryFullProcessImageName(IntPtr hProcess, int dwFlags, StringBuilder lpExeName, ref int lpdwSize);

        const uint GA_ROOT = 2;
        const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        const int DWMWA_CLOAKED = 14;
        const int GWL_STYLE = -16;
        const int GWL_EXSTYLE = -20;
        const int WS_EX_TOOLWINDOW = 0x00000080;
        const int WS_EX_APPWINDOW = 0x00040000;
        const int GCLP_HICON = -14;
        const int GCLP_HICONSM = -34;
        const uint WM_GETICON = 0x007F;
        const int ICON_SMALL = 0;
        const int ICON_BIG = 1;
        const int ICON_SMALL2 = 2;
        const int ES_PASSWORD = 0x0020;
        const uint EM_GETPASSWORDCHAR = 0x00D2;
        const uint SMTO_ABORTIFHUNG = 0x0002;
        const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

        static IntPtr GetClassIconPtr(IntPtr hWnd, int nIndex) {
            if (IntPtr.Size == 8) return GetClassLongPtr64(hWnd, nIndex);
            return new IntPtr((int)GetClassLong32(hWnd, nIndex));
        }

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
            StringBuilder sb = new StringBuilder(s.Length + 8);
            for (int i = 0; i < s.Length; i++) {
                char ch = s[i];
                if (ch == '\\\\') sb.Append("\\\\\\\\");
                else if (ch == '"') sb.Append("\\\\\\"");
                else if (ch == '\\r' || ch == '\\n' || ch == '\\t') sb.Append(' ');
                else if (ch >= 0x20) sb.Append(ch);
            }
            return sb.ToString();
        }

        static void ResolveOwnerInfo(uint pid, Dictionary<uint, string[]> cache, out string ownerName, out string processName, out string exePath) {
            if (cache != null && cache.ContainsKey(pid)) {
                string[] cached = cache[pid];
                ownerName = cached[0];
                processName = cached[1];
                exePath = cached[2];
                return;
            }
            ownerName = "";
            processName = "";
            exePath = "";
            if (pid > 0) {
                try {
                    using (Process p = Process.GetProcessById((int)pid)) {
                        processName = p.ProcessName ?? "";
                    }
                } catch {}
                IntPtr hProc = IntPtr.Zero;
                try {
                    hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
                    if (hProc != IntPtr.Zero) {
                        StringBuilder pathSb = new StringBuilder(1024);
                        int sz = pathSb.Capacity;
                        if (QueryFullProcessImageName(hProc, 0, pathSb, ref sz)) {
                            exePath = pathSb.ToString();
                        }
                    }
                } catch {} finally {
                    if (hProc != IntPtr.Zero) CloseHandle(hProc);
                }
                if (!string.IsNullOrEmpty(exePath)) {
                    try {
                        if (File.Exists(exePath)) {
                            FileVersionInfo fvi = FileVersionInfo.GetVersionInfo(exePath);
                            if (!string.IsNullOrWhiteSpace(fvi.FileDescription)) {
                                ownerName = fvi.FileDescription.Trim();
                            } else if (!string.IsNullOrWhiteSpace(fvi.ProductName)) {
                                ownerName = fvi.ProductName.Trim();
                            }
                        }
                    } catch {}
                }
                if (string.IsNullOrEmpty(ownerName)) {
                    ownerName = processName;
                }
            }
            if (cache != null) {
                cache[pid] = new string[] { ownerName, processName, exePath };
            }
        }

        static string GetWindowIconDataUrl(IntPtr hwnd, string processName, string exePath, Dictionary<string, string> iconCache) {
#if HAS_DRAWING
            bool cacheable = !string.IsNullOrEmpty(exePath) &&
                !string.Equals(processName, "ApplicationFrameHost", StringComparison.OrdinalIgnoreCase);
            if (cacheable && iconCache != null && iconCache.ContainsKey(exePath)) {
                return iconCache[exePath];
            }
            string dataUrl = "";
            try {
                IntPtr hIcon = IntPtr.Zero;
                IntPtr res;
                if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_BIG), IntPtr.Zero, SMTO_ABORTIFHUNG, 80, out res) != IntPtr.Zero && res != IntPtr.Zero) {
                    hIcon = res;
                } else if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_SMALL2), IntPtr.Zero, SMTO_ABORTIFHUNG, 80, out res) != IntPtr.Zero && res != IntPtr.Zero) {
                    hIcon = res;
                } else if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_SMALL), IntPtr.Zero, SMTO_ABORTIFHUNG, 80, out res) != IntPtr.Zero && res != IntPtr.Zero) {
                    hIcon = res;
                }
                if (hIcon == IntPtr.Zero) hIcon = GetClassIconPtr(hwnd, GCLP_HICON);
                if (hIcon == IntPtr.Zero) hIcon = GetClassIconPtr(hwnd, GCLP_HICONSM);

                if (hIcon != IntPtr.Zero) {
                    try {
                        using (Icon ic = Icon.FromHandle(hIcon))
                        using (Bitmap bmp = new Bitmap(32, 32))
                        using (Graphics g = Graphics.FromImage(bmp))
                        using (MemoryStream ms = new MemoryStream()) {
                            g.Clear(Color.Transparent);
                            g.DrawIcon(ic, new Rectangle(0, 0, 32, 32));
                            bmp.Save(ms, ImageFormat.Png);
                            dataUrl = "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
                        }
                    } catch {}
                }
                if (string.IsNullOrEmpty(dataUrl) && !string.IsNullOrEmpty(exePath) && File.Exists(exePath)) {
                    try {
                        using (Icon ic = Icon.ExtractAssociatedIcon(exePath)) {
                            if (ic != null) {
                                using (Bitmap bmp = new Bitmap(32, 32))
                                using (Graphics g = Graphics.FromImage(bmp))
                                using (MemoryStream ms = new MemoryStream()) {
                                    g.Clear(Color.Transparent);
                                    g.DrawIcon(ic, new Rectangle(0, 0, 32, 32));
                                    bmp.Save(ms, ImageFormat.Png);
                                    dataUrl = "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
                                }
                            }
                        }
                    } catch {}
                }
            } catch {}
            if (cacheable && iconCache != null && !string.IsNullOrEmpty(dataUrl)) iconCache[exePath] = dataUrl;
            return dataUrl;
#else
            return "";
#endif
        }

        static void GetWindowFrameAndOuterRects(IntPtr hwnd, out RECT frameRect, out RECT outerRect) {
            outerRect = new RECT();
            GetWindowRect(hwnd, out outerRect);
            if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out frameRect, Marshal.SizeOf(typeof(RECT))) != 0) {
                frameRect = outerRect;
            }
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
            RECT outer;
            GetWindowFrameAndOuterRects(hwnd, out r, out outer);
            int w = Math.Max(0, r.Right - r.Left);
            int h = Math.Max(0, r.Bottom - r.Top);
            int ow = Math.Max(0, outer.Right - outer.Left);
            int oh = Math.Max(0, outer.Bottom - outer.Top);
            StringBuilder sb = new StringBuilder(512);
            GetWindowText(hwnd, sb, sb.Capacity);
            string title = EscapeJson(sb.ToString());
            uint pid = 0;
            GetWindowThreadProcessId(hwnd, out pid);
            string ownerName, processName, exePath;
            ResolveOwnerInfo(pid, null, out ownerName, out processName, out exePath);
            Console.WriteLine(string.Format(
                "{{\\"exists\\":true,\\"uncertain\\":false,\\"isMinimized\\":{0},\\"isOnScreen\\":{1},\\"physX\\":{2},\\"physY\\":{3},\\"physWidth\\":{4},\\"physHeight\\":{5},\\"outerPhysX\\":{6},\\"outerPhysY\\":{7},\\"outerPhysWidth\\":{8},\\"outerPhysHeight\\":{9},\\"ownerPid\\":{10},\\"ownerName\\":\\"{11}\\",\\"processName\\":\\"{12}\\",\\"title\\":\\"{13}\\"}}",
                minimized ? "true" : "false",
                visible ? "true" : "false",
                r.Left,
                r.Top,
                w,
                h,
                outer.Left,
                outer.Top,
                ow,
                oh,
                pid,
                EscapeJson(ownerName),
                EscapeJson(processName),
                title
            ));
        }

        static void PrintWindowList() {
            EnablePerMonitorDpi();
            uint myPid = (uint)Process.GetCurrentProcess().Id;
            Dictionary<uint, string[]> procCache = new Dictionary<uint, string[]>();
            Dictionary<string, string> iconCache = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            List<string> items = new List<string>();

            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam) {
                if (!IsWindowVisible(hwnd)) return true;
                int cloaked = 0;
                if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, Marshal.SizeOf(typeof(int))) == 0 && cloaked != 0) {
                    return true;
                }
                int exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
                if ((exStyle & WS_EX_TOOLWINDOW) != 0 && (exStyle & WS_EX_APPWINDOW) == 0) {
                    return true;
                }
                uint pid = 0;
                GetWindowThreadProcessId(hwnd, out pid);
                if (pid == 0 || pid == myPid) return true;

                bool minimized = IsIconic(hwnd);
                RECT r;
                RECT outer;
                GetWindowFrameAndOuterRects(hwnd, out r, out outer);
                int w = Math.Max(0, r.Right - r.Left);
                int h = Math.Max(0, r.Bottom - r.Top);
                int ow = Math.Max(0, outer.Right - outer.Left);
                int oh = Math.Max(0, outer.Bottom - outer.Top);
                if (!minimized && (w < 2 || h < 2)) return true;

                StringBuilder sb = new StringBuilder(512);
                GetWindowText(hwnd, sb, sb.Capacity);
                string title = sb.ToString().Trim();
                string ownerName, processName, exePath;
                ResolveOwnerInfo(pid, procCache, out ownerName, out processName, out exePath);
                if (string.IsNullOrEmpty(title) && string.IsNullOrEmpty(ownerName)) return true;

                string iconDataUrl = GetWindowIconDataUrl(hwnd, processName, exePath, iconCache);
                long hwndVal = hwnd.ToInt64();
                items.Add(string.Format(
                    "{{\\"windowId\\":\\"{0}\\",\\"ownerName\\":\\"{1}\\",\\"processName\\":\\"{2}\\",\\"ownerPid\\":{3},\\"title\\":\\"{4}\\",\\"isMinimized\\":{5},\\"isOnScreen\\":{6},\\"physX\\":{7},\\"physY\\":{8},\\"physWidth\\":{9},\\"physHeight\\":{10},\\"outerPhysX\\":{11},\\"outerPhysY\\":{12},\\"outerPhysWidth\\":{13},\\"outerPhysHeight\\":{14},\\"appIconDataUrl\\":\\"{15}\\"}}",
                    hwndVal,
                    EscapeJson(ownerName),
                    EscapeJson(processName),
                    pid,
                    EscapeJson(title),
                    minimized ? "true" : "false",
                    minimized ? "false" : "true",
                    r.Left,
                    r.Top,
                    w,
                    h,
                    outer.Left,
                    outer.Top,
                    ow,
                    oh,
                    EscapeJson(iconDataUrl)
                ));
                return true;
            }, IntPtr.Zero);

            Console.WriteLine("{\\"windows\\":[" + string.Join(",", items.ToArray()) + "]}");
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
            try { Console.OutputEncoding = new UTF8Encoding(false); } catch {}
            bool trackClicks = true;
            bool trackKeys = false;
            bool dpiAware = false;
            IntPtr targetHwnd = IntPtr.Zero;
            IntPtr windowInfoHwnd = IntPtr.Zero;

            for (int i = 0; i < args.Length; i++) {
                if (args[i] == "--list-windows") {
                    PrintWindowList();
                    return;
                }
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

  // Prefer the single shared origin-preserving geometry converter when display topology is known (Audit A-GEOM-1)
  if (Array.isArray(ctx.displays) && ctx.displays.length > 0) {
    const dip = regionGeometry.physicalRectToDip(rect, ctx.displays);
    if (dip) {
      return { x: dip.x, y: dip.y, width: dip.width, height: dip.height };
    }
  }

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

  if (ctx.screen && typeof ctx.screen.getAllDisplays === 'function') {
    try {
      const all = ctx.screen.getAllDisplays();
      if (Array.isArray(all) && all.length > 0) {
        const dip = regionGeometry.physicalRectToDip(rect, all);
        if (dip) {
          return { x: dip.x, y: dip.y, width: dip.width, height: dip.height };
        }
      }
    } catch {
      // ignore
    }
  }

  const fallback = regionGeometry.physicalRectToDip(rect, [
    { id: '1', isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }
  ]);
  return fallback
    ? { x: fallback.x, y: fallback.y, width: fallback.width, height: fallback.height }
    : { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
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

function runListWindowsHelperExec(userDataDir) {
  return new Promise((resolve, reject) => {
    const compiled = ensureInputHelperCompiled(userDataDir);
    if (!compiled.ok) {
      return reject(new Error(compiled.reason || 'helper unavailable'));
    }
    execFile(compiled.exePath, ['--list-windows'], { windowsHide: true, timeout: 4000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => {
      if (err) return reject(err);
      try {
        resolve(JSON.parse(String(stdout || '').trim() || '{}'));
      } catch {
        reject(new Error('invalid helper JSON'));
      }
    });
  });
}

function buildShadowInsets(rawInfo) {
  if (
    !rawInfo ||
    !Number.isFinite(Number(rawInfo.outerPhysWidth)) ||
    !Number.isFinite(Number(rawInfo.outerPhysHeight)) ||
    !Number.isFinite(Number(rawInfo.physWidth)) ||
    !Number.isFinite(Number(rawInfo.physHeight))
  ) {
    return null;
  }
  const left = Math.max(0, Math.round(Number(rawInfo.physX) - Number(rawInfo.outerPhysX)));
  const top = Math.max(0, Math.round(Number(rawInfo.physY) - Number(rawInfo.outerPhysY)));
  const right = Math.max(
    0,
    Math.round((Number(rawInfo.outerPhysX) + Number(rawInfo.outerPhysWidth)) - (Number(rawInfo.physX) + Number(rawInfo.physWidth)))
  );
  const bottom = Math.max(
    0,
    Math.round((Number(rawInfo.outerPhysY) + Number(rawInfo.outerPhysHeight)) - (Number(rawInfo.physY) + Number(rawInfo.physHeight)))
  );
  return { left, top, right, bottom };
}

async function listWindows(ctx = {}) {
  const canRun = typeof ctx.runListWindowsHelper === 'function' || (process.platform === 'win32' && ctx.userDataDir);
  if (!canRun) return null;
  try {
    const raw = typeof ctx.runListWindowsHelper === 'function'
      ? await ctx.runListWindowsHelper()
      : await runListWindowsHelperExec(ctx.userDataDir);
    if (!raw || !Array.isArray(raw.windows)) return null;
    return raw.windows
      .filter((w) => w && w.windowId != null)
      .map((w) => {
        const dip = convertPhysicalRectToDip(w, ctx);
        const physBounds = Number.isFinite(Number(w.physWidth)) && Number.isFinite(Number(w.physHeight))
          ? {
              x: Math.round(Number(w.physX) || 0),
              y: Math.round(Number(w.physY) || 0),
              width: Math.max(0, Math.round(Number(w.physWidth) || 0)),
              height: Math.max(0, Math.round(Number(w.physHeight) || 0))
            }
          : null;
        const outerPhysBounds = Number.isFinite(Number(w.outerPhysWidth)) && Number.isFinite(Number(w.outerPhysHeight))
          ? {
              x: Math.round(Number(w.outerPhysX) || 0),
              y: Math.round(Number(w.outerPhysY) || 0),
              width: Math.max(0, Math.round(Number(w.outerPhysWidth) || 0)),
              height: Math.max(0, Math.round(Number(w.outerPhysHeight) || 0))
            }
          : null;
        const shadowInsets = buildShadowInsets(w);
        return {
          windowId: String(w.windowId),
          ownerName: String(w.ownerName || w.processName || ''),
          processName: String(w.processName || ''),
          ownerPid: Number.isFinite(Number(w.ownerPid)) ? Number(w.ownerPid) : null,
          bundleId: '',
          title: String(w.title || ''),
          isMinimized: Boolean(w.isMinimized),
          isOnScreen: w.isOnScreen !== false && !w.isMinimized,
          ...(dip || {}),
          bounds: dip || null,
          physBounds,
          outerPhysBounds,
          shadowInsets,
          appIconDataUrl: typeof w.appIconDataUrl === 'string' ? w.appIconDataUrl : ''
        };
      });
  } catch {
    return null;
  }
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
        const physBounds = Number.isFinite(Number(rawInfo.physWidth)) && Number.isFinite(Number(rawInfo.physHeight))
          ? {
              x: Math.round(Number(rawInfo.physX) || 0),
              y: Math.round(Number(rawInfo.physY) || 0),
              width: Math.max(0, Math.round(Number(rawInfo.physWidth) || 0)),
              height: Math.max(0, Math.round(Number(rawInfo.physHeight) || 0))
            }
          : null;
        const outerPhysBounds = Number.isFinite(Number(rawInfo.outerPhysWidth)) && Number.isFinite(Number(rawInfo.outerPhysHeight))
          ? {
              x: Math.round(Number(rawInfo.outerPhysX) || 0),
              y: Math.round(Number(rawInfo.outerPhysY) || 0),
              width: Math.max(0, Math.round(Number(rawInfo.outerPhysWidth) || 0)),
              height: Math.max(0, Math.round(Number(rawInfo.outerPhysHeight) || 0))
            }
          : null;
        const shadowInsets = buildShadowInsets(rawInfo);
        return {
          exists: true,
          uncertain: false,
          isMinimized: Boolean(rawInfo.isMinimized),
          isOnScreen: rawInfo.isOnScreen !== false && !rawInfo.isMinimized,
          ...(dip || {}),
          ...(rawInfo.ownerName ? { ownerName: String(rawInfo.ownerName) } : {}),
          ...(rawInfo.processName ? { processName: String(rawInfo.processName) } : {}),
          ...(Number.isFinite(Number(rawInfo.ownerPid)) ? { ownerPid: Number(rawInfo.ownerPid) } : {}),
          ...(physBounds && outerPhysBounds ? { physBounds, outerPhysBounds, shadowInsets } : {}),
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
    const drawingDll = path.join(path.dirname(csc), 'System.Drawing.dll');
    if (fs.existsSync(drawingDll)) {
      cscArgs.push('/d:HAS_DRAWING', `/r:${drawingDll}`);
    }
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
  } catch (err) {
    const detail = [err && err.stdout, err && err.stderr, err && err.message]
      .filter(Boolean)
      .map((v) => String(v).trim())
      .join(' | ')
      .slice(0, 400);
    const res = {
      ok: false,
      reason: detail
        ? `Input overlay helper could not be compiled: ${detail}`
        : 'Input overlay helper could not be compiled or was blocked.'
    };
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
  listWindows,
  startInputMonitor,
  getClickContext,
  applyCaptureExclusion,
  checkSystemAudioSupport,
  convertPhysicalRectToDip,
  ensureInputHelperCompiled
};
