# QuickCast — Free, Local Screen & Camera Recorder

**QuickCast** (`v1.2.5`) is a free, open-source, 100% local desktop screen and camera recorder for **macOS 13+** (Universal Apple silicon + Intel) and **Windows 10 / 11 (x64)**. Record bug reports, product demos, and walkthroughs with a two-phase editable region selector, live camera bubble preview, on-screen drawing annotations (4 colors + Laser Fade), customizable global hotkeys, 60 fps hardware-accelerated capture, direct SHA-256-verified in-app updates, and a built-in non-destructive MP4 and GIF editor with video crop.

No accounts, no cloud uploads, no telemetry, and zero network calls — everything stays on your machine.

---

## Downloads & Documentation

### 1-Click Direct Downloads (`v1.2.5`)

| Platform | Installer / Archive | Notes |
| :--- | :--- | :--- |
| **macOS 13+ (Universal)** | **[`QuickCast-1.2.5-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-1.2.5-universal.dmg)** | Apple silicon + Intel disk image |
| **macOS 13+ (Universal)** | **[`QuickCast-1.2.5-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-1.2.5-universal.zip)** | Universal `.app` zip archive |
| **Windows 10 / 11 (x64)** | **[`QuickCast-Setup-1.2.5.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.2.5.exe)** | Per-user NSIS installer (no admin required) |
| **Windows 10 / 11 (x64)** | **[`QuickCast-Portable-1.2.5.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.2.5.exe)** | Single-file portable executable |

- **[Live Website & Interactive Docs](https://smedikon.github.io/QuickCast/)** — auto-detects macOS/Windows, 1-click downloads, install commands, interactive workbench preview, and workflows
- **[Full User Guide (`docs/DOCUMENTATION.md`)](docs/DOCUMENTATION.md)** — macOS & Windows screenshots, architecture and workflow diagrams, permissions & SmartScreen setup, and usage playbooks
- **[Design System (`DESIGN.md`)](DESIGN.md)** · **[Contributing Guide (`CONTRIBUTING.md`)](CONTRIBUTING.md)** · **[MIT License](LICENSE)**

---

## What's New in v1.2.5

1. **Windows Clean-Exit & Zombie-Relaunch Fix**: Closing QuickCast now cleanly destroys all auxiliary windows (bubble, control bar, countdown, region selector, annotator), stops input monitors, aborts active updates/exports, terminates active FFmpeg child processes, releases `<video>` file handles, and restores/recreates the main window on relaunch.
2. **Two-Phase Editable Capture Region Selector**: Dragging enters **Adjust Mode** (never auto-confirms) with 8 resize handles, drag-to-move, keyboard nudge (`Arrow` 1px / `Shift+Arrow` 10px), floating Region HUD with editable `X, Y, W, H` inputs, aspect presets (`Free`, `16:9`, `4:3`, `1:1`), fixed resolution presets (`1280x720`, `1920x1080`), inline `X, Y, W, H` inputs on the Main Workbench, per-display region memory, and DPI-safe region cropping.
3. **Non-Destructive Editor Video Crop (MP4 + GIF)**: Toggle **Crop frame** in the Editor to drag/resize an interactive 8-handle crop frame with aspect presets (`Original`, `16:9`, `4:3`, `1:1`) and live pixel dimensions across both MP4 and GIF exports, keeping timed blur regions aligned in source coordinates.
4. **Direct In-App Updates & Smoother macOS Permission Updates**: Click **Check for updates** in **Settings** for SHA-256-verified in-app updates (macOS & Windows), native in-process macOS Screen Recording registration (`quickcast-tcc.node`), automatic stale ad-hoc TCC cleanup on update (so you don't need to manually remove QuickCast in System Settings), a 1-click **Reset & Re-request** button, and no permission popups on launch if Screen Recording is already granted (or on Windows).

---

## Visual Overview

**Main Capture Workbench (macOS & Windows)**

![QuickCast Main Window](docs/screenshots/mac/main-window-idle.png)

<details>
<summary>View more screenshots (Windows Workbench, Live Recording, Editor, Floating Control Bar, Permissions, Settings)</summary>

**Windows Workbench**
![QuickCast Windows Main Window](docs/screenshots/win/main-window-idle.png)

**Live Recording State**
![QuickCast Recording State](docs/screenshots/mac/main-window-recording.png)

**Non-Destructive Editor (Waveform, Trim, Cuts &amp; Blur)**
![QuickCast Editor View](docs/screenshots/mac/editor-view.png)

**Capture-Excluded Floating Control Bar**
![QuickCast Floating Control Bar](docs/screenshots/mac/floating-controlbar.png)

**Settings &amp; Global Hotkeys**
![QuickCast Settings Panel](docs/screenshots/mac/settings-modal.png)

</details>

### Local Architecture

![QuickCast Local Architecture Diagram](docs/diagrams/architecture.svg)

---

## Installation

### macOS 13+ (Apple silicon & Intel)

- **Homebrew Cask (Recommended — clears Gatekeeper quarantine automatically)**:
  ```bash
  brew tap smedikon/tap && (brew trust smedikon/tap 2>/dev/null || true) && brew reinstall --cask --force smedikon/tap/quickcast
  ```
  Works cleanly on fresh installs, upgrades, manual DMG overwrites, and even if `QuickCast.app` was previously moved to Trash.
- **Verified Shell Script (Recommended — verifies SHA-256 & clears quarantine automatically)**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/smedikon/QuickCast/main/install.sh | bash
  ```
- **Direct Download**: Download [`QuickCast-1.2.5-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-1.2.5-universal.dmg) or [`QuickCast-1.2.5-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-1.2.5-universal.zip) and move **QuickCast.app** into **Applications**.
- **First-Open Gatekeeper Note (Browser DMG/ZIP downloads)**: Ad-hoc signed open-source builds downloaded via a web browser carry macOS `com.apple.quarantine`. On **macOS 15 Sequoia & macOS 26+**, if macOS shows *"Apple could not verify QuickCast"* with **Move to Trash / Done**: click **Done** (not Move to Trash), then open **System Settings → Privacy & Security → Open Anyway**, or run `xattr -dr com.apple.quarantine /Applications/QuickCast.app` in Terminal. Installing via Homebrew, `install.sh`, or QuickCast's in-app updater avoids this prompt automatically.
- **In-App Updates**: Open **Settings → Check for updates → Download & Update** to install future releases directly.

### Windows 10 / 11 (x64)

- **NSIS Installer (Recommended)**: Download [`QuickCast-Setup-1.2.5.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.2.5.exe) — installs per-user without admin rights.
- **Portable**: Download [`QuickCast-Portable-1.2.5.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.2.5.exe) — runs directly with no installation.
- **PowerShell**:
  ```powershell
  curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.2.5.exe; .\QuickCast-Setup-1.2.5.exe
  ```
- **SmartScreen Note**: Unsigned open-source builds may show Windows SmartScreen on first launch; click **More info → Run anyway** or verify with `SHA256SUMS.txt`. System audio uses native **WASAPI loopback** with no extra drivers required.

---

## Usage & Hotkeys

*(Global hotkeys can be customized in **Settings**.)*

| Action | macOS | Windows | Scope |
| :--- | :--- | :--- | :--- |
| Start or Stop recording | `⌘ + ⇧ + R` | `Ctrl + Shift + R` | Global |
| Pause or Resume (continuous MP4) | `⌘ + ⇧ + P` | `Ctrl + Shift + P` | Global |
| Drop a Chapter Marker | `⌘ + ⇧ + M` | `Ctrl + Shift + M` | Global |
| Toggle Draw Annotations | `⌘ + ⇧ + D` | `Ctrl + Shift + D` | Global |
| Paste copied `.mp4` file | `⌘ + V` | `Ctrl + V` | Any app (`NSPasteboard` / `FileDropList`) |

---

## Rebuilding from Source

Requirements: **Node.js 20+** and `npm` (plus Xcode Command Line Tools on macOS).

```bash
git clone https://github.com/smedikon/QuickCast.git
cd QuickCast
npm install
npm test
npm run test:acceptance
npm run dist
```

- `npm install` runs `scripts/prepare-binaries.js` to stage FFmpeg (and compile the universal Swift helper + icons on macOS).
- `npm run dist` builds the `.dmg` + `.zip` on macOS or the NSIS + Portable `.exe` artifacts on Windows under `dist/`.
