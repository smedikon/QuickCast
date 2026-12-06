# QuickCast — Local Screen, Window & Camera Recorder for Windows

QuickCast is a free, open-source, 100% offline desktop screen and camera recorder with a built-in non-destructive MP4/GIF editor for **Windows 10 and 11 (x64)**. Record bug reproductions, product demos, code walkthroughs, and how-to clips directly to standard **H.264 + AAC MP4** files that play anywhere — with zero accounts, zero cloud uploads, zero telemetry, and bundled FFmpeg.

### [⬇ Download QuickCast for Windows 10 & 11 (v1.0.1 Installer)](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.0.1.exe)

- **Portable (no-install `.exe`)**: **[QuickCast-Portable-1.0.1.exe](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.0.1.exe)** (great for locked-down PCs or USB drives)
- **Checksums & Release Notes**: **[v1.0.1 Release (`SHA256SUMS.txt`)](https://github.com/smedikon/QuickCast/releases/latest)**
- **Docs & License**: **[Live Docs Website](https://smedikon.github.io/QuickCast/)** · **[Full Markdown Guide](docs/DOCUMENTATION.md)** · **[Design System](DESIGN.md)** · **[MIT License](LICENSE)**

---

## Interface Preview

![QuickCast Main Window](docs/screenshots/main-window-idle.png)

### Highlights
- **Zero Setup & 3-Second Self-Test**: Opens to a single **Record** button with your last-used settings applied. Run **Test my setup (3s check)** anytime to record and play back a short mic + camera clip before a long session.
- **Displays, Windows & Camera Bubble**: Capture your primary monitor, pick any attached display, or track a single application window (follows moves/resizes cleanly). Toggle a draggable circular **Camera Bubble** (`S` / `M` / `L`, mirror option) composited directly into the saved MP4 while remaining capture-excluded on screen.
- **Mic + Computer Audio (WASAPI Loopback)**: Live microphone meter, mute toggle, and **Include computer audio** toggle with zero third-party virtual audio drivers.
- **Floating Control Bar & Global Hotkeys**: Capture-excluded floating bar plus global hotkeys (`Ctrl+Shift+R` Start/Stop, `Ctrl+Shift+P` Pause/Resume into one continuous MP4, `Ctrl+Shift+M` Drop Chapter Marker).
- **Tutorial Aids & Crash Recovery**: Optional mouse-click highlight ring, shortcut-only keystroke overlay (never logs plain typed characters/passwords), and 1-second chunked disk recovery on unexpected exit.
- **Lightweight Non-Destructive Editor**: Drag-and-type trim handles, multiple middle cuts, FFmpeg `silencedetect` **Auto-trim pauses**, timed **Blur regions** for redacting sensitive text, editable embedded **MP4 chapters**, **Standard HD (1080p MP4)** stream-copy, **For email (720p < 10 MB)**, and **Animated GIF (<= 15s)**.

---

## Quick Install (Windows 10 & 11)

**Requirements**: Windows 10 or 11 (64-bit).

1. Download **[`QuickCast-Setup-1.0.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.0.1.exe)** (or **[`QuickCast-Portable-1.0.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.0.1.exe)** for zero-install use).
2. Double-click the `.exe`. If Windows Defender SmartScreen shows *"Windows protected your PC"* (standard for unsigned open-source software):
   - Click **More info**
   - Click **Run anyway**
3. If using the installer, follow the per-user setup wizard (**no UAC administrator rights required**). Installs to `%LOCALAPPDATA%\Programs\QuickCast` with Start Menu and Desktop shortcuts.
4. Launch **QuickCast**. Recordings default to `%USERPROFILE%\Videos\QuickCast` (configurable in **Settings**).
5. **Clean Uninstall**: Remove anytime via **Windows Settings → Apps → Installed apps → QuickCast → Uninstall** (your saved MP4 recordings remain untouched).

Or download and launch via PowerShell:

```powershell
curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.0.1.exe; .\QuickCast-Setup-1.0.1.exe
```

---

## Issue-Friendly Naming & Sharing

Enter an optional **Case, ticket, or project ID** (such as `Case-104` or `Project-Alpha`) before recording or later via **Rename**:

- **With ID**: `Case-104 - QuickCast 2026-12-01 1405.mp4` + matching `Case-104 - QuickCast 2026-12-01 1405.txt` summary sidecar (ID, timestamp, duration, recorded source title, resolution).
- **Without ID**: `QuickCast 2026-12-01 1405.mp4`
- **One-Click Sharing**: **Copy video file** (places the `.mp4` directly on the Windows clipboard so `Ctrl+V` attaches inside chat apps or email clients), **Copy file path**, and **Open folder**.

---

## Global Hotkeys & Technical Notes

| Control / Shortcut | Action |
| :--- | :--- |
| `Ctrl + Shift + R` | Start or Stop recording (works while any app is focused) |
| `Ctrl + Shift + P` | Pause or Resume recording into one continuous MP4 |
| `Ctrl + Shift + M` | Drop a Chapter Marker at the current timestamp |
| **Window Exclusion** | Windows capture exclusion hides the floating control bar and on-screen camera bubble from recordings while compositing the bubble into the video |
| **Network Policy** | Strictly offline (`connect-src 'none'` in UI, zero telemetry or background pings). An optional manual **Check for updates** button in Settings checks GitHub Releases only when clicked |

---

## Building from Source

Prerequisites: **Node.js 20+ (with npm)** and **Python 3** (optional, only for regenerating icons).

```bash
# 1. Install dependencies
npm install

# 2. Optional: regenerate app icons (build/icon.ico, build/icon.png)
npm run icons

# 3. Run unit tests & FFmpeg verification suite
npm run test:unit
npm run test:verify

# 4. Build the Windows x64 NSIS installer & Portable .exe into dist/
npm run dist
```

`npm run dist` stages the Windows `win32-x64` `ffmpeg.exe` binary via `scripts/ensure-win-ffmpeg.js` into `resources/bin/ffmpeg.exe`, prunes unused Electron locales, excludes dev-only dependencies from `app.asar`, and outputs `dist/QuickCast-Setup-1.0.1.exe` and `dist/QuickCast-Portable-1.0.1.exe`.
