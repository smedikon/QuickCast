# Graph Report - QuickCast  (2026-12-12)

## Corpus Check
- 57 files · ~99,564 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 16 file(s) not represented in the graph (top: .woff2 12, (none) 3, .xml 1)

## Summary
- 1106 nodes · 1874 edges · 70 communities (59 shown, 11 thin omitted)
- Extraction: 86% EXTRACTED · 14% INFERRED · 0% AMBIGUOUS · INFERRED: 268 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `cd1fb2ff`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- main.js
- Main Studio Renderer App
- Lightweight Video Editor UI
- Self-Updating & Swap Scripts
- Annotator & Camera Bubble UI
- Settings & Presets Store
- CI Verification Workflow
- Windows Platform Adapter
- parity.test.js
- Docs Landing Page Features
- WebRTC & WebAudio Recorder Engine
- Renderer Unit Test Mocks
- prepare-binaries.js
- macOS Swift Capture Helper
- macOS Permissions & Preflight
- FFmpeg Export & Filter Pipeline
- macOS Editor Screenshot UI
- App Icon Generator Script
- region-geometry.js
- Region Selector Overlay UI
- Windows Idle Window UI
- store.js
- macOS Recording Window UI
- Release Signing Secrets
- package.json
- Acceptance Verification Script
- Design System & CSP Rules
- Capture-to-Share Workflow Docs
- Windows Recording Window UI
- destroyAuxiliaryWindows
- Architecture Diagram SVG
- macOS Settings Modal UI
- Windows Editor Screenshot UI
- .stop
- Region Selector Unit Tests
- adapter-contract.test.js
- macOS Objective-C TCC Probe
- Workflow Diagram SVG
- macOS Floating Control Bar UI
- macOS Permissions Modal UI
- Windows Settings Modal UI
- Floating Control Bar Script
- macOS Idle Window UI
- Renderer Test StubRecorderEngine
- Windows Floating Control Bar UI
- Release Workflow Jobs
- Release Workflow Steps
- backend-helpers.js
- Release Workflow Triggers
- Release Workflow Cache Config
- QuickCast Capture Fixes & Enhancements Specification
- On-Screen Canvas Annotator
- Release Workflow Manual Dispatch
- macOS Installer Script
- Tray Icon Visual Asset
- Renderer Test StubEditor
- Unified Local Architecture Docs
- Docs Favicon Visual Asset
- App Icon Visual Asset
- Renderer Test DOM Sandbox
- Renderer Test FakeAudioContext
- Renderer Test FakeMediaRecorder
- Three-Tier Architecture Layers
- Release Tooling & Docs Gates
- TCC & Direct Update Architecture
- Renderer Test FakeWorker
- Countdown Overlay Script
- 1.1 How Capture Sessions Start and Stop Today
- 5. E3 Design — Interactive Video Trimming on the Timeline

## God Nodes (most connected - your core abstractions)
1. `QuickCastEditor` - 43 edges
2. `setupIPC()` - 37 edges
3. `wireUIEvents()` - 32 edges
4. `LocalStore` - 31 edges
5. `RecorderEngine` - 25 edges
6. `env` - 17 edges
7. `exportEditedVideo()` - 17 edges
8. `main()` - 15 edges
9. `1.1 How Capture Sessions Start and Stop Today` - 15 edges
10. `exportGif()` - 13 edges

## Surprising Connections (you probably didn't know these)
- `E4 — Optional Date-Based Folder Organization` --references--> `syncLibraryFolder()`  [INFERRED]
  docs/designs/capture-fixes.md → src/main/backend-helpers.js
- `5.2 Timeline Mouse Interactions` --references--> `QuickCastEditor`  [INFERRED]
  docs/designs/capture-fixes.md → src/renderer/editor.js
- `1.1 How Capture Sessions Start and Stop Today` --references--> `resolveTargetDisplay()`  [INFERRED]
  docs/designs/capture-fixes.md → src/main/backend-helpers.js
- `1.5 Where Recordings Are Saved Today & Settings/Test Setup` --references--> `syncLibraryFolder()`  [INFERRED]
  docs/designs/capture-fixes.md → src/main/backend-helpers.js
- `6.2 Folder Naming Format & Start-Date Semantics` --references--> `syncLibraryFolder()`  [INFERRED]
  docs/designs/capture-fixes.md → src/main/backend-helpers.js

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Focal Capture & Encode Path** — docs_diagrams_architecture_compositor, docs_diagrams_architecture_main_host, docs_diagrams_architecture_hardware_engine [EXTRACTED 1.00]
- **Three-Tier Offline Recording Pipeline** — docs_diagrams_architecture_os_sources_tier, docs_diagrams_architecture_electron_sandbox_tier, docs_diagrams_architecture_local_output_tier [EXTRACTED 1.00]
- **QuickCast Favicon Concentric Layers** — docs_favicon_rounded_container, docs_favicon_amber_lens_ring, docs_favicon_recording_dot [EXTRACTED 1.00]
- **Post-Capture Trim, Cut, Blur, and Export Workflow** — docs_screenshots_mac_editor_view_video_preview_canvas, docs_screenshots_mac_editor_view_timeline_scrubber_panel, docs_screenshots_mac_editor_view_cuts_auto_trim_panel, docs_screenshots_mac_editor_view_crop_frame_panel, docs_screenshots_mac_editor_view_blur_regions_panel, docs_screenshots_mac_editor_view_chapter_markers_panel, docs_screenshots_mac_editor_view_export_presets_panel [EXTRACTED 1.00]
- **Three-Column Capture Console Workspace** — docs_screenshots_mac_main_window_idle_recording_control_panel, docs_screenshots_mac_main_window_idle_capture_source_panel, docs_screenshots_mac_main_window_idle_audio_camera_aids_panel, docs_screenshots_mac_main_window_idle_recording_presets_strip [EXTRACTED 1.00]
- **Live Recording Session Management Deck** — docs_screenshots_mac_main_window_recording_active_recording_status_card, docs_screenshots_mac_main_window_recording_transport_controls, docs_screenshots_mac_main_window_recording_case_id_filename_preview, docs_screenshots_mac_main_window_recording_keyboard_shortcut_legend [EXTRACTED 1.00]
- **macOS Privacy Permission Rows** — docs_screenshots_mac_permissions_modal_screen_recording_row, docs_screenshots_mac_permissions_modal_camera_row, docs_screenshots_mac_permissions_modal_microphone_row [EXTRACTED 1.00]
- **QuickCast Settings Modal Form Architecture** — docs_screenshots_mac_settings_modal_save_folder_control, docs_screenshots_mac_settings_modal_capture_defaults_grid, docs_screenshots_mac_settings_modal_behavior_toggles, docs_screenshots_mac_settings_modal_global_hotkeys_panel, docs_screenshots_mac_settings_modal_footer_utilities [EXTRACTED 1.00]
- **Active Recording HUD Controls** — docs_screenshots_win_floating_controlbar_recording_timer_indicator, docs_screenshots_win_floating_controlbar_pause_button, docs_screenshots_win_floating_controlbar_mic_toggle_button, docs_screenshots_win_floating_controlbar_cam_toggle_button, docs_screenshots_win_floating_controlbar_draw_button, docs_screenshots_win_floating_controlbar_marker_button, docs_screenshots_win_floating_controlbar_stop_button [EXTRACTED 1.00]
- **Windows Main Window Three-Column Capture Workspace** — docs_screenshots_win_main_window_idle_recording_control_column, docs_screenshots_win_main_window_idle_capture_source_panel, docs_screenshots_win_main_window_idle_microphone_wasapi_panel, docs_screenshots_win_main_window_idle_camera_bubble_panel, docs_screenshots_win_main_window_idle_capture_aids_panel [EXTRACTED 1.00]
- **QuickCast Windows Capture Configuration Panel** — docs_screenshots_win_settings_modal_recordings_save_folder, docs_screenshots_win_settings_modal_capture_defaults_grid, docs_screenshots_win_settings_modal_video_encoder_selection, docs_screenshots_win_settings_modal_auto_trim_pause_threshold, docs_screenshots_win_settings_modal_countdown_toggle, docs_screenshots_win_settings_modal_wasapi_loopback_audio, docs_screenshots_win_settings_modal_global_hotkeys_grid [EXTRACTED 1.00]
- **Live Recording Control, Shortcuts, and Case Naming Flow** — docs_screenshots_win_main_window_recording_recording_status_panel, docs_screenshots_win_main_window_recording_case_project_id_naming, docs_screenshots_win_main_window_recording_windows_keyboard_shortcuts [EXTRACTED 1.00]
- **QuickCast Capture-to-Share Pipeline** — docs_diagrams_workflow_preset_and_case_id, docs_diagrams_workflow_live_capture, docs_diagrams_workflow_lightweight_editor, docs_diagrams_workflow_standard_hd_mp4, docs_diagrams_workflow_email_attachment, docs_diagrams_workflow_animated_gif, docs_diagrams_workflow_one_click_share_txt [EXTRACTED 1.00]
- **Console Design System Specification** — design_console_theme, design_color_tokens, design_typography_scale, design_motion_accessibility [EXTRACTED 1.00]
- **QuickCast Export & Share Outputs** — docs_diagrams_workflow_standard_hd_mp4, docs_diagrams_workflow_email_attachment, docs_diagrams_workflow_animated_gif, docs_diagrams_workflow_one_click_share_txt [EXTRACTED 1.00]
- **Three-Tier Zero-Network Capture & Output Pipeline** — docs_diagrams_architecture_dark_os_sources_tier, docs_diagrams_architecture_dark_electron_sandbox_tier, docs_diagrams_architecture_dark_local_output_tier [EXTRACTED 1.00]
- **v1.2.4 Region, Crop & Clean Exit Architecture** — docs_v1_2_4_region_lifecycle_design_clean_exit_lifecycle, docs_v1_2_4_region_lifecycle_design_adjust_mode, docs_v1_2_4_region_lifecycle_design_blur_crop_scale_order [EXTRACTED 1.00]
- **QuickCast App Icon Concentric Layers** — src_assets_icon_dark_squircle_backdrop, src_assets_icon_gray_concentric_ring, src_assets_icon_red_recording_dot [EXTRACTED 1.00]
- **QuickCast Tray Icon Concentric Layers** — src_assets_tray_icon_rounded_square_backdrop, src_assets_tray_icon_gray_lens_ring, src_assets_tray_icon_red_recording_dot [EXTRACTED 1.00]
- **Tutorial / How-To Preset Active Capture Configuration** — docs_screenshots_win_main_window_recording_recording_presets_bar, docs_screenshots_win_main_window_recording_capture_source_selector, docs_screenshots_win_main_window_recording_camera_bubble_controls, docs_screenshots_win_main_window_recording_capture_aids_toggles, docs_screenshots_win_main_window_recording_recording_status_panel [EXTRACTED 1.00]
- **macOS TCC Permission Verification and Relaunch Flow** — docs_screenshots_mac_permissions_modal_screen_recording_row, docs_screenshots_mac_permissions_modal_relaunch_banner, docs_screenshots_mac_permissions_modal_footer_actions, docs_screenshots_mac_permissions_modal_tcc_recovery_pattern [INFERRED 0.85]
- **Timeline-Synchronized Clip Editing Workflow** — docs_screenshots_win_editor_view_timeline_scrubber, docs_screenshots_win_editor_view_cuts_and_autotrim_panel, docs_screenshots_win_editor_view_blur_regions_panel, docs_screenshots_win_editor_view_chapter_markers_panel [INFERRED 0.85]
- **Mid-Recording Capture Controls** — docs_screenshots_mac_floating_controlbar_pause_button, docs_screenshots_mac_floating_controlbar_mic_toggle_button, docs_screenshots_mac_floating_controlbar_cam_toggle_button, docs_screenshots_mac_floating_controlbar_draw_annotation_button, docs_screenshots_mac_floating_controlbar_marker_button [INFERRED 0.95]
- **Active Tutorial / How-To Recording Configuration** — docs_screenshots_mac_main_window_recording_recording_presets_strip, docs_screenshots_mac_main_window_recording_capture_source_panel, docs_screenshots_mac_main_window_recording_camera_bubble_controls, docs_screenshots_mac_main_window_recording_capture_aids_panel, docs_screenshots_mac_main_window_recording_active_recording_status_card [INFERRED 0.95]
- **Active Tutorial / How-To Preset Synchronized UI State** — docs_screenshots_win_main_window_idle_recording_presets_section, docs_screenshots_win_main_window_idle_capture_source_panel, docs_screenshots_win_main_window_idle_camera_bubble_panel, docs_screenshots_win_main_window_idle_capture_aids_panel, docs_screenshots_win_main_window_idle_recording_control_column [INFERRED 0.95]

## Communities (70 total, 11 thin omitted)

### Community 0 - "main.js"
Cohesion: 0.06
Nodes (61): 9. Open Questions, checkForUpdates(), computeAnnotatorBounds(), computeControlBarBounds(), computeCountdownBounds(), fs, HOTKEY_ACTIONS, importMp4Files() (+53 more)

### Community 1 - "Main Studio Renderer App"
Cohesion: 0.13
Nodes (45): 1.2 Capture Source Representation, 6.1 Setting & Advanced Settings UI, applyCapabilitiesUI(), checkRecovery(), clampRegionToDisplay(), escapeHtml(), formatAccelerator(), formatDuration() (+37 more)

### Community 3 - "Self-Updating & Swap Scripts"
Cohesion: 0.09
Nodes (32): buildMacElevatedHelperScript(), buildMacSwapScript(), buildWindowsUpdateScript(), crypto, downloadAndInstallUpdate(), downloadFileWithProgress(), { execFile, spawn }, execFileAsync() (+24 more)

### Community 4 - "Annotator & Camera Bubble UI"
Cohesion: 0.07
Nodes (33): On-Screen Annotation Canvas (#annotatorCanvas), QuickCast Annotator HTML (annotator.html), annotator.js Script Reference, Annotation Floating Toolbar (Pen, Arrow, Box, Swatches, Laser Fade, Undo, Clear, Done), controls, hideBtn, QuickCast Camera Bubble HTML (bubble.html), mirrorBtn (+25 more)

### Community 5 - "Settings & Presets Store"
Cohesion: 0.09
Nodes (16): 6.2 Folder Naming Format & Start-Date Semantics, BUILTIN_PRESETS, DEFAULT_HOTKEYS, formatDateFolderName(), formatDurationHMS(), fs, getDefaultSaveFolder(), getDefaultSettings() (+8 more)

### Community 6 - "CI Verification Workflow"
Cohesion: 0.06
Nodes (32): APPLE_API_ISSUER, APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_ID, APPLE_TEAM_ID, CSC_KEY_PASSWORD, CSC_LINK (+24 more)

### Community 7 - "Windows Platform Adapter"
Cohesion: 0.09
Nodes (24): checkPermissions(), checkSystemAudioSupport(), copyFileToClipboard(), crypto, ensureInputHelperCompiled(), findDotNetCompiler(), fs, getCapabilities() (+16 more)

### Community 8 - "parity.test.js"
Cohesion: 0.09
Nodes (18): assert, fs, mainSrc, path, test, assert, fs, os (+10 more)

### Community 9 - "Docs Landing Page Features"
Cohesion: 0.11
Nodes (25): Unified Local Process & Media Pipeline Diagram (architecture.svg), Live Camera Bubble Preview, Instant OS Clipboard File Paste (NSPasteboard & PowerShell FileDropList), Customizable Global Hotkeys, Client-Side Documentation Section Filter, Editable Capture Region (Draw to Adjust Mode), Full User Guide (docs/DOCUMENTATION.md), 30/60 fps Hardware Video Encoding (VideoToolbox, NVENC, Quick Sync, AMF) (+17 more)

### Community 11 - "Renderer Unit Test Mocks"
Cohesion: 0.08
Nodes (8): assert, createMockElement110(), fs, path, RENDERER_DIR, ROOT, test, vm

### Community 12 - "prepare-binaries.js"
Cohesion: 0.14
Nodes (19): binDir, buildDir, compileMacHelper(), compileMacTccAddon(), downloadFile(), ensureDir(), { execFileSync, spawnSync }, fs (+11 more)

### Community 13 - "macOS Swift Capture Helper"
Cohesion: 0.14
Nodes (11): AppKit, ApplicationServices, CoreGraphics, Foundation, makeAppIcon(), makeTrayIcon(), savePNG(), emit() (+3 more)

### Community 14 - "macOS Permissions & Preflight"
Cohesion: 0.15
Nodes (20): 2.2 Evidence to Collect for Each Run, buildPermissionsReport(), applyCaptureExclusion(), checkNativeScreenPreflight(), checkPermissions(), copyFileToClipboard(), { execFile, spawn }, fs (+12 more)

### Community 15 - "FFmpeg Export & Filter Pipeline"
Cohesion: 0.19
Nodes (22): 1.4 How Trimming Works Today, E3 — Interactive Timeline Trimming, activeFfmpegProcesses, buildBlurChain(), buildCropFilter(), buildFFMetadataFile(), computeKeptIntervals(), createAbortError() (+14 more)

### Community 16 - "macOS Editor Screenshot UI"
Cohesion: 0.16
Nodes (14): Resizable Dashed Blur Region Canvas Overlay, Time-Bounded Blur Regions Card (From/To Seconds), Chapter Markers Card (Timestamped Annotations), Clip Metadata and File Action Header (ISSUE-4821), Crop Frame Aspect Ratio Card (Original, 16:9, 4:3, 1:1), Cuts and Auto-Trim Pauses Card, QuickCast Mac Editor View UI Screenshot, Export Edited File Presets Card (1080p MP4, Email <10MB MP4, GIF) (+6 more)

### Community 17 - "App Icon Generator Script"
Cohesion: 0.20
Nodes (6): build_ico(), encode_png(), lerp(), main(), render_icon(), sdf_rounded_rect()

### Community 18 - "region-geometry.js"
Cohesion: 0.12
Nodes (10): getDefaultSaveFolder(), getHardwareEncoderCandidates(), requestPermission(), resetScreenPermission(), revealInFileManager(), assert, { execFileSync }, os (+2 more)

### Community 19 - "Region Selector Overlay UI"
Cohesion: 0.23
Nodes (14): 1.3 Coordinates, Displays, and Overlays Today, applyAspectPreset(), applyInputs(), clampRegion(), confirmSelection(), enterAdjustMode(), positionHud(), renderBox() (+6 more)

### Community 20 - "Windows Idle Window UI"
Cohesion: 0.15
Nodes (15): Camera Bubble Controls Panel, Capture Aids Toggle Panel, Center Capture Source Configuration Panel, Case/Project ID Input & Filename Preview, Visual Display Thumbnail Picker, Microphone & Windows WASAPI Loopback Audio Panel, Preset-Driven Quick Configuration Pattern, Recent Recordings Library Grid (+7 more)

### Community 21 - "store.js"
Cohesion: 0.14
Nodes (7): { execSync }, path, fs, os, path, { pathToFileURL }, runScreenshotCapture()

### Community 22 - "macOS Recording Window UI"
Cohesion: 0.18
Nodes (14): Active Recording Status Card (00:42 Live Timer & Config Chips), Microphone & Native macOS System Audio Controls, Camera Bubble Controls (Size S/M/L, Position, Mirror, Preview), Capture Aids Toggles (3s timer, Click ring, Keys), Capture Source Panel (Mode, Resolution, Frame Rate), Case or Project ID Input & Dynamic MP4 Filename Preview, Multi-Display Thumbnail Picker (Built-in Retina & External Display), Keyboard Shortcut Legend (Start/Stop, Pause, Marker, Draw) (+6 more)

### Community 23 - "Release Signing Secrets"
Cohesion: 0.13
Nodes (15): APPLE_API_ISSUER, APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_ID, APPLE_TEAM_ID, CSC_KEY_PASSWORD, CSC_LINK (+7 more)

### Community 24 - "package.json"
Cohesion: 0.05
Nodes (39): author, bugs, url, dependencies, description, devDependencies, electron@35.7.5, electron-builder@^26.18.0 (+31 more)

### Community 25 - "Acceptance Verification Script"
Cohesion: 0.13
Nodes (19): assert, crypto, { execFileSync }, fs, isValidWinPe(), main(), os, path (+11 more)

### Community 26 - "Design System & CSP Rules"
Cohesion: 0.18
Nodes (12): Contributing Guide, Renderer Design Token Rule, CSS Color Tokens (src/renderer/tokens.css), QuickCast Design System (DESIGN.md), Motion, Focus & Reduced-Motion Rules, Self-Hosted Typography (Host Grotesk & Atkinson Hyperlegible Mono), QuickCast Docs 404 Page, Three-Bay Home Workbench (+4 more)

### Community 27 - "Capture-to-Share Workflow Docs"
Cohesion: 0.15
Nodes (9): Crash Recovery Branch (.quickcast-temp/*.webm), Multi-Target Export & Share Outputs (1080p MP4, Email 720p MP4, GIF, Clipboard Share), Capture to Share Workflow Diagram, Case ID Naming & .txt Metadata Sidecar, Non-Destructive Lightweight Editor, v1.2.4 Editable Regions, Editor Crop & Clean Exit Design Doc, Non-Destructive Editor Video Crop (MP4 + GIF), Two-Phase Editable Capture Region Selector (+1 more)

### Community 28 - "Windows Recording Window UI"
Cohesion: 0.19
Nodes (11): Camera Bubble Overlay Controls (Device, Size S/M/L, Position, Mirror, Preview), Capture Aids Toggles (3s timer, Click ring, Keys), Capture Source Selector (Mode, Resolution, Frame Rate, Display Picker), Case or Project ID Input & Live MP4 Filename Preview, Microphone & Windows WASAPI Loopback Audio Controls, Recent Recordings Grid (Import MP4, Sync & Refresh, Search), Recording Presets Bar (Bug report, Tutorial / how-to, Quick share, Save Preset), Active Recording Status Panel (00:42 Timer, Stop, Pause, Marker) (+3 more)

### Community 29 - "destroyAuxiliaryWindows"
Cohesion: 0.14
Nodes (14): 4.1 Auxiliary Overlay Architecture & Rendering per Target Type, 4.2 Tracking Target Window Movement and Resizing, 4.3 Avoiding Appearance in the Recording Itself, 4.4 Secondary Displays and Mixed Scale Factors, 4. E2 Design — Visual Capture Target Outline, 7. Per-Item Acceptance Criteria and Tests, 8. Definition of Done, BUG — App-Window Recording Auto-Stop at ~1.2s (+6 more)

### Community 30 - "Architecture Diagram SVG"
Cohesion: 0.26
Nodes (13): 30/60fps Compositor (Bubble · Clicks · Keys), Electron Sandbox Tier, Hardware Engine FFmpeg (VideoToolbox · NVENC·QSV·AMF), Local Archive (MP4 + .txt + GIF), Local Output Tier, Main Host IPC (fsync .webm), Mic & System Audio (WASAPI · SCK / BlackHole), OS Native Bridge (Swift NSPasteboard · PS FileDrop) (+5 more)

### Community 31 - "macOS Settings Modal UI"
Cohesion: 0.23
Nodes (12): Auto-Trim Pause Threshold Input (1.5s), Behavior and Audio Toggle Rows, Two-Column Capture & Camera Defaults Grid, QuickCast Settings Modal Dialog, Dimmed Main Capture Workspace Backdrop, Modal Footer Diagnostics, Version, and Done CTA, Global Hotkeys Configuration Panel, macOS-Native Capture & System Integration (+4 more)

### Community 32 - "Windows Editor Screenshot UI"
Cohesion: 0.23
Nodes (11): Blur Regions Panel, Chapter Markers Panel, Clip Metadata & Action Header, Crop Frame & Aspect Ratio Panel, Cuts & Auto-Trim Pauses Panel, QuickCast Editor View (Windows UI Screenshot), Export Edited File Presets Panel, Timed Sensitive-Data Blur Redaction (+3 more)

### Community 33 - ".stop"
Cohesion: 0.23
Nodes (10): 2.1 Reproduction Matrix, 2.3 Candidate Causes to Confirm or Eliminate, 2.4 Confirmed Cause *(Amended — Prompt 3 Diagnosis)*, 2.5 Fix Design *(Amended — Prompt 3 Diagnosis)*, 2.6 Regression Test Specification *(Amended — Prompt 3 Diagnosis)*, 2. Bug Diagnosis Plan — App-Window Recording Auto-Stopping at ~1.2s, Candidate Cause Elimination, Remaining Windows 10/11 Hardware Verification Notes (+2 more)

### Community 34 - "Region Selector Unit Tests"
Cohesion: 0.18
Nodes (10): assert, createMockElement(), fs, loadRegionSelectorDom(), path, REGION_HTML_PATH, REGION_JS_PATH, ROOT (+2 more)

### Community 35 - "adapter-contract.test.js"
Cohesion: 0.13
Nodes (13): checkSystemAudioSupport(), getCapabilities(), ADAPTER_METHODS, boundDefaults, currentAdapter, getPlatformAdapter(), applyCaptureExclusion(), getEncoderArgs() (+5 more)

### Community 37 - "Workflow Diagram SVG"
Cohesion: 0.35
Nodes (11): Animated GIF (<= 15s, 12 fps Palette), Safety: Crash Recovery (.quickcast-temp/*.webm), Email Attachment (720p MP4 < 10 MB), Windows PowerShell FileDropList, Step 3: Lightweight Editor (Trim, Silence, Blur), Step 2: Live Capture (Pause, Mark, Annotate), macOS NSPasteboard, 1-Click Share & .txt (NSPasteboard, FileDropList) (+3 more)

### Community 38 - "macOS Floating Control Bar UI"
Cohesion: 0.22
Nodes (8): Cam on Toggle Pill Button, Draw Annotation Pill Button, macOS Floating Recording Control Bar, + Marker Pill Button, Mic on Toggle Pill Button, Pause Recording Pill Button, Recording Status Dot and Elapsed Timer (00:42), Red Stop Recording Pill Button

### Community 39 - "macOS Permissions Modal UI"
Cohesion: 0.25
Nodes (10): Camera Permission Row, Dark Studio Instrument Palette with Amber CTAs, macOS Permissions Check Dialog, Dimmed QuickCast Main Workspace Backdrop, Modal Footer Action Controls, Microphone Permission Row, Relaunch QuickCast Warning Banner, macOS Permissions Check Modal Screenshot (+2 more)

### Community 40 - "Windows Settings Modal UI"
Cohesion: 0.24
Nodes (9): Auto-Trim Pause Threshold Input, Two-Column Capture and Camera Defaults Grid, 3-Second Recording Countdown Toggle, Global Hotkeys Binding Grid (Ctrl+Shift), Dimmed Main Capture Studio Workspace, Settings Modal Footer Utilities and Done CTA, QuickCast Settings Modal (Windows), Recordings Save Folder Selector (+1 more)

### Community 41 - "Floating Control Bar Script"
Cohesion: 0.18
Nodes (9): camBtn, dragHandle, drawBtn, markerBtn, micBtn, pauseBtn, recDot, stopBtn (+1 more)

### Community 42 - "macOS Idle Window UI"
Cohesion: 0.31
Nodes (7): Microphone, Camera Bubble & Capture Aids Panel, Capture Source Selection Panel, QuickCast macOS Main Window (Idle State), Recent Recordings Library Grid, Recording Control & Status Panel, Recording Presets Strip, Top Navigation Bar

### Community 44 - "Windows Floating Control Bar UI"
Cohesion: 0.31
Nodes (8): Cam On Toggle Button, Draw Annotation Button, Windows Floating Control Bar, + Marker Button, Mic On Toggle Button, Pause Button, Recording Status Dot and Elapsed Timer (00:42), Stop Recording Button

### Community 45 - "Release Workflow Jobs"
Cohesion: 0.25
Nodes (8): runs-on, runs-on, jobs, build-macos, build-windows, publish-release, needs, runs-on

### Community 46 - "Release Workflow Steps"
Cohesion: 0.39
Nodes (8): steps, steps, steps, if, name, run, shell, uses

### Community 47 - "backend-helpers.js"
Cohesion: 0.25
Nodes (7): docFiles, errors, expectedInstallers, fs, path, pkg, rootDir

### Community 48 - "Release Workflow Triggers"
Cohesion: 0.29
Nodes (6): name, on, push, permissions, contents, tags

### Community 49 - "Release Workflow Cache Config"
Cohesion: 0.29
Nodes (7): with, cache, if-no-files-found, name, node-version, path, ref

### Community 50 - "QuickCast Capture Fixes & Enhancements Specification"
Cohesion: 0.18
Nodes (10): 1.5 Where Recordings Are Saved Today & Settings/Test Setup, 1. Current Architecture Summary, 3.1 Display Enumeration, 3.2 Single Canonical Coordinate System (Shared by E1 Selection, E1 Capture Crop, and E2 Outline), 3.4 Display Hot-Plug (Connect / Disconnect) During In-Progress Selection, 3. E1 Design — Multi-Monitor Region Capture, 6.3 Non-Destructive Guarantee (New Recordings Only), 6. E4 Design — Optional Date-Based Folder Organization (+2 more)

### Community 51 - "On-Screen Canvas Annotator"
Cohesion: 0.48
Nodes (5): drawStroke(), render(), resize(), resolveTokenColor(), scheduleRender()

### Community 52 - "Release Workflow Manual Dispatch"
Cohesion: 0.33
Nodes (6): tag, workflow_dispatch, description, required, type, inputs

### Community 53 - "macOS Installer Script"
Cohesion: 0.60
Nodes (4): fail(), install_app(), log(), install.sh script

### Community 54 - "Tray Icon Visual Asset"
Cohesion: 0.47
Nodes (6): Gray Circular Outer Ring, QuickCast Tray Icon, Recording Button and Lens Motif, Red Center Recording Dot, Dark Rounded Square Backdrop, OS System Tray / Menu Bar Asset

### Community 56 - "Unified Local Architecture Docs"
Cohesion: 0.40
Nodes (4): Unified Local Architecture Diagram, Hardware-Accelerated Encoding Pipeline, Native Clipboard Video File Paste, Platform Adapter Contract (darwin.js / win32.js)

### Community 57 - "Docs Favicon Visual Asset"
Cohesion: 0.60
Nodes (5): Amber Outer Ring, QuickCast Favicon, Coral Red Center Dot, Screen Recording Indicator Motif, Dark Rounded Square Backdrop

### Community 58 - "App Icon Visual Asset"
Cohesion: 0.60
Nodes (5): Dark Charcoal Squircle Backdrop, Gray Concentric Ring, QuickCast App Icon, Solid Red Center Dot, Screen Recording App Visual Identity

### Community 59 - "Renderer Test DOM Sandbox"
Cohesion: 0.60
Nodes (5): bootPermissionsScenario(), createDomSandbox(), createMockElement101(), readRenderer(), runAppBootstrapForPlatform()

### Community 62 - "Three-Tier Architecture Layers"
Cohesion: 0.50
Nodes (4): Electron Sandbox Tier (Compositor, WebAudio Mixer, Main Host IPC, Protected Overlays), Local Output Tier (Bundled FFmpeg Hardware Engine & Local Archive), OS Sources Tier (SCK/DesktopCapturer, WASAPI/SCK/BlackHole, Native Bridge), Cross-Platform System Audio Capture (WASAPI / SCK / BlackHole)

### Community 63 - "Release Tooling & Docs Gates"
Cohesion: 0.67
Nodes (3): Binary Staging (prepare-binaries.js), Dual-OS Release Workflow (release.yml), Docs Version Anti-Drift CI Gate (verify-docs-version.js)

### Community 68 - "1.1 How Capture Sessions Start and Stop Today"
Cohesion: 0.28
Nodes (3): 1.1 How Capture Sessions Start and Stop Today, TempSessionManager, writeFileAtomic()

### Community 69 - "5. E3 Design — Interactive Video Trimming on the Timeline"
Cohesion: 0.33
Nodes (6): 5.1 Unified Timeline Selection Model, 5.2 Timeline Mouse Interactions, 5.3 Coexistence With Existing In/Out Points, Typed Times, and Auto-Trim Pauses, 5.4 Keyboard Shortcuts (Complementary), 5.5 Explicit Decision — Multi-Section Export Behavior, 5. E3 Design — Interactive Video Trimming on the Timeline

## Knowledge Gaps
- **78 isolated node(s):** `ApplicationServices`, `CoreGraphics`, `-init`, `Captured API Inspector Window (Checkout Service 504 Timeout)`, `Top Navigation Bar (QuickCast Brand and Mode Tabs)` (+73 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 442 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `QuickCastEditor` connect `Lightweight Video Editor UI` to `5. E3 Design — Interactive Video Trimming on the Timeline`, `FFmpeg Export & Filter Pipeline`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `QuickCastEditor` (e.g. with `1.4 How Trimming Works Today` and `5.2 Timeline Mouse Interactions`) actually correct?**
  _`QuickCastEditor` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ApplicationServices`, `CoreGraphics`, `-init` to the rest of the system?**
  _78 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `main.js` be split into smaller, more focused modules?**
  _Cohesion score 0.05555555555555555 - nodes in this community are weakly interconnected._
- **Why does `1.4 How Trimming Works Today` connect `FFmpeg Export & Filter Pipeline` to `Lightweight Video Editor UI`, `QuickCast Capture Fixes & Enhancements Specification`?**
  _High betweenness centrality (0.067) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `setupIPC()` (e.g. with `.getStatus()` and `.setStatus()`) actually correct?**
  _`setupIPC()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Should `Main Studio Renderer App` be split into smaller, more focused modules?**
  _Cohesion score 0.12755102040816327 - nodes in this community are weakly interconnected._