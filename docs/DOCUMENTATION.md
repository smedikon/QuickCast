# QuickCast — User & Architecture Guide (`v2.0.3`)

> **100% Local, Zero-Network Screen & Camera Recorder for macOS 13+ & Windows 10/11**  
> Universal macOS (`Apple silicon` + `Intel`) & Windows `x64` · 30 fps & 60 fps · Hardware Encoding (`VideoToolbox` / `NVENC·QSV·AMF`) · Non-destructive MP4 & GIF Editor  

---

## Table of Contents

- **[Guide Mode (Smart Capture) (`GUIDE_MODE.md`)](../GUIDE_MODE.md)** — click-to-guide capture, Route A/B/C processing, and HTML/PDF/Markdown/`SKILL.md` exports

1. [Visual Interface Tour](#1-visual-interface-tour)
2. [Local Capture & Editing Pipeline](#2-local-capture--editing-pipeline)
3. [Installation & Platform Setup](#3-installation--platform-setup)
4. [v2.0.3 Feature Reference](#4-v203-feature-reference)
5. [5 Practical Workflows](#5-5-practical-workflows)
6. [Quick Reference & Output Specs](#6-quick-reference--output-specs)
7. [Keyboard Shortcuts & Troubleshooting](#7-keyboard-shortcuts--troubleshooting)

---

## 1. Visual Interface Tour

QuickCast uses a dark graphite console interface designed for clarity during recording and editing: stepped graphite surfaces divided by crisp hairline borders, warm amber for primary actions, cool blue for active hardware and source settings, and vermilion reserved strictly for live recording and **Stop**.

### Home Workbench (Idle State)

Three functional bays sit side-by-side in one instrument deck: **Transport & Tally Aperture** (left), **Full Display / App Window / Region Source Picker** (center, with native app names and icons, multi-monitor region selection, hover preview, and an explicit **Preview** outline toggle), and **Microphone, Camera Bubble & Capture Aids** (right), followed by **Recording Presets** and **Recent Recordings** (which automatically syncs with your Save Folder, including `YYYY-MM-DD` subfolders, and supports **Import MP4** and drag-and-drop).

**macOS Workbench**

![QuickCast macOS Main Window Idle](screenshots/mac/main-window-idle.png)

**Windows Workbench**

![QuickCast Windows Main Window Idle](screenshots/win/main-window-idle.png)

### Live Recording State, Camera Preview & Floating Control Bar

Turning **Camera** ON opens the draggable circular webcam bubble immediately on the home screen so you can frame and position it before pressing Record. At idle, no capture outline clutters your screen — hover any source thumbnail or click **Preview** in the **Capture source** panel to preview the exact target border in dashed amber (it clears automatically when you move off the card, toggle **Preview** off, change selection, or start recording). Pressing **Start recording** keeps your camera bubble position, displays the dashed amber border during the countdown, shifts the Tally Aperture and target outline to live solid vermilion `Recording` state (switching to dashed amber when paused and hiding on stop), and opens the always-on-top **Floating Control Bar** across full-screen apps—including **Draw** for live on-screen annotations.

![QuickCast Active Recording State](screenshots/mac/main-window-recording.png)

![QuickCast Floating Control Bar](screenshots/mac/floating-controlbar.png)

### Non-Destructive Lightweight Editor

Stopping a capture (or clicking or dropping any `.mp4` into **Recent recordings**) opens the Editor without modifying your original file. Inspect the **audio waveform** and **hover timecode**, drag directly on the timeline to select one or more kept sections (`Shift+drag` to add another, drag handles to adjust, or delete a section), or use **Trim start / end**, **Set In / Set Out**, **Cut selection**, and **Auto-trim pauses** on the same timeline. Multiple selected sections export chronologically as **one joined MP4 or GIF**. You can also drag and resize timed **Blur regions** directly on the video preview, edit **Chapter markers**, and export to **Standard HD MP4 (1080p)**, **Email MP4 (720p, under 10 MB)**, or **Animated GIF (up to 15s)**. An **unsaved-edits guard** warns before leaving if you have unexported changes.

![QuickCast Editor View](screenshots/mac/editor-view.png)

### Permissions & Settings Panels

![QuickCast macOS Permissions Panel](screenshots/mac/permissions-modal.png)

![QuickCast Settings Panel](screenshots/mac/settings-modal.png)

---

## 2. Local Capture & Editing Pipeline

Everything runs locally on your machine—no external cloud servers, no telemetry, and zero network requests.

![QuickCast Local Architecture Diagram](diagrams/architecture.svg)

### Capture-to-Share Workflow

1. **Preset, Source & Frame Rate**: Pick a preset (`Bug report`, `Tutorial / how-to`, `Quick share`, or custom), choose **Full Display**, **App Window**, or **Region** (drag-select with live `W x H` dimensions), set **30 fps** or **60 fps**, and optionally preview your circular camera bubble or run the 3-second **Test my setup** check.
2. **Crash-Safe Capture & Live Annotations**: QuickCast composites your display, window, or cropped region with your camera bubble, optional click highlights, shortcut keystroke badges, and live **Draw** annotations (**Pen**, **Arrow**, **Box**, or **Laser Fade**), flushing 1-second chunks safely to disk so an unexpected interruption can be recovered on next launch.
3. **Hardware-Accelerated Finalization**: On **Stop**, QuickCast packages a standard MP4 using **Apple VideoToolbox** (macOS) or **NVIDIA NVENC / Intel Quick Sync / AMD AMF** (Windows) with automatic CPU fallback when needed, embeds chapter markers, and writes a matching `.txt` sidecar file when a Case ID is entered.
4. **Non-Destructive Edit & Instant File Paste**: Trim, cut pauses, or drag-and-resize timed blur boxes to export a new `- edited.mp4` or `- clip.gif`, or click **Copy video file** to paste (`⌘V` on macOS via `NSPasteboard`, `Ctrl+V` on Windows via PowerShell `FileDropList`) straight into chat apps, email, issue trackers, Finder, or Explorer.

![QuickCast Capture to Share Workflow](diagrams/workflow.svg)

---

## 3. Installation & Platform Setup

### 1-Click Direct Downloads (`v2.0.3`)

- **macOS Universal `.dmg`**: [`QuickCast-2.0.3-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.3-universal.dmg)
- **macOS Universal `.zip`**: [`QuickCast-2.0.3-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.3-universal.zip)
- **Windows Setup `.exe` (NSIS per-user)**: [`QuickCast-Setup-2.0.3.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-2.0.3.exe)
- **Windows Portable `.exe`**: [`QuickCast-Portable-2.0.3.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-2.0.3.exe)

### macOS: Homebrew, Shell Script & Permissions

```bash
brew tap smedikon/tap && (brew trust smedikon/tap 2>/dev/null || true) && brew reinstall --cask --force smedikon/tap/quickcast
```

Or via verified shell script:

```bash
curl -fsSL https://raw.githubusercontent.com/smedikon/QuickCast/main/install.sh | bash
```

> **macOS 15+ Gatekeeper note for browser `.dmg`/`.zip` downloads**: Installing via Homebrew, `install.sh`, or QuickCast's in-app **Download & Update** clears `com.apple.quarantine` automatically. If you downloaded `.dmg`/`.zip` via a web browser and macOS shows **Move to Trash / Done**, click **Done** → open **System Settings → Privacy & Security → Open Anyway**, or run `xattr -dr com.apple.quarantine /Applications/QuickCast.app`.

| Permission | macOS System Settings Path | Required? | Fallback Behavior if Missing |
| :--- | :--- | :--- | :--- |
| **Screen Recording** | `System Settings → Privacy & Security → Screen Recording` | Required for video | App opens cleanly, highlights missing status, and offers **Relaunch QuickCast** when macOS requires a restart. |
| **Camera** | `System Settings → Privacy & Security → Camera` | Optional | Screen-only recording works normally with the camera bubble disabled. |
| **Microphone** | `System Settings → Privacy & Security → Microphone` | Optional | Silent screen or system-audio-only recording works normally. |
| **Accessibility** | `System Settings → Privacy & Security → Accessibility` | Optional | Needed only for mouse click highlights and keystroke overlay badges. |

### Windows: PowerShell, SmartScreen & WASAPI Audio

```powershell
curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-2.0.3.exe; .\QuickCast-Setup-2.0.3.exe
```

- **SmartScreen**: Unsigned open-source builds may trigger Windows SmartScreen on first launch; click **More info → Run anyway** or verify checksums against `SHA256SUMS.txt`.
- **System Audio**: Uses native **Windows WASAPI loopback** with zero virtual audio drivers needed.

### Updating QuickCast

- Open **Settings** (Advanced Settings) and click **Check for updates** — QuickCast checks the latest published GitHub Release (`smedikon/QuickCast`).
- **Update available:** displays `Update available: vX.Y.Z` and an update banner with the version, installer filename/size (*"verified with SHA-256 before install"*), **Download & Update** (downloads, verifies SHA-256, installs, and relaunches), and **Release notes**.
- **Up to date or failed check:** displays green `Up to date (vX.Y.Z)` when current, or a clear red error banner (**Could not check for updates**) explaining what failed with **Retry** and **Open Releases** fallback buttons — never implying you are up to date when a check fails.
- **Missing platform asset:** if a new release has no direct installer for your OS, displays an amber warning banner with **Open Releases**.
- **Manual fallback:** download the latest installer directly from the [GitHub Releases page](https://github.com/smedikon/QuickCast/releases/latest).

---

## 4. v2.0.3 Feature Reference

- **Intentional Capture Target Outline State Machine**: The click-through, capture-excluded border (`NSWindowSharingNone` on macOS, `WDA_EXCLUDEFROMCAPTURE` on Windows) never appears while idle or on window focus. It shows only on picker thumbnail hover, via the explicit **Preview** button (which resets on toggle-off, selection change, or recording start), during countdown, while recording (solid vermilion, tracking window moves and resizes across displays), and while paused (dashed amber) — hiding cleanly while the region selector is open, when a target is minimized, or on stop/finalize, and never outlining QuickCast-owned windows.
- **Native App Window Picker (macOS & Windows)**: Matches live `desktopCapturer` thumbnails by window ID against native window enumeration (`quickcast-mac-helper list-windows` on macOS; `qc-input-helper.exe --list-windows` on Windows), displaying each window's app icon, primary owning app name, and secondary window title while excluding QuickCast's own windows and falling back safely to Electron-only enumeration if a helper is unavailable.
- **Unified True-Frame Capture Geometry**: Capture crop, target outline, and region defaults share one tested geometry engine (`src/shared/region-geometry.js`) driven by native shadow-excluded window bounds (`kCGWindowBounds` on macOS; `DWMWA_EXTENDED_FRAME_BOUNDS` + shadow-inset stripping on Windows), aligning full-display overlays at exact display bounds (`enableLargerThanScreen: true` on macOS + post-create `setBounds` on Windows mixed-DPI) so outline rect, capture rect, and true window frame agree within `<= 2 px` across `1×`, `1.25×`, `1.5×`, and `2×` displays.
- **Permanent Capture-Core Test Matrix**: Automated unit regression suite, live native-helper integration tests (`npm run test:integration`) running on both `macos-latest` and `windows-latest` CI, end-to-end recording dimension & edge smoke tests (`npm run test:e2e-recording`), and the permanent multi-monitor hardware checklist ([`docs/verification/capture-core-checklist.md`](verification/capture-core-checklist.md)).
- **Clearer Update Check Error Handling**: **Check for updates** shows a clear error banner explaining what went wrong — with **Retry** and **Open Releases** fallback buttons — whenever a check fails (network error, timeout, rate limit, or bad response) instead of implying you're up to date, and honestly reports when a release does not include a direct installer for your platform.
- **Guide Mode (Smart Capture)**: Click-to-guide tutorial recorder alongside video recording — captures global clicks with `960×640` cropped marked screenshots, auto-blurs password fields, preserves immutable raw click history (`All Clicks`) alongside `Smart Steps`, supports Local Heuristics (Route A), AI Prompt Bundle (Route B), and optional user-key AI (Route C via OS Keychain), and exports SharePoint-ready HTML, PDF, Markdown `.zip`, and `SKILL.md`. See [`GUIDE_MODE.md`](../GUIDE_MODE.md).

- **Multi-Monitor & Cross-Display Region Capture**: Coordinated per-display two-phase **Draw → Adjust Mode** selector across all connected monitors, supporting negative-origin displays, mixed-DPI compositing, regions spanning two or more displays, live display hot-plug connect/disconnect reconciliation, 8 resize handles, drag-to-move, keyboard nudge (`Arrow` 1px / `Shift+Arrow` 10px), floating Region HUD with editable `X, Y, W, H` inputs, aspect presets (`Free`, `16:9`, `4:3`, `1:1`), fixed resolution presets (`1280x720`, `1920x1080`), inline `X, Y, W, H` inputs on the Main Workbench, and per-display region memory.
- **Interactive Multi-Section Timeline Trimming**: Click-drag directly on the Editor timeline to select one or more kept sections (`Shift+drag` to add another, drag handles to resize, click `×` or press `Delete` to remove, plus `I`/`O`/`[`/`]` shortcuts). Coexists seamlessly with **Trim start / end**, **Set In / Set Out**, **Cut selection**, and **Auto-trim pauses**, exporting chronologically as one joined MP4 or GIF.
- **Optional Date-Based Folder Organization**: **Settings → Advanced settings → Organize recordings into date folders** (off by default) saves new recordings and `.txt` sidecars under `<saveFolder>/YYYY-MM-DD/` using the recording's local start date without moving existing files, while **Sync & Refresh** discovers MP4s in both root and `YYYY-MM-DD` subfolders.
- **Windows App-Window Recording Stability & Clean Exit**: Normalized HWND matching in `win32.getWindowInfo()`, omitted `150×150` thumbnail rendering during liveness polls, and added 2-miss hysteresis for uncertain/minimized misses so Windows app-window recordings never stop prematurely at ~1.2s. Closing QuickCast also destroys all auxiliary windows, stops input monitors, aborts active exports/updates, kills active FFmpeg child processes, releases `<video>` handles on `beforeunload`, and restores/recreates the main window on relaunch.
- **Non-Destructive Editor Video Crop (MP4 + GIF)**: Toggle **Crop frame** in the Editor to drag/resize an interactive 8-handle crop frame with aspect presets (`Original`, `16:9`, `4:3`, `1:1`) and live pixel readout across both MP4 and GIF exports, keeping timed blur regions aligned in source coordinates.
- **Direct In-App Updates (macOS & Windows)**: Open **Settings → Check for updates** and click **Download & Update** to download, verify SHA-256 checksums, install, and relaunch directly.
- **Native In-Process macOS TCC Registration & Update Cleanup**: Clicking **Request** for Screen Recording invokes `CGRequestScreenCaptureAccess()` and `ScreenCaptureKit` directly inside `QuickCast.app` (`quickcast-tcc.node`). When updating an ad-hoc signed build (`Signature=adhoc`) via the in-app updater or `install.sh`, QuickCast automatically runs `tccutil reset ScreenCapture com.quickcast.mac` so macOS doesn't keep a stale binary-hash toggle, and offers a 1-click **Reset & Re-request** button in the Permissions panel. (Signing releases with an Apple Developer ID certificate makes macOS TCC grants persist permanently across updates; Windows requires no permission re-grant on update.)

- **Unified Cross-Platform Architecture**: Shared Electron capture, compositor, editor, and FFmpeg pipeline with OS-native bridges (`quickcast-mac-helper` / `NSPasteboard` / `VideoToolbox` on macOS; `WASAPI` / `FileDropList` / `NVENC·QSV·AMF` on Windows).
- **Live Pre-Recording Camera Bubble Preview**: Toggle **Camera** ON on the home deck to preview and position the circular camera bubble before recording starts.
- **60 fps Hardware Encoding**: Toggle **30 fps** or **60 fps** on the home deck, with **Auto** hardware encoding and automatic CPU fallback.
- **On-Screen Annotations While Recording**: Click **Draw** on the floating control bar (or press `⌘⇧D` / `Ctrl+Shift+D`) to annotate live with **Pen**, **Arrow**, **Box**, or **Laser Fade**, **Undo**, **Clear**, and `Esc` click-through.
- **Customizable Global Hotkeys**: Rebind **Start/Stop**, **Pause/Resume**, **Chapter Marker**, and **Draw** in **Settings** with conflict checking and **Reset Defaults**.
- **Editor Waveform, Hover Timecode & Interactive Blur**: Inspect audio amplitude peaks, hover for exact timestamps, move/resize timed blur boxes directly on the preview, auto-trim silent pauses, and import/drop external `.mp4` clips.

---

## 5. 5 Practical Workflows

### Workflow 1: Bug Reproduction (`ISSUE-4821`)
1. Select the **Bug report** preset (switches to **App Window**, `1080p`, computer audio ON where available).
2. Pick the target application window (or switch to **Region** to isolate a specific panel).
3. Enter `ISSUE-4821` in **Case or project ID**, press `⌘⇧R` (`Ctrl+Shift+R` on Windows), reproduce the issue, and stop.
4. Click **Copy video file** and paste (`⌘V` / `Ctrl+V`) straight into your issue tracker or chat, alongside the matching `.txt` metadata sidecar.

### Workflow 2: Guided Walkthrough with Pre-Positioned Camera & Live Annotations
1. Select **Tutorial / how-to** (full screen, camera bubble ON, click highlights ON, 3s countdown ON).
2. Drag the live camera bubble preview to the best corner before pressing Record.
3. During recording, click **Draw** on the floating bar to circle UI elements with **Box** or **Arrow**, or use **Laser Fade** to point while speaking, then press `Esc` to resume clicking.
4. Drop chapter markers with `⌘⇧M` (`Ctrl+Shift+M` on Windows) at each step and rename them in the Editor.

### Workflow 3: Redacting Sensitive Data with Interactive Timed Blur
1. Open any recording in the **Editor** and use the **audio waveform** and **hover timecode** to locate the exact moment sensitive text appears.
2. Click **Draw blur region**, drag a box over the preview, and use the corner/edge handles to move or resize it.
3. Fine-tune **From** and **To** seconds and export **Standard HD MP4 (1080p)**—your original `.mp4` remains untouched.

### Workflow 4: Sub-10 MB Email Clip with Auto-Trim Pauses
1. In the Editor's **Cuts & auto-trim pauses** panel, set **Min pause (s)** to `1.5` and click **Auto-trim pauses**.
2. Review the detected silent intervals, click **Apply pauses as cuts**, and trim any extra intro/outro handles.
3. Click **Export Email MP4 (720p, under 10 MB)** to produce a compact clip sized to fit under `10 MB`.

### Workflow 5: Short Animated GIF for Documentation & Issue Comments
1. Import or open a clip in the **Editor** and drag the **Trim start** / **Trim end** handles so **Kept** duration is `≤ 15.0s`.
2. Click **Export Animated GIF (up to 15s)** to generate a `12 fps` palette-optimized `.gif` ready to drop into docs or issue comments.

---

## 6. Quick Reference & Output Specs

| Capability | QuickCast v2.0.3 Specification |
| :--- | :--- |
| **Supported OS** | macOS 13+ (Universal Apple silicon + Intel) · Windows 10 / 11 (x64) |
| **Output Format** | MP4 (H.264 + AAC 48 kHz, `30 fps` or `60 fps`, fast-start web playback) |
| **Hardware Encoder** | Apple VideoToolbox (macOS) · NVIDIA NVENC / Intel QSV / AMD AMF (Windows) + CPU fallback |
| **Capture Modes** | Full Display, App Window, Multi-Monitor / Spanning Region (`Adjust Mode`, 8 handles, presets, inline `X/Y/W/H`, per-display memory) + click-through capture-excluded target outline |
| **Live Annotations** | Pen, Arrow, Box, Laser Fade, Undo, Clear, `Esc` click-through toggle |
| **Case ID + Sidecar** | `<ID> - QuickCast YYYY-MM-DD HHmm.mp4` + `.txt` |
| **Default Save Folder** | `~/Movies/QuickCast` (macOS) · `Videos\QuickCast` (Windows), optional `YYYY-MM-DD` date subfolders (Advanced settings, off by default), auto-synced across root + date folders |
| **Editor Capabilities** | Waveform, Hover Timecode, Interactive Multi-Section Drag-Select Trimming (joined MP4/GIF export), Trim, Cuts, Auto-Trim Pauses, Video Crop (MP4 + GIF), Interactive Move/Resize Blur, Chapters, Import/Drop MP4, Unsaved-Edits Guard |

---

## 7. Keyboard Shortcuts & Troubleshooting

| Action | macOS | Windows | Works Globally? |
| :--- | :--- | :--- | :--- |
| Start or Stop recording | `⌘ + ⇧ + R` | `Ctrl + Shift + R` | Yes *(customizable)* |
| Pause or Resume continuous MP4 | `⌘ + ⇧ + P` | `Ctrl + Shift + P` | Yes *(customizable)* |
| Drop a Chapter Marker | `⌘ + ⇧ + M` | `Ctrl + Shift + M` | Yes *(customizable)* |
| Toggle Draw Annotations | `⌘ + ⇧ + D` | `Ctrl + Shift + D` | Yes *(customizable)* |
| Exit Draw mode / Cancel Region | `Esc` | `Esc` | When overlay is active |
| Open Settings | `⌘ + ,` | `Ctrl + ,` | When QuickCast is focused |

### Editor Timeline Shortcuts

| Action | Shortcut | Notes |
| :--- | :--- | :--- |
| Play / Pause | `Space` | Works when Editor is open and no input is focused |
| Seek `-1s` / `+1s` (`-5s` / `+5s` with `Shift`) | `←` / `→` | Scrubs playhead |
| Nudge focused handle `-0.1s` / `+0.1s` (`-1.0s` / `+1.0s` with `Shift`) | `←` / `→` | When a timeline handle is focused |
| Set active section In / Out to playhead | `I` / `O` | Adjusts active section start / end (`>= 0.2s`) |
| Switch previous / next section | `[` / `]` | Selects section and jumps playhead to its start |
| Delete selected section | `Delete` / `Backspace` | Deleting the last section restores the full clip |
| Exit blur/crop mode or clear section selection | `Esc` | Restores default timeline focus |

- **macOS Screen Recording shows "Not Granted" after enabling in System Settings or updating**: Click **Reset & Re-request** on the Permissions panel (to clear any stale ad-hoc build entry), or quit and reopen QuickCast (or click **Relaunch QuickCast**).
- **macOS 13 Ventura computer audio**: Install the free [BlackHole 2ch](https://existential.audio/blackhole/) virtual audio driver; QuickCast detects it automatically as a fallback.
- **Rebuilding from source**: Run `npm install && npm run dist` (produces `.dmg` + `.zip` on macOS, or Setup + Portable `.exe` on Windows). Run `npm test` and `npm run test:acceptance` to verify all automated checks.
