# QuickCast — Free, Local Screen & Camera Recorder

**QuickCast** (`v2.0.1`) is a free, open-source, 100% local desktop screen and camera recorder for **macOS 13+** (Universal Apple silicon + Intel) and **Windows 10 / 11 (x64)**. Record bug reports, product demos, and walkthroughs with a multi-monitor two-phase editable region selector (including cross-display spanning regions), a click-through capture target outline, live camera bubble preview, on-screen drawing annotations (4 colors + Laser Fade), customizable global hotkeys, 60 fps hardware-accelerated capture, optional `YYYY-MM-DD` date-folder organization, direct SHA-256-verified in-app updates, and a built-in non-destructive MP4 and GIF editor with interactive multi-section timeline trimming and video crop.

No accounts, no cloud uploads, no telemetry, and zero network calls — everything stays on your machine.

---

## Downloads & Documentation

### 1-Click Direct Downloads (`v2.0.1`)

| Platform | Installer / Archive | Notes |
| :--- | :--- | :--- |
| **macOS 13+ (Universal)** | **[`QuickCast-2.0.1-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.1-universal.dmg)** | Apple silicon + Intel disk image |
| **macOS 13+ (Universal)** | **[`QuickCast-2.0.1-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.1-universal.zip)** | Universal `.app` zip archive |
| **Windows 10 / 11 (x64)** | **[`QuickCast-Setup-2.0.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-2.0.1.exe)** | Per-user NSIS installer (no admin required) |
| **Windows 10 / 11 (x64)** | **[`QuickCast-Portable-2.0.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-2.0.1.exe)** | Single-file portable executable |

- **[Live Website & Interactive Docs](https://smedikon.github.io/QuickCast/)** — auto-detects macOS/Windows, 1-click downloads, install commands, interactive workbench preview, and workflows
- **[Guide Mode (Smart Capture) (`GUIDE_MODE.md`)](GUIDE_MODE.md)** — click-to-guide capture, privacy auto-redaction, Route A/B/C distillation, SharePoint HTML/PDF/Markdown/`SKILL.md` exports, and architecture graph
- **[Full User Guide (`docs/DOCUMENTATION.md`)](docs/DOCUMENTATION.md)** — macOS & Windows screenshots, architecture and workflow diagrams, permissions & SmartScreen setup, and usage playbooks
- **[Design System (`DESIGN.md`)](DESIGN.md)** · **[Contributing Guide (`CONTRIBUTING.md`)](CONTRIBUTING.md)** · **[MIT License](LICENSE)**

---

## What's New in v2.0.1

1. **Guide Mode (Smart Capture)**: Click-to-guide tutorial recorder alongside video recording — captures global clicks with `960×640` cropped marked screenshots, auto-blurs password fields, keeps immutable raw click history (`All Clicks`) alongside `Smart Steps`, supports Local Heuristics (Route A), AI Prompt Bundle (Route B), and optional user-key AI (Route C via OS Keychain), and exports to SharePoint-ready HTML, PDF, Markdown `.zip`, and `SKILL.md`. See [`GUIDE_MODE.md`](GUIDE_MODE.md).
2. **First Published Release Since 1.2.5 & In-App Updates**: **Check for updates** could not find 2.0 because 2.0 was never published to GitHub Releases. `v2.0.1` is the first published release since `1.2.5` — delivering Guide Mode, multi-monitor capture, interactive timeline trimming, and date folders to existing installs — and updating now works as described.
3. **Multi-Monitor & Cross-Display Region Capture**: Coordinated per-display two-phase **Draw → Adjust Mode** selector across all connected monitors, supporting negative-origin displays, mixed-DPI compositing, regions spanning two or more displays, live display hot-plug reconciliation, 8 resize handles, aspect/resolution presets, inline `X, Y, W, H` inputs, and per-display region memory.
4. **Visual Capture Target Outline**: High-contrast, click-through, capture-excluded border around the selected screen, region (with internal monitor seams suppressed), or app window — previewed in dashed amber when focused, solid vermilion while recording, tracking window moves and resizes across displays, and hiding when minimized.
5. **Interactive Multi-Section Timeline Trimming & Video Crop**: Click-drag directly on the Editor timeline to select one or more kept sections (`Shift+drag` to add another, drag handles to resize, click `×` or press `Delete` to remove, plus `I`/`O`/`[`/`]` shortcuts), coexisting with Trim start/end inputs, `Set In`/`Set Out`, `Cut selection`, and `Auto-trim pauses` and exporting chronologically as one joined MP4 or GIF — alongside non-destructive 8-handle MP4 and GIF video crop.
6. **Optional Date-Based Folder Organization**: New **Settings → Advanced settings** toggle (**Organize recordings into date folders**, off by default) saves new recordings and `.txt` sidecars under `<saveFolder>/YYYY-MM-DD/` using the recording's local start date without moving existing files, while **Sync & Refresh** discovers clips in both root and `YYYY-MM-DD` subfolders.
7. **Windows App-Window Recording Stability, Clean Exit & Smoother macOS Permission Updates**: Fixed Windows app-window recordings auto-stopping at ~1.2s by normalizing HWND matching in `win32.getWindowInfo()`, omitting thumbnail rendering during liveness polls, and guarding minimized/uncertain misses with 2-miss hysteresis — plus full auxiliary-window, input-monitor, and FFmpeg cleanup on exit, native in-process macOS Screen Recording registration (`quickcast-tcc.node`), automatic stale ad-hoc TCC cleanup on update, and a 1-click **Reset & Re-request** button.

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
- **Direct Download**: Download [`QuickCast-2.0.1-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.1-universal.dmg) or [`QuickCast-2.0.1-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.1-universal.zip) and move **QuickCast.app** into **Applications**.
- **First-Open Gatekeeper Note (Browser DMG/ZIP downloads)**: Ad-hoc signed open-source builds downloaded via a web browser carry macOS `com.apple.quarantine`. On **macOS 15 Sequoia & macOS 26+**, if macOS shows *"Apple could not verify QuickCast"* with **Move to Trash / Done**: click **Done** (not Move to Trash), then open **System Settings → Privacy & Security → Open Anyway**, or run `xattr -dr com.apple.quarantine /Applications/QuickCast.app` in Terminal. Installing via Homebrew, `install.sh`, or QuickCast's in-app updater avoids this prompt automatically.

### Windows 10 / 11 (x64)

- **NSIS Installer (Recommended)**: Download [`QuickCast-Setup-2.0.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-2.0.1.exe) — installs per-user without admin rights.
- **Portable**: Download [`QuickCast-Portable-2.0.1.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-2.0.1.exe) — runs directly with no installation.
- **PowerShell**:
  ```powershell
  curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-2.0.1.exe; .\QuickCast-Setup-2.0.1.exe
  ```
- **SmartScreen Note**: Unsigned open-source builds may show Windows SmartScreen on first launch; click **More info → Run anyway** or verify with `SHA256SUMS.txt`. System audio uses native **WASAPI loopback** with no extra drivers required.

### Updating QuickCast

- Open **Settings** (Advanced Settings) and click **Check for updates** — QuickCast queries the latest published GitHub Release (`smedikon/QuickCast`).
- **When an update is available:** QuickCast displays `Update available: vX.Y.Z` and an update banner with the version, installer filename/size (*"verified with SHA-256 before install"*), **Download & Update** (downloads, verifies SHA-256, installs, and relaunches), and **Release notes**.
- **When up to date or a check fails:** QuickCast displays `Up to date (vX.Y.Z)` if current, or an inline error message and toast (such as `Update check timed out.` or `GitHub API returned <status>`) if the check cannot reach GitHub.
- **Manual fallback:** Download the latest installer directly from the [GitHub Releases page](https://github.com/smedikon/QuickCast/releases/latest).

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
