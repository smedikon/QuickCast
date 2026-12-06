# QuickCast — Local Screen, Window & Camera Recorder for Windows

> **Looking for macOS?** Check out **[QuickCast for macOS](https://github.com/smedikon/QuickCast_Mac)** ([macOS Live Docs](https://smedikon.github.io/QuickCast_Mac/)).

QuickCast is a free, open-source, 100% offline desktop screen and camera recorder with a built-in non-destructive MP4/GIF editor for **Windows 10 and 11 (x64)**. Record bug reproductions, product demos, code walkthroughs, and how-to clips directly to standard **H.264 + AAC MP4** files that play anywhere — with zero accounts, zero cloud uploads, zero telemetry, and bundled FFmpeg.

### [⬇ Download QuickCast for Windows 10 & 11 (v1.1.1 Installer)](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.1.1.exe)

- **Portable (no-install `.exe`)**: **[QuickCast-Portable-1.1.1.exe](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.1.1.exe)** (great for locked-down PCs or USB drives)
- **Checksums & Release Notes**: **[v1.1.1 Release (`SHA256SUMS.txt`)](https://github.com/smedikon/QuickCast/releases/latest)**
- **Docs & License**: **[Live Docs Website](https://smedikon.github.io/QuickCast/)** · **[Full Markdown Guide](docs/DOCUMENTATION.md)** · **[Design System](DESIGN.md)** · **[MIT License](LICENSE)**

---

## Interface Preview

**Main Capture Workbench**

![QuickCast Main Window](docs/screenshots/main-window-idle.png)

<details>
<summary>View more screenshots (Live Recording, Editor, Floating Control Bar, Settings)</summary>

**Live Recording State**
![QuickCast Recording State](docs/screenshots/main-window-recording.png)

**Non-Destructive Editor (Waveform, Trim, Cuts &amp; Blur)**
![QuickCast Editor View](docs/screenshots/editor-view.png)

**Capture-Excluded Floating Control Bar**
![QuickCast Floating Control Bar](docs/screenshots/control-bar-recording.png)

**Settings &amp; Global Hotkeys**
![QuickCast Settings View](docs/screenshots/settings-modal.png)

</details>

### Local Architecture

![QuickCast Local Architecture Diagram](docs/diagrams/architecture.svg)

### Highlights
- **Zero Setup & 3-Second Self-Test**: Opens to a single **Record** button with your last-used settings applied. Run **Test my setup (3s check)** anytime to record and play back a short mic + camera clip before a long session.
- **Displays, Windows, Regions & Live Camera Bubble**: Capture your primary monitor, pick any attached display, track a single application window, or drag a custom **Region** crop. Toggle a live draggable circular **Camera Bubble** (`S` / `M` / `L`, mirror option) to preview your framing before recording and composite it straight into the MP4.
- **60 fps & Hardware Encoding**: Record at **30 fps** or **60 fps** with automatic GPU encoding (NVIDIA NVENC, Intel QuickSync, AMD AMF) and seamless CPU fallback.
- **Mic + Computer Audio (WASAPI Loopback)**: Live microphone meter, mute toggle, and **Include computer audio** toggle with zero third-party virtual audio drivers.
- **Floating Control Bar, Annotations & Custom Hotkeys**: Capture-excluded floating bar with **Draw** annotations (**Pen**, **Arrow**, **Box**, **Laser Fade** auto-disappearing strokes) plus customizable global hotkeys (`Ctrl+Shift+R` Record, `Ctrl+Shift+P` Pause, `Ctrl+Shift+M` Chapter, `Ctrl+Shift+D` Draw).
- **Tutorial Aids & Crash Recovery**: Optional mouse-click highlight ring, shortcut-only keystroke overlay (never logs plain typed characters/passwords), and 1-second chunked disk recovery on unexpected exit.
- **Lightweight Non-Destructive Editor & Library Sync**: Timeline audio waveform + hover timestamp tooltip, drag-and-type trim handles, multiple middle cuts, FFmpeg **Auto-trim pauses**, draggable/resizable **Blur regions**, editable embedded **MP4 chapters**, **Import MP4** (button or drag-and-drop), save-folder auto-sync, **Standard HD (1080p MP4)** stream-copy, **For email (720p < 10 MB)**, and **Animated GIF (<= 15s)**.

---

## Quick Install (Windows 10 & 11)

**Requirements**: Windows 10 or 11 (64-bit).

1. Download **[`QuickCast-Setup-1.1.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.1.1.exe)** (or **[`QuickCast-Portable-1.1.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.1.1.exe)** for zero-install use).
2. Double-click the `.exe`. If Windows Defender SmartScreen shows *"Windows protected your PC"* (standard for unsigned open-source software):
   - Click **More info**
   - Click **Run anyway**
3. If using the installer, follow the per-user setup wizard (**no UAC administrator rights required**). Installs to `%LOCALAPPDATA%\Programs\QuickCast` with Start Menu and Desktop shortcuts.
4. Launch **QuickCast**. Recordings default to `%USERPROFILE%\Videos\QuickCast` (configurable in **Settings**).
5. **Clean Uninstall**: Remove anytime via **Windows Settings → Apps → Installed apps → QuickCast → Uninstall** (your saved MP4 recordings remain untouched).

Or download and launch via PowerShell:

```powershell
curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.1.1.exe; .\QuickCast-Setup-1.1.1.exe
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
| `Ctrl + Shift + D` | Toggle on-screen **Draw** mode (Pen, Arrow, Box, Laser Fade) |
| **Window Exclusion** | Windows capture exclusion hides the floating control bar, annotation toolbar, and on-screen camera bubble from recordings while compositing annotations and the bubble into the video |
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

`npm run dist` stages the Windows `win32-x64` `ffmpeg.exe` binary via `scripts/ensure-win-ffmpeg.js` into `resources/bin/ffmpeg.exe`, prunes unused Electron locales, excludes dev-only dependencies from `app.asar`, and outputs `dist/QuickCast-Setup-1.1.1.exe` and `dist/QuickCast-Portable-1.1.1.exe`.
