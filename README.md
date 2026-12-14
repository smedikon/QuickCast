# QuickCast — Free, Local Screen & Camera Recorder

**QuickCast** (`v2.0.3`) is a free, open-source, 100% local desktop screen and camera recorder for **macOS 13+** (Universal Apple silicon + Intel) and **Windows 10 / 11 (x64)**. Record bug reports, product demos, and walkthroughs with an app-aware window picker, a multi-monitor two-phase editable region selector (including cross-display spanning regions), an on-demand click-through capture target outline, live camera bubble preview, on-screen drawing annotations (4 colors + Laser Fade), customizable global hotkeys, 60 fps hardware-accelerated capture, optional `YYYY-MM-DD` date-folder organization, direct SHA-256-verified in-app updates, and a built-in non-destructive MP4 and GIF editor with interactive multi-section timeline trimming and video crop.

No accounts, no cloud uploads, no telemetry, and zero network calls — everything stays on your machine.

---

## Downloads & Documentation

### 1-Click Direct Downloads (`v2.0.3`)

| Platform | Installer / Archive | Notes |
| :--- | :--- | :--- |
| **macOS 13+ (Universal)** | **[`QuickCast-2.0.3-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.3-universal.dmg)** | Apple silicon + Intel disk image |
| **macOS 13+ (Universal)** | **[`QuickCast-2.0.3-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.3-universal.zip)** | Universal `.app` zip archive |
| **Windows 10 / 11 (x64)** | **[`QuickCast-Setup-2.0.3.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-2.0.3.exe)** | Per-user NSIS installer (no admin required) |
| **Windows 10 / 11 (x64)** | **[`QuickCast-Portable-2.0.3.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-2.0.3.exe)** | Single-file portable executable |

- **[Live Website & Interactive Docs](https://smedikon.github.io/QuickCast/)** — auto-detects macOS/Windows, 1-click downloads, install commands, interactive workbench preview, and workflows
- **[Guide Mode (Smart Capture) (`GUIDE_MODE.md`)](GUIDE_MODE.md)** — click-to-guide capture, privacy auto-redaction, Route A/B/C distillation, SharePoint HTML/PDF/Markdown/`SKILL.md` exports, and architecture graph
- **[Full User Guide (`docs/DOCUMENTATION.md`)](docs/DOCUMENTATION.md)** — macOS & Windows screenshots, architecture and workflow diagrams, permissions & SmartScreen setup, and usage playbooks
- **[Design System (`DESIGN.md`)](DESIGN.md)** · **[Contributing Guide (`CONTRIBUTING.md`)](CONTRIBUTING.md)** · **[MIT License](LICENSE)**

---

## What's New in v2.0.3

1. **Capture Outline Only When It Means Something**: The target border stays hidden whenever QuickCast is idle — opening the app, refocusing it, or changing settings never puts a persistent outline on screen. It now appears only while you hover a source in the picker, when you click the explicit **Preview** toggle (which resets automatically when you change source or start recording), during the countdown, and while recording or paused, and QuickCast's own windows are never outlined.
2. **App Window Picker Recognizes Every App (macOS & Windows)**: The **App Window** picker now pairs each live thumbnail with the owning app's icon, primary app name, and secondary window title from the native macOS and Windows helpers, while excluding QuickCast's own windows and falling back gracefully if a helper is unavailable.
3. **Exact Window & Region Edges on Mac and Windows**: Capture crop, target outline, and region defaults now share one tested geometry source of truth using each window's true frame (shadow excluded). Fixes high-DPI/Retina edge drift, Windows invisible DWM border capture, mixed-DPI multi-monitor coordinate offsets, and macOS menu-bar overlay clamping.
4. **Permanent Capture-Core Test Matrix**: Automated unit regression tests, real native-helper integration tests on both macOS and Windows CI, end-to-end recording checks, and a permanent manual hardware checklist ([`docs/verification/capture-core-checklist.md`](docs/verification/capture-core-checklist.md)) now guard the capture subsystem on every change.
5. **Clearer Update Check Error Handling & Guide Mode**: **Check for updates** reports network/API/missing-asset errors honestly with **Retry** and **Open Releases** actions; **Guide Mode (Smart Capture)** records click-to-guide tutorials alongside video recording with HTML, PDF, Markdown `.zip`, and `SKILL.md` exports ([`GUIDE_MODE.md`](GUIDE_MODE.md)).
6. **Multi-Monitor Region Capture, Interactive Trimming & Date Folders**: Coordinated two-phase **Draw → Adjust Mode** region selector across negative-origin and mixed-DPI monitors, drag-to-select multi-section Editor trimming + 8-handle video crop, and optional `YYYY-MM-DD` date subfolders in **Settings → Advanced settings**.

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
- **Direct Download**: Download [`QuickCast-2.0.3-universal.dmg`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.3-universal.dmg) or [`QuickCast-2.0.3-universal.zip`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-2.0.3-universal.zip) and move **QuickCast.app** into **Applications**.
- **First-Open Gatekeeper Note (Browser DMG/ZIP downloads)**: Ad-hoc signed open-source builds downloaded via a web browser carry macOS `com.apple.quarantine`. On **macOS 15 Sequoia & macOS 26+**, if macOS shows *"Apple could not verify QuickCast"* with **Move to Trash / Done**: click **Done** (not Move to Trash), then open **System Settings → Privacy & Security → Open Anyway**, or run `xattr -dr com.apple.quarantine /Applications/QuickCast.app` in Terminal. Installing via Homebrew, `install.sh`, or QuickCast's in-app updater avoids this prompt automatically.

### Windows 10 / 11 (x64)

- **NSIS Installer (Recommended)**: Download [`QuickCast-Setup-2.0.3.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-2.0.3.exe) — installs per-user without admin rights.
- **Portable**: Download [`QuickCast-Portable-2.0.3.exe`](https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Portable-2.0.3.exe) — runs directly with no installation.
- **PowerShell**:
  ```powershell
  curl.exe -LO https://github.com/smedikon/QuickCast/releases/latest/download/QuickCast-Setup-2.0.3.exe; .\QuickCast-Setup-2.0.3.exe
  ```
- **SmartScreen Note**: Unsigned open-source builds may show Windows SmartScreen on first launch; click **More info → Run anyway** or verify with `SHA256SUMS.txt`. System audio uses native **WASAPI loopback** with no extra drivers required.

### Updating QuickCast

- Open **Settings** (Advanced Settings) and click **Check for updates** — QuickCast queries the latest published GitHub Release (`smedikon/QuickCast`).
- **When an update is available:** QuickCast displays `Update available: vX.Y.Z` and an update banner with the version, installer filename/size (*"verified with SHA-256 before install"*), **Download & Update** (downloads, verifies SHA-256, installs, and relaunches), and **Release notes** (or a manual-download warning with **Open Releases** if no direct installer is found for your platform).
- **When up to date or a check fails:** QuickCast displays green `Up to date (vX.Y.Z)` when current, or a clear red error banner (**Could not check for updates**) explaining what failed with **Retry** and **Open Releases** fallback buttons — never implying you are up to date when a check fails.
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
