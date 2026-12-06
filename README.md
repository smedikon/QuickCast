# QuickCast — Free, Local Screen & Camera Recorder

**QuickCast** (`v1.2.1`) is a free, open-source, 100% local desktop screen and camera recorder for **macOS 13+** (Universal Apple silicon + Intel) and **Windows 10 / 11 (x64)**. Record bug reports, product demos, and walkthroughs with a custom region selector, live camera bubble preview, on-screen drawing annotations (4 colors + Laser Fade), customizable global hotkeys, 60 fps hardware-accelerated capture, and a built-in non-destructive MP4 and GIF editor.

No accounts, no cloud uploads, no telemetry, and zero network calls — everything stays on your machine.

---

## Downloads & Documentation

### 1-Click Direct Downloads (`v1.2.1`)

| Platform | Installer / Archive | Notes |
| :--- | :--- | :--- |
| **macOS 13+ (Universal)** | **[`QuickCast-1.2.1-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-1.2.1-universal.dmg)** | Apple silicon + Intel disk image |
| **macOS 13+ (Universal)** | **[`QuickCast-1.2.1-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-1.2.1-universal.zip)** | Universal `.app` zip archive |
| **Windows 10 / 11 (x64)** | **[`QuickCast-Setup-1.2.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.2.1.exe)** | Per-user NSIS installer (no admin required) |
| **Windows 10 / 11 (x64)** | **[`QuickCast-Portable-1.2.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.2.1.exe)** | Single-file portable executable |

- **[Live Website & Interactive Docs](https://smedikon.github.io/QuickCast/)** — auto-detects macOS/Windows, 1-click downloads, install commands, interactive workbench preview, and workflows
- **[Full User Guide (`docs/DOCUMENTATION.md`)](docs/DOCUMENTATION.md)** — macOS & Windows screenshots, architecture and workflow diagrams, permissions & SmartScreen setup, and usage playbooks
- **[Design System (`DESIGN.md`)](DESIGN.md)** · **[Contributing Guide (`CONTRIBUTING.md`)](CONTRIBUTING.md)** · **[MIT License](LICENSE)**

---

## What's New in v1.2.1

1. **Unified macOS & Windows Codebase**: One cross-platform Electron architecture with OS-native capture, audio, hardware encoding, and clipboard bridges.
2. **Custom Region Capture**: Choose **Full Display**, **App Window**, or **Region** on the capture deck to drag-select any area of your screen with live width and height dimensions (`Esc` to cancel, Enter or mouse release to confirm).
3. **Live Pre-Recording Camera Bubble Preview**: Turning Camera **ON** opens the draggable circular webcam bubble right away so you can frame and position it before pressing Record, and keeps its exact position when recording begins.
4. **Customizable Global Hotkeys**: Rebind Start/Stop (`⌘⇧R` / `Ctrl+Shift+R`), Pause/Resume (`⌘⇧P` / `Ctrl+Shift+P`), Chapter Marker (`⌘⇧M` / `Ctrl+Shift+M`), and Draw Mode (`⌘⇧D` / `Ctrl+Shift+D`) shortcuts in **Settings** with conflict detection and **Reset Defaults**.
5. **60 fps Hardware Encoding**: Switch between **30 fps** and **60 fps** right on the recording deck, backed by **Apple VideoToolbox** on macOS and **NVIDIA NVENC / Intel Quick Sync / AMD AMF** on Windows with automatic CPU fallback.
6. **On-Screen Annotations While Recording**: Press `⌘⇧D` / `Ctrl+Shift+D` or click **Draw** on the floating control bar to open the bottom annotation toolbar with **Pen**, **Arrow**, **Box**, **4 color swatches** (Amber, Red, Blue, White), **Laser Fade** auto-fading strokes, **Undo**, **Clear**, and **Done (`Esc`)**.
7. **Editor & Library Upgrades**: Audio waveform, hover timecode, Set In/Out cut buttons, Copy file path, draggable/resizable timed blur handles, Save Folder auto-sync, **Import MP4** / drag-and-drop, and unsaved-edits guard.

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

- **Direct Download**: Download [`QuickCast-1.2.1-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-1.2.1-universal.dmg) or [`QuickCast-1.2.1-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-1.2.1-universal.zip) and move **QuickCast.app** into **Applications**.
- **Homebrew Cask**:
  ```bash
  brew tap smedikon/tap
  brew trust smedikon/tap
  brew install --cask smedikon/tap/quickcast
  ```
- **Verified Shell Script**:
  ```bash
  curl -fsSL https://raw.githubusercontent.com/smedikon/QuickCast/main/install.sh | bash
  ```
- **First-Open Gatekeeper Note**: For ad-hoc signed builds, right-click **QuickCast.app** in **Applications** → **Open** (or use **System Settings → Privacy & Security → Open Anyway**). On first launch, grant **Screen Recording** in the **macOS Permissions Check** panel (`docs/screenshots/mac/permissions-modal.png`).

### Windows 10 / 11 (x64)

- **NSIS Installer (Recommended)**: Download [`QuickCast-Setup-1.2.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.2.1.exe) — installs per-user without admin rights.
- **Portable**: Download [`QuickCast-Portable-1.2.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-1.2.1.exe) — runs directly with no installation.
- **PowerShell**:
  ```powershell
  curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-1.2.1.exe; .\QuickCast-Setup-1.2.1.exe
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
