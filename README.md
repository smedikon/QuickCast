# QuickCast — Local Screen, Window & Camera Recorder for Windows

QuickCast is a free, open-source, 100% offline desktop screen and camera recorder with a built-in non-destructive MP4/GIF editor for **Windows 10 and 11 (x64)**. Record bug reproductions, product demos, code walkthroughs, and how-to clips directly to standard **H.264 + AAC MP4** files that play anywhere — with zero accounts, zero cloud uploads, zero telemetry, and bundled FFmpeg.

### [⬇ Download QuickCast for Windows 10 & 11 (.exe Installer)](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast.Setup.1.0.0.exe)

Per-user NSIS installer (`101.5 MiB`, bundled FFmpeg, no admin rights required) · **[Live Docs Website](https://smedikon.github.io/QuickCast/)** · **[Full Markdown Guide](docs/DOCUMENTATION.md)** · **[Release Notes (v1.0.0)](https://github.com/smedikon/QuickCast/releases/latest)** · **[Design System](DESIGN.md)** · **[MIT License](LICENSE)**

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

**Requirements**: Windows 10 (version 2004 / build 19041 or later) or Windows 11 (x64).

1. Download **[`QuickCast.Setup.1.0.0.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast.Setup.1.0.0.exe)** (direct `.exe` download, or view all assets on the **[Releases page](https://github.com/smedikon/QuickCast/releases/latest)**).
2. Double-click the installer. If Windows Defender SmartScreen shows *"Windows protected your PC"* (standard for unsigned open-source installers):
   - Click **More info**
   - Click **Run anyway**
3. Complete the per-user setup wizard (**no UAC administrator rights required**). Installs to `%LOCALAPPDATA%\Programs\QuickCast` with Start Menu and Desktop shortcuts.
4. Launch **QuickCast**. Recordings default to `%USERPROFILE%\Videos\QuickCast` (configurable in **Settings**).
5. **Clean Uninstall**: Remove anytime via **Windows Settings → Apps → Installed apps → QuickCast → Uninstall** (your saved MP4 recordings remain untouched).

Or download and launch via PowerShell:

```powershell
curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast.Setup.1.0.0.exe; .\QuickCast.Setup.1.0.0.exe
```

---

## Issue-Friendly Naming & Sharing

Enter an optional **Case, ticket, or project ID** (such as `BUG-1042` or `ISSUE-208`) before recording or later via **Rename**:

- **With ID**: `BUG-1042 - QuickCast 2026-12-01 1405.mp4` + matching `BUG-1042 - QuickCast 2026-12-01 1405.txt` summary sidecar (ID, timestamp, duration, recorded source title, resolution).
- **Without ID**: `QuickCast 2026-12-01 1405.mp4`
- **One-Click Sharing**: **Copy video file** (places the `.mp4` directly on the Windows clipboard so `Ctrl+V` attaches inside chat apps or email clients), **Copy file path**, and **Open folder**.

---

## Global Hotkeys & Technical Notes

| Control / Shortcut | Action |
| :--- | :--- |
| `Ctrl + Shift + R` | Start or Stop recording (works while any app is focused) |
| `Ctrl + Shift + P` | Pause or Resume recording into one continuous MP4 |
| `Ctrl + Shift + M` | Drop a Chapter Marker at the current timestamp |
| **Window Exclusion** | Windows 10 2004+ `WDA_EXCLUDEFROMCAPTURE` hides the floating control bar and on-screen camera bubble from capture while compositing the bubble into the video |
| **Network Policy** | Enforces strict CSP `connect-src 'none'` — zero outbound network requests, accounts, or telemetry |

---

## Building from Source

Prerequisites: **Node.js 20+ (with npm)** and **Python 3** (optional, only for regenerating icons).

```bash
# 1. Install dependencies
npm install

# 2. Optional: regenerate app icons (build/icon.ico, build/icon.png)
npm run icons

# 3. Run automated FFmpeg pipeline, sidecar, blur, GIF & crash-recovery verification
npm run test:verify

# 4. Build the Windows x64 per-user NSIS installer into dist/
npm run dist
```

`npm run dist` stages the Windows `win32-x64` `ffmpeg.exe` binary via `scripts/ensure-win-ffmpeg.js` into `resources/bin/ffmpeg.exe`, prunes unused Electron locales, excludes dev-only dependencies from `app.asar`, and outputs `dist/QuickCast Setup 1.0.0.exe`.
