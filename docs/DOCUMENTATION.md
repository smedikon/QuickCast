# QuickCast Documentation

> **Looking for macOS?** See **[QuickCast for macOS](https://github.com/smedikon/QuickCast_Mac)** ([macOS Docs](https://smedikon.github.io/QuickCast_Mac/)).

**QuickCast** is a free, open-source, 100% offline desktop screen and webcam recorder for **Windows 10 and 11 (x64)**. It captures full displays, single application windows, microphones, computer audio, and a draggable webcam bubble straight to standard **H.264 + AAC MP4** files with a built-in non-destructive editor — with zero cloud uploads, zero accounts, zero telemetry, and bundled FFmpeg.

### [⬇ Download QuickCast v1.1.1 Installer for Windows 10 & 11 (.exe)](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.1.1.exe)

Bundled FFmpeg, per-user setup with no admin rights required · **[Portable No-Install `.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.1.1.exe)** · **[Release Notes & `SHA256SUMS.txt`](https://github.com/smedikon/QuickCast/releases/latest)**

> [!TIP]
> Prefer browsing in a full web layout with live search and interactive use-case tabs? Visit the **[Live QuickCast Docs](https://smedikon.github.io/QuickCast/)** or open [`docs/index.html`](index.html) locally in any browser.

---

## Workflow Overview

![QuickCast Local Architecture Diagram](diagrams/architecture.svg)

![QuickCast Capture to Share Workflow](diagrams/workflow.svg)

```mermaid
flowchart LR
  A["1. Pick Source or Preset"] --> B["2. Test Setup (3s Check)"]
  B --> C["3. Record (Ctrl+Shift+R)"]
  C --> D{"Need Adjustments?"}
  D -- "No" --> E["Copy Video File / Share"]
  D -- "Yes" --> F["Lightweight Editor: Trim, Cuts, Auto-Trim Pauses, Blur, Chapters"]
  F --> G["Export: Standard 1080p MP4, Email <10 MB, or GIF <=15s"]
  G --> E
```

---

## Interface Preview

QuickCast features a clean dark interface with tabular timecodes, a clear **Record** action, and a red **Stop** button strictly while recording (design tokens are documented separately in [`DESIGN.md`](../DESIGN.md)).

**Main Window (Ready / Idle State)**
![QuickCast Main Window Idle](screenshots/main-window-idle.png)

**Active Recording State & Capture-Excluded Floating Control Bar**
![QuickCast Main Window Recording](screenshots/main-window-recording.png)

![QuickCast Floating Control Bar](screenshots/control-bar-recording.png)

**Non-Destructive Editor & Settings**
![QuickCast Editor View](screenshots/editor-view.png)

![QuickCast Settings View](screenshots/settings-modal.png)

---

## Table of Contents

1. [Installation & Windows SmartScreen Guide](#installation--windows-smartscreen-guide)
2. [First Run & 3-Second Setup Self-Test](#first-run--3-second-setup-self-test)
3. [Recording Features](#recording-features)
   - [Capture Sources & Quality](#capture-sources--quality)
   - [One-Click & Custom Presets](#one-click--custom-presets)
   - [Camera Bubble & Audio Mixing](#camera-bubble--audio-mixing)
   - [Floating Control Bar, Global Hotkeys & Tutorial Aids](#floating-control-bar-global-hotkeys--tutorial-aids)
   - [Case-Friendly Naming, .txt Sidecars & One-Click Sharing](#case-friendly-naming-txt-sidecars--one-click-sharing)
   - [Automatic Crash Recovery](#automatic-crash-recovery)
4. [Lightweight Non-Destructive Editor & Export](#lightweight-non-destructive-editor--export)
5. [Example Use-Cases](#example-use-cases)
6. [Settings & Troubleshooting FAQ](#settings--troubleshooting-faq)
7. [Rebuilding from Source](#rebuilding-from-source)

---

## Installation & Windows SmartScreen Guide

**System Requirements**: Windows 10 or 11 (64-bit). No admin privileges, Python, Node.js, or separate FFmpeg install are required.

1. Download **[`QuickCast-Setup-1.1.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.1.1.exe)** (or **[`QuickCast-Portable-1.1.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.1.1.exe)** to run directly without installing).
2. Double-click the `.exe`.
3. **If Windows Defender SmartScreen appears** (*"Windows protected your PC"* because this open-source binary is unsigned):
   - Click **"More info"**.
   - Click **"Run anyway"**.
4. Complete the per-user setup wizard (`%LOCALAPPDATA%\Programs\QuickCast` — **no UAC admin prompt required**).
5. Launch **QuickCast** from your Windows **Start Menu** or Desktop shortcut.

Or download and run directly from PowerShell:

```powershell
curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.1.1.exe; .\QuickCast-Setup-1.1.1.exe
```

### Local Storage & Clean Uninstall

| Item | Windows Path | Notes |
| :--- | :--- | :--- |
| Saved recordings & sidecars | `%USERPROFILE%\Videos\QuickCast` | Configurable in **Settings → Save folder** |
| Installed application | `%LOCALAPPDATA%\Programs\QuickCast` | Includes bundled `resources\bin\ffmpeg.exe` |
| Settings, thumbnails, crash recovery | `%APPDATA%\quickcast` | Local JSON only; strict CSP `connect-src 'none'` |
| Uninstall | **Settings → Apps → Installed apps → QuickCast** | Clean uninstall; leaves your saved MP4 videos untouched |

---

## First Run & 3-Second Setup Self-Test

- **Welcome Banner**: First launch displays a 3-step summary (*Pick a source → Press Record → Trim, blur, and share*) and shows your local recordings folder. Reopen anytime via **Settings → Show welcome guide**.
- **Zero-Setup Home Screen**: Opens straight to one large **Record** button with your last-used settings already applied.
- **"Test my setup" (3s Mic & Camera Check)**: Records a 3-second test clip using your selected microphone and webcam and plays it straight back so you can verify audio and framing before a long recording. Test clips are temporary and never clutter your Library.

---

## Recording Features

### Capture Sources & Quality

- **Full Display**: Defaults to your primary monitor automatically. When multiple monitors are connected, click **Choose** to pick any monitor from live thumbnails.
- **Application Window**: Select a single window from a live thumbnail picker. QuickCast follows the window smoothly if you **move or resize** it mid-recording. If the recorded window closes mid-recording, QuickCast stops gracefully and saves everything captured up to that moment.
- **Region**: Drag a cropped rectangle over any part of your screen with a live pixel size readout.
- **Quality & Frame Rate**: **1080p** or **720p** at **30 fps** or **60 fps**, with automatic GPU hardware encoding (NVENC / QuickSync / AMF) and CPU fallback.

### One-Click & Custom Presets

| Preset | Source | Quality | Audio & Camera | Best For |
| :--- | :--- | :--- | :--- | :--- |
| **Bug report** | App Window | 1080p | Computer audio **ON**, Mic ON, Camera OFF | App bugs, UI glitches, and audio alerts for issue trackers |
| **Tutorial / how-to** | Full Display | 1080p | Mic ON, Camera bubble **ON**, Click ring **ON**, Countdown **ON** | Product walkthroughs, onboarding, and feature demos |
| **Quick share** | Full Display | 720p compact | Mic ON, Computer audio OFF, Camera OFF | Smallest file size for fast chat or email sharing |
| **Custom presets** | Any | Any | Saved via **Save current as preset** | Repeatable personal or team workflows |

### Camera Bubble & Audio Mixing

- **Draggable Camera Bubble (with Live Preview)**: Appears in an always-on-top, transparent circular window with a subtle blue ring as soon as Camera is turned on so you can frame and position it before pressing Record, and is **composited directly into the saved MP4**. Supports sizes **S / M / L**, **Mirror** toggle, corner presets, free dragging, and mid-recording hide/show.
- **Microphone & Computer Audio**: Includes a microphone selector, live input level meter, mute toggle, and **Include computer audio** (Windows WASAPI loopback capture) to mix system/call audio with your mic. Missing mic or camera devices trigger a plain-language notice while still allowing screen-only capture.

### Floating Control Bar, Global Hotkeys & Tutorial Aids

After an optional **3-second countdown**, QuickCast minimizes and displays a draggable **Floating Control Bar** (excluded from screen capture on Windows 10 and 11):

| Shortcut / Control | Action | Notes |
| :--- | :--- | :--- |
| `Ctrl + Shift + R` | Start / Stop Recording | Works while any external app is focused |
| `Ctrl + Shift + P` | Pause / Resume | Produces **one continuous MP4** with no split clips |
| `Ctrl + Shift + M` | Drop Chapter Marker | Appears in the Editor and embeds as MP4 chapters |
| `Ctrl + Shift + D` | Toggle Draw Mode | Annotate on screen with Pen, Arrow, Box, or Laser Fade |
| Control Bar Buttons | Timer, Pause, Mic Mute, Cam Show/Hide, Draw, `+ Chapter`, Stop | Active dot and Stop button turn red strictly while recording |

- **Mouse-click highlight ring**: Animated blue and white ripple drawn into the video on left/right clicks.
- **Keystroke overlay**: Displays shortcut combos (`Ctrl+S`, `Alt+Tab`, `F1`–`F12`, `Enter`, `Esc`) as a subtle dark pill without logging plain typed text/passwords.

### Case-Friendly Naming, .txt Sidecars & One-Click Sharing

Entering an optional **Case, ticket, or project ID** (e.g., `Case-104`) names the recording `<ID> - QuickCast YYYY-MM-DD HHmm.mp4` (or `QuickCast YYYY-MM-DD HHmm.mp4` without an ID) and writes a matching `.txt` sidecar containing:

- Case / Ticket / Project ID
- Local & ISO recording timestamp
- Duration
- Recorded window/display title
- Resolution & frame rate

From the post-recording view or **Recordings** cards (searchable by file name, Case ID, or source window), use:
- **Copy video file**: Places the MP4 directly on the Windows clipboard (`FileDropList`) so `Ctrl+V` attaches the video inside desktop chat apps, email clients, or File Explorer.
- **Copy file path** / **Open folder** / **Rename** / **Delete** (with confirmation).

### Automatic Crash Recovery

Chunks are streamed every 1 second and flushed to `%APPDATA%\quickcast\recovery\`. If QuickCast or Windows closes unexpectedly mid-recording, relaunching offers **Recover MP4** to repair and save the partial recording.

---

## Lightweight Non-Destructive Editor & Export

Your original recording is never modified. Exporting writes a new file with `- edited` appended using bundled FFmpeg.

- **Trim**: Drag **Trim start / End** handles on the timeline or enter exact seconds; preview playback respects the trimmed range.
- **Middle Cuts**: Mark ranges with **Set In** / **Set Out** and click **Cut selection** (multiple cuts supported, with **Undo last cut** and **Reset all edits**).
- **Auto-Trim Pauses**: Click **Auto-trim pauses** (default threshold `1.5s`) to scan silent stretches via FFmpeg `silencedetect`, preview total time saved, and **Apply** or **Discard**.
- **Timeline Waveform & Hover Timestamp**: Shows the audio waveform along the timeline track and a hover timestamp tooltip to help you spot pauses and speech before cutting.
- **Blur Sensitive Content**: Click **Draw blur region**, set `From` / `To` seconds, and drag rectangles directly over tokens, customer names, hostnames, or local file paths. Active blur boxes can be moved or resized directly on the video preview.
- **Chapters & Import**: Add, jump to, rename, or delete chapter markers embedded into exported MP4s, and import external `.mp4` files via **Import MP4** or drag-and-drop.

| Export Preset | Format | Notes |
| :--- | :--- | :--- |
| **Standard HD (1080p MP4 — chat & web)** | 1080p MP4 | Uses fast stream-copy when edits are a single trim with no blurs; re-encodes cleanly when cuts or blurs exist |
| **For email (720p MP4, target < 10 MB)** | 720p MP4 (&lt; 10 MB) | Targets under 10 MB automatically and warns if the clip is too long to fit |
| **Animated GIF (selection 15s or less)** | `.gif` (≤ 15s selection) | Palette-optimized looping GIF for issue trackers, documentation, wikis, and chat |

---

## Example Use-Cases

### 1. Reproducing a Software Bug for an Issue Tracker or Support Ticket
1. Select the **Bug report** preset (App Window, 1080p, Computer audio ON, Camera OFF) and choose the application window.
2. Enter your ticket ID (e.g., `Case-104`) in **Case, ticket, or project ID**.
3. Record the reproduction (`Ctrl+Shift+R`). Pause with `Ctrl+Shift+P` while waiting on slow builds or tests so the output stays one concise MP4.
4. In the Editor, draw a timed **Blur region** over any API key or private path if needed, then attach both the `.mp4` and `.txt` sidecar to your issue.

### 2. Onboarding Guide or Feature Walkthrough
1. Click the **Tutorial / how-to** preset (Full Display, Camera bubble ON, Click-highlight ring ON, 3s Countdown ON) and optionally enable **Keystroke overlay**.
2. Run **Test my setup** (3s check) and drag the camera bubble to a clear corner.
3. Record and press `Ctrl+Shift+M` at each workflow milestone to drop chapter markers.
4. Use **Auto-trim pauses** (`1.5s`) in the Editor, give each chapter a descriptive name, and export with **Standard HD (1080p MP4 — chat & web)**.

### 3. Quick Async Code or Design Review in Chat
1. Click **Quick share** (720p compact file, camera off) and record (`Ctrl+Shift+R`).
2. Stop (`Ctrl+Shift+R`), optionally trim the start/end, and click **Copy video file**.
3. Switch to your desktop chat client (Slack, Microsoft Teams, Discord, etc.) and press `Ctrl+V` directly in the compose box.

### 4. Sharing a Redacted Clip Over Email (< 10 MB)
1. Use **Cut selection** in the Editor to remove long compile, install, or download waits.
2. Add **Blur regions** over sensitive strings or internal hostnames for the timestamps where they appear.
3. Choose **For email (720p MP4, target < 10 MB)** and click **Export edited MP4**.

### 5. Looping Animated GIF for Docs & Chat
1. Open your recording in the Editor and trim/cut the selection down to **15 seconds or less**.
2. Choose **Animated GIF (selection 15s or less)** and click **Export GIF**.
3. Drop the `- edited.gif` file straight into docs, wikis, or chat messages.

---

## Settings & Troubleshooting FAQ

- **No mic or camera detected**: QuickCast notifies you clearly and lets you proceed with screen-only recording.
- **No computer audio captured**: Ensure **Include computer audio** is enabled before starting (or select **Bug report**).
- **Double bubble or control bar visible?**: Make sure Windows 10 is fully up to date (or use Windows 11) so Windows capture exclusion works properly.
- **Autostart & Updates**: QuickCast never autostarts with Windows and never phones home in the background. Use the manual **Check for updates** button in **Settings** whenever you want to check for a newer release.

---

## Rebuilding from Source

```bash
npm install
npm run test:unit
npm run test:verify
npm run dist
```

`npm run dist` stages the Windows x64 `ffmpeg.exe` binary via `scripts/ensure-win-ffmpeg.js`, keeps only `en-US` Chromium locales, excludes `node_modules/` from `app.asar`, and builds `dist/QuickCast-Setup-1.1.1.exe` and `dist/QuickCast-Portable-1.1.1.exe`.
