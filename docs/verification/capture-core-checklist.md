# QuickCast Capture Core — Permanent Manual Verification Checklist

This checklist covers real-hardware and interactive capture scenarios that headless CI runners cannot execute (physical multi-monitor mixed-DPI topologies, minimized/fullscreen app transitions, mid-recording window dragging, multi-window apps, cross-display negative-origin regions, interactive outline visual verification, and real-installer self-updates).

Run this checklist on **macOS** and **Windows** before or alongside major capture-core changes. Record pass/fail and attach or save the named evidence artifact for every row.

**Prerequisites**
- Installed build of QuickCast (`QuickCast.app` on macOS; `QuickCast-Setup-X.Y.Z.exe` or `QuickCast-Portable-X.Y.Z.exe` on Windows).
- Two or more apps open with distinct icons and window titles, including **at least one app with 2+ separate windows** (e.g., two Finder / File Explorer windows or two Chrome / Edge windows).
- For multi-monitor items: at least two physical monitors configured with **mixed DPI** (e.g., macOS Built-in Retina `2×` + external `1×`, or Windows `100%` + `125%`/`150%`) and **one monitor positioned left of or above the primary monitor** so its origin is negative (`x < 0` or `y < 0`).

---

## 1. Capture Outline State Machine (Fix 1)

Verify every row on **macOS** and **Windows**.

| ID | State / Action | Exact Steps | Expected Result | Evidence to Capture | macOS | Windows |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: |
| **M-OUT-1** | **Fresh launch (idle, focused)** | Quit QuickCast completely. Launch QuickCast and wait 3 seconds without hovering any source card. | **No capture outline** appears anywhere on screen — neither dashed amber nor solid red. | Full-screen screenshot showing QuickCast Home focused with zero outline (`m-out-1-launch.png`). | [ ] | [ ] |
| **M-OUT-2** | **Idle focus cycling** | Click another app to unfocus QuickCast, then click back into QuickCast (repeat twice). | **No outline** appears on blur or re-focus. | Short 5s screen capture or screenshot after re-focus (`m-out-2-refocus.png`). | [ ] | [ ] |
| **M-OUT-3** | **Idle setting changes** | While idle, switch capture mode (**Full Display** → **App Window** → **Region**), change quality (`1080p`/`720p`), change FPS (`30`/`60`), and click a Preset. | **No outline** appears on any selection or setting change. | Screenshot after switching modes & presets (`m-out-3-settings.png`). | [ ] | [ ] |
| **M-OUT-4** | **Picker hover preview** | Move the pointer over a display or window card in **Capture source**, hold 1 second, then move the pointer off the grid. | Dashed amber outline appears around the hovered target **only while hovering** and disappears immediately when the pointer leaves. | Two screenshots: pointer on card (outline visible) and pointer off card (outline gone) (`m-out-4-hover-on.png`, `m-out-4-hover-off.png`). | [ ] | [ ] |
| **M-OUT-5** | **Explicit Preview toggle** | Click **Preview** in the **Capture source** panel header. Then test all three turn-off triggers: (a) click **Preview** again, (b) click a different source card or mode tab, (c) start recording. | Clicking **Preview** shows dashed amber outline (`aria-pressed="true"`). Turning it off, changing selection/mode, or starting recording clears preview cleanly. | Screenshot with Preview active + confirmation of all 3 reset paths (`m-out-5-preview-toggle.png`). | [ ] | [ ] |
| **M-OUT-6** | **Region selector open & confirmed** | Turn **Preview** ON (or select **Region**), click **Select Region**, drag a rectangle, press **Enter** / click **Confirm**. | Outline hides while the region selector overlay is open; after confirming and returning home, **no persistent outline** remains on screen. | Screenshot immediately after confirming region back on Home (`m-out-6-region-confirmed.png`). | [ ] | [ ] |
| **M-OUT-7** | **Countdown → Recording → Paused → Stop** | Enable 3s countdown, select a window or region, click **Start recording**. Wait for countdown → recording → press Pause (`⌘⇧P`/`Ctrl+Shift+P`) → Resume → Stop (`⌘⇧R`/`Ctrl+Shift+R`). | Dashed amber during **Countdown**; solid vermilion during **Recording**; dashed amber while **Paused**; hidden immediately on **Stop / Finalize** and never captured inside the MP4. | Short phone photo/clip or external screen capture of Countdown/Recording/Paused/Stop + confirm final MP4 shows **no outline border** (`m-out-7-states.mp4`). | [ ] | [ ] |
| **M-OUT-8** | **QuickCast-owned windows never outlined** | Open QuickCast Settings/Permissions/Annotator and hover/select any available sources. | QuickCast's own main window, floating control bar, camera bubble, countdown, and overlays are **never listed in the App Window picker** and **never outlined** in any state. | Screenshot of App Window picker confirming zero QuickCast windows (`m-out-8-no-own-window.png`). | [ ] | [ ] |

---

## 2. App Window Picker Identity & Multi-Window Apps (Fix 2)

| ID | Scenario | Exact Steps | Expected Result | Evidence to Capture | macOS | Windows |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: |
| **M-PICK-1** | **App icons, app names & titles** | Open 3+ native apps (e.g., Finder/Explorer, Safari/Edge, Terminal/PowerShell, Calculator, VS Code). Switch QuickCast to **App Window** and click **Refresh**. | Every window card displays: (1) crisp app icon, (2) **owning app name** as primary label, (3) **window title** as secondary label (omitted when blank or identical to app name), and (4) live thumbnail. Existing grid layout is intact. | Screenshot of the App Window picker grid (`m-pick-1-picker.png`). | [ ] | [ ] |
| **M-PICK-2** | **Single app with several windows** | Open **2 distinct windows** of the same app (e.g., two Chrome/Edge windows with different pages, or two Finder/Explorer folders). Refresh **App Window**. Select Window B and record for 3 seconds. | Both windows appear as separate cards with the same app icon & app name and distinct secondary titles. Outline and recorded MP4 capture **Window B only** (not Window A). | Screenshot of picker showing both windows + recorded MP4 of Window B (`m-pick-2-multi-window.mp4`). | [ ] | [ ] |
| **M-PICK-3** | **Minimized & fullscreen windows** | (a) Minimize an app window, refresh picker, observe list; also start recording a normal window then minimize it mid-recording and restore it. (b) Put an app into native fullscreen (macOS Space / Windows F11), hover/record it. | (a) Minimized window hides its outline cleanly while minimized without prematurely aborting the recording; restoring resumes outline tracking. (b) Fullscreen window outlines and records cleanly with no offset. | Recorded MP4 + note confirming no premature stop and clean outline recovery (`m-pick-3-min-fullscreen.mp4`). | [ ] | [ ] |

---

## 3. Exact Geometry, Window Tracking & Multi-Monitor Mixed-DPI (Fix 3)

| ID | Scenario | Exact Steps | Expected Result | Evidence to Capture | macOS | Windows |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: |
| **M-GEOM-1** | **True-frame edges (single display, Retina / HiDPI)** | Open a full-bleed solid-color or high-contrast bordered window (e.g., browser page with `margin:0; border:2px solid #ff00ff;`) on a `2×` Retina Mac and on a `125%` / `150%` Windows display. Toggle **Preview**, inspect outline alignment against all 4 edges, then record 3 seconds. | Preview outline hugs all 4 true window edges (**no 30pt menu-bar shift on macOS**, **no 7–14px invisible DWM shadow margin on Windows**). Recorded MP4 matches true frame edges within **≤ 2 px** with zero desktop bleed or cut-off borders. | Screenshot of Preview outline on window + 1 extracted full-resolution frame from MP4 (`m-geom-1-edges.png`). | [ ] | [ ] |
| **M-GEOM-2** | **Move & resize window mid-recording (tracking)** | Start recording an **App Window**. Drag the window smoothly across the screen and across a monitor boundary (if dual-monitor), and resize it slightly. Stop recording. | Solid vermilion outline tracks the window's new position and size in real time on the correct display, and the MP4 records the window continuously without stray desktop borders. | Short external capture of tracking + resulting MP4 (`m-geom-2-tracking.mp4`). | [ ] | [ ] |
| **M-GEOM-3** | **Mixed-DPI multi-monitor window capture** | Place a target window on a **secondary monitor with a different scale factor** than the primary (e.g., macOS `1×` external beside `2×` Retina; Windows `150%` beside `100%`). Toggle **Preview** and record 3 seconds. | Outline lands on the **secondary monitor** with exact frame alignment (no scaleFactor drift or offset). Recorded MP4 dimensions and edges match the window on that monitor within **≤ 2 px**. | Photo/screenshot of secondary monitor outline + probed MP4 dimensions (`m-geom-3-mixed-dpi-window.mp4`). | [ ] | [ ] |
| **M-GEOM-4** | **Region spanning two displays (including negative-origin)** | Configure a secondary monitor to the **left of** (`x < 0`) or **above** (`y < 0`) the primary monitor (mixed DPI preferred). Click **Select Region**, drag a box that crosses the bezel seam from the negative-origin display onto the primary display, confirm, and record 3 seconds. | Region selector overlay aligns seamlessly across both monitors (no menu-bar clamp on macOS, no scaling offset on Windows). During recording, the capture outline wraps the outer perimeter with **internal monitor seam suppressed**. Recorded MP4 composites both halves cleanly with continuous horizontal lines across the seam and exact expected dimensions. | Photo/screenshot of spanning outline + recorded MP4 showing continuous content across the monitor seam (`m-geom-4-spanning-neg-origin.mp4`). | [ ] | [ ] |
| **M-GEOM-5** | **Scale factor `1×` display edge check** | On a `1×` (`100%`) display (external monitor on macOS; `100%` display on Windows), repeat **M-GEOM-1** with a bordered window. | Outline and recorded MP4 edges match the true window frame within **≤ 2 px**. | Screenshot + extracted MP4 frame (`m-geom-5-1x-edges.png`). | [ ] | [ ] |

---

## 4. Windows Live Installer & Self-Update Verification (Companion Check)

*(Automated CI verifies the real compiled Win32 helper on `windows-latest`, while live end-to-end desktop self-update on Windows requires an interactive Windows 10/11 machine.)*

| ID | Scenario | Exact Steps | Expected Result | Evidence to Capture | Windows |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **M-WIN-UPD-1** | **In-app self-update (`v2.0.2` → `v2.0.3`)** | Install `QuickCast-Setup-2.0.2.exe` (or run `QuickCast-Portable-2.0.2.exe`). Open **Settings → Check for updates**, click **Download & Update**, wait for SHA-256 verification and relaunch. | Detects `v2.0.3`, verifies SHA-256, installs and relaunches cleanly reporting **QuickCast v2.0.3** in Settings, and completes a live recording. | Screenshot of update banner + post-update Settings showing `QuickCast v2.0.3` (`m-win-upd-1.png`). | [ ] |
