# Graph Report - QuickCast  (2026-12-13)

## Corpus Check
- 96 files · ~154,364 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 16 file(s) not represented in the graph (top: .woff2 12, (none) 3, .xml 1)

## Summary
- 1562 nodes · 3013 edges · 101 communities (87 shown, 14 thin omitted)
- Extraction: 86% EXTRACTED · 14% INFERRED · 0% AMBIGUOUS · INFERRED: 411 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `ec7b3d32`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- main.js
- Main Studio Renderer App
- Lightweight Video Editor UI
- Self-Updating & Swap Scripts
- Annotator & Camera Bubble UI
- LocalStore
- CI Verification Workflow
- win32.js
- parity.test.js
- Docs Landing Page Features
- RecorderEngine
- Renderer Unit Test Mocks
- prepare-binaries.js
- macOS Swift Capture Helper
- darwin.js
- backend.test.js
- macOS Editor Screenshot UI
- App Icon Generator Script
- QuickCast Capture Fixes & Enhancements Specification
- Region Selector Overlay UI
- Windows Idle Window UI
- store.js
- macOS Recording Window UI
- Release Signing Secrets
- package.json
- verify-docs-version.js
- Design System & CSP Rules
- Capture-to-Share Workflow Docs
- Windows Recording Window UI
- timeline-selection.js
- Architecture Diagram SVG
- macOS Settings Modal UI
- Windows Editor Screenshot UI
- GuideModeController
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
- capture-session.js
- Release Workflow Triggers
- setupIPC
- QuickCast Guide Mode (Smart Capture) — `v2.0.0`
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
- capture-outline.test.js
- testProviderKey
- route-local.js
- lightbox.js
- 2.2 Evidence to Collect for Each Run
- guide-exporters.test.js
- image-ops.js
- canUseGuideMode
- route-api.js
- ref_node_assert
- Minors (6)
- NullTranscriptionProvider
- guide-capture.test.js
- route-prompt.js
- check-release-live.js
- QuickCast Guide Mode (Smart Capture) Specification
- getWindowInfo
- CaptureSource
- GuideCaptureSession
- guide-renderer.test.js
- sendRecordingCommand
- SecretStore
- guide-route-api.test.js
- guide-smart-local.test.js
- guide-store.test.js
- backend-helpers.js
- guide-ipc.test.js
- ref_node_path
- migration.test.js
- Hallmark Console Theme (Operate Mode)
- Smart Capture (Guide Mode) — Gate 2 Diff Review
- broadcastBubbleGeometry

## God Nodes (most connected - your core abstractions)
1. `setupIPC()` - 66 edges
2. `QuickCastEditor` - 50 edges
3. `GuideModeController` - 40 edges
4. `LocalStore` - 34 edges
5. `wireUIEvents()` - 33 edges
6. `RecorderEngine` - 27 edges
7. `GuideStore` - 24 edges
8. `env` - 17 edges
9. `exportEditedVideo()` - 17 edges
10. `main()` - 15 edges

## Surprising Connections (you probably didn't know these)
- `E3 — Interactive Timeline Trimming` --references--> `computeKeptIntervals()`  [INFERRED]
  docs/designs/capture-fixes.md → src/main/ffmpeg-service.js
- `3.2 `CaptureSource` Interface & Cross-Platform Native Hooks` --references--> `CaptureSource`  [INFERRED]
  docs/designs/smart-capture.md → src/main/guide/capture-source.js
- `In Scope` --references--> `SmartStepsProvider`  [INFERRED]
  docs/designs/smart-capture.md → src/main/guide/smart-provider.js
- `5. Smart Step Processing (Routes A, B & C)` --references--> `SmartStepsProvider`  [INFERRED]
  GUIDE_MODE.md → src/main/guide/smart-provider.js
- `4.3 Route B — Prompt Bundle (No API Key Needed)` --references--> `validateSmartResult()`  [INFERRED]
  docs/designs/smart-capture.md → src/main/guide/smart-schema.js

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

## Communities (101 total, 14 thin omitted)

### Community 0 - "main.js"
Cohesion: 0.13
Nodes (24): annotatorState, {
  app,
  BrowserWindow,
  ipcMain,
  desktopCapturer,
  systemPreferences,
  screen,
  shell,
  dialog,
  clipboard,
  globalShortcut,
  Menu,
  Tray,
  nativeImage,
  session,
  safeStorage
}, BUBBLE_SIZES, captureOutlineWindows, createMainWindow(), destroyAuxiliaryWindows(), ensureOutlineWindowForDisplay(), fs (+16 more)

### Community 1 - "Main Studio Renderer App"
Cohesion: 0.13
Nodes (46): 1.2 Capture Source Representation, 6.1 Setting & Advanced Settings UI, applyCapabilitiesUI(), checkRecovery(), escapeHtml(), formatAccelerator(), formatDuration(), formatSize() (+38 more)

### Community 3 - "Self-Updating & Swap Scripts"
Cohesion: 0.09
Nodes (32): buildMacElevatedHelperScript(), buildMacSwapScript(), buildWindowsUpdateScript(), crypto, downloadAndInstallUpdate(), downloadFileWithProgress(), { execFile, spawn }, execFileAsync() (+24 more)

### Community 4 - "Annotator & Camera Bubble UI"
Cohesion: 0.07
Nodes (33): On-Screen Annotation Canvas (#annotatorCanvas), QuickCast Annotator HTML (annotator.html), annotator.js Script Reference, Annotation Floating Toolbar (Pen, Arrow, Box, Swatches, Laser Fade, Undo, Clear, Done), controls, hideBtn, QuickCast Camera Bubble HTML (bubble.html), mirrorBtn (+25 more)

### Community 5 - "LocalStore"
Cohesion: 0.08
Nodes (17): 6.2 Folder Naming Format & Start-Date Semantics, 6.3 Non-Destructive Guarantee (New Recordings Only), 6. E4 Design — Optional Date-Based Folder Organization, BUILTIN_PRESETS, formatDateFolderName(), formatDurationHMS(), fs, getDefaultSaveFolder() (+9 more)

### Community 6 - "CI Verification Workflow"
Cohesion: 0.06
Nodes (32): APPLE_API_ISSUER, APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_ID, APPLE_TEAM_ID, CSC_KEY_PASSWORD, CSC_LINK (+24 more)

### Community 7 - "win32.js"
Cohesion: 0.09
Nodes (28): checkPermissions(), convertPhysicalRectToDip(), copyFileToClipboard(), crypto, ensureInputHelperCompiled(), failedCompileCache, findDotNetCompiler(), fs (+20 more)

### Community 8 - "parity.test.js"
Cohesion: 0.22
Nodes (8): assert, backendHelpersPath, fs, os, path, ROOT, store, test

### Community 9 - "Docs Landing Page Features"
Cohesion: 0.11
Nodes (25): Unified Local Process & Media Pipeline Diagram (architecture.svg), Live Camera Bubble Preview, Instant OS Clipboard File Paste (NSPasteboard & PowerShell FileDropList), Customizable Global Hotkeys, Client-Side Documentation Section Filter, Editable Capture Region (Draw to Adjust Mode), Full User Guide (docs/DOCUMENTATION.md), 30/60 fps Hardware Video Encoding (VideoToolbox, NVENC, Quick Sync, AMF) (+17 more)

### Community 10 - "RecorderEngine"
Cohesion: 0.06
Nodes (35): 1.1 How Capture Sessions Start and Stop Today, 2.3 Candidate Causes to Confirm or Eliminate, 3.1 Display Enumeration, 3.2 Single Canonical Coordinate System (Shared by E1 Selection, E1 Capture Crop, and E2 Outline), 3.3 Region Selection Across Display Topologies, 3.4 Display Hot-Plug (Connect / Disconnect) During In-Progress Selection, 3. E1 Design — Multi-Monitor Region Capture, E1 — Multi-Monitor Region Capture (+27 more)

### Community 11 - "Renderer Unit Test Mocks"
Cohesion: 0.08
Nodes (8): assert, createMockElement110(), fs, path, RENDERER_DIR, ROOT, test, vm

### Community 12 - "prepare-binaries.js"
Cohesion: 0.14
Nodes (19): binDir, buildDir, compileMacHelper(), compileMacTccAddon(), downloadFile(), ensureDir(), { execFileSync, spawnSync }, fs (+11 more)

### Community 13 - "macOS Swift Capture Helper"
Cohesion: 0.13
Nodes (12): AppKit, ApplicationServices, CoreGraphics, Foundation, makeAppIcon(), makeTrayIcon(), savePNG(), axStr() (+4 more)

### Community 14 - "darwin.js"
Cohesion: 0.10
Nodes (26): 3.3 Guided Permissions (macOS), buildPermissionsReport(), PERMISSION_SETTINGS_URLS, checkNativeScreenPreflight(), checkPermissions(), checkSystemAudioSupport(), { execFile, spawn }, fs (+18 more)

### Community 15 - "backend.test.js"
Cohesion: 0.05
Nodes (57): 1.4 How Trimming Works Today, 5.5 Explicit Decision — Multi-Section Export Behavior, fs, os, path, { pathToFileURL }, runScreenshotCapture(), assert (+49 more)

### Community 16 - "macOS Editor Screenshot UI"
Cohesion: 0.16
Nodes (14): Resizable Dashed Blur Region Canvas Overlay, Time-Bounded Blur Regions Card (From/To Seconds), Chapter Markers Card (Timestamped Annotations), Clip Metadata and File Action Header (ISSUE-4821), Crop Frame Aspect Ratio Card (Original, 16:9, 4:3, 1:1), Cuts and Auto-Trim Pauses Card, QuickCast Mac Editor View UI Screenshot, Export Edited File Presets Card (1080p MP4, Email <10MB MP4, GIF) (+6 more)

### Community 17 - "App Icon Generator Script"
Cohesion: 0.20
Nodes (6): build_ico(), encode_png(), lerp(), main(), render_icon(), sdf_rounded_rect()

### Community 18 - "QuickCast Capture Fixes & Enhancements Specification"
Cohesion: 0.12
Nodes (18): 1.5 Where Recordings Are Saved Today & Settings/Test Setup, 1. Current Architecture Summary, 4.1 Auxiliary Overlay Architecture & Rendering per Target Type, 4.2 Tracking Target Window Movement and Resizing, 4.3 Avoiding Appearance in the Recording Itself, 4.4 Secondary Displays and Mixed Scale Factors, 4. E2 Design — Visual Capture Target Outline, 7. Per-Item Acceptance Criteria and Tests (+10 more)

### Community 19 - "Region Selector Overlay UI"
Cohesion: 0.20
Nodes (19): 1.3 Coordinates, Displays, and Overlays Today, applyAspectPreset(), applyCoordinatedSync(), applyInputs(), applySeamAndHandles(), clampRegion(), computeLocalBoxFallback(), confirmSelection() (+11 more)

### Community 20 - "Windows Idle Window UI"
Cohesion: 0.15
Nodes (15): Camera Bubble Controls Panel, Capture Aids Toggle Panel, Center Capture Source Configuration Panel, Case/Project ID Input & Filename Preview, Visual Display Thumbnail Picker, Microphone & Windows WASAPI Loopback Audio Panel, Preset-Driven Quick Configuration Pattern, Recent Recordings Library Grid (+7 more)

### Community 21 - "store.js"
Cohesion: 0.18
Nodes (6): { execSync }, path, fs, path, fs, path

### Community 22 - "macOS Recording Window UI"
Cohesion: 0.18
Nodes (14): Active Recording Status Card (00:42 Live Timer & Config Chips), Microphone & Native macOS System Audio Controls, Camera Bubble Controls (Size S/M/L, Position, Mirror, Preview), Capture Aids Toggles (3s timer, Click ring, Keys), Capture Source Panel (Mode, Resolution, Frame Rate), Case or Project ID Input & Dynamic MP4 Filename Preview, Multi-Display Thumbnail Picker (Built-in Retina & External Display), Keyboard Shortcut Legend (Start/Stop, Pause, Marker, Draw) (+6 more)

### Community 23 - "Release Signing Secrets"
Cohesion: 0.13
Nodes (15): APPLE_API_ISSUER, APPLE_API_KEY, APPLE_API_KEY_ID, APPLE_APP_SPECIFIC_PASSWORD, APPLE_ID, APPLE_TEAM_ID, CSC_KEY_PASSWORD, CSC_LINK (+7 more)

### Community 24 - "package.json"
Cohesion: 0.04
Nodes (40): author, bugs, url, dependencies, description, devDependencies, electron@35.7.5, electron-builder@^26.18.0 (+32 more)

### Community 25 - "verify-docs-version.js"
Cohesion: 0.14
Nodes (12): collectPagesHtmlFiles(), docsDir, errors, expectedInstallers, fs, fullInstallerDocFiles, lightboxJsPath, path (+4 more)

### Community 26 - "Design System & CSP Rules"
Cohesion: 0.31
Nodes (8): Contributing Guide, QuickCast Design System (DESIGN.md), Motion, Focus & Reduced-Motion Rules, QuickCast Docs 404 Page, QuickCast User & Architecture Guide (v1.2.5), Customizable Global Hotkeys, QuickCast v1.2.5 Application, QuickCast Unified Cross-Platform Merge Plan (v1.2.0)

### Community 27 - "Capture-to-Share Workflow Docs"
Cohesion: 0.15
Nodes (9): Crash Recovery Branch (.quickcast-temp/*.webm), Multi-Target Export & Share Outputs (1080p MP4, Email 720p MP4, GIF, Clipboard Share), Capture to Share Workflow Diagram, Case ID Naming & .txt Metadata Sidecar, Non-Destructive Lightweight Editor, v1.2.4 Editable Regions, Editor Crop & Clean Exit Design Doc, Non-Destructive Editor Video Crop (MP4 + GIF), Two-Phase Editable Capture Region Selector (+1 more)

### Community 28 - "Windows Recording Window UI"
Cohesion: 0.19
Nodes (11): Camera Bubble Overlay Controls (Device, Size S/M/L, Position, Mirror, Preview), Capture Aids Toggles (3s timer, Click ring, Keys), Capture Source Selector (Mode, Resolution, Frame Rate, Display Picker), Case or Project ID Input & Live MP4 Filename Preview, Microphone & Windows WASAPI Loopback Audio Controls, Recent Recordings Grid (Import MP4, Sync & Refresh, Search), Recording Presets Bar (Bug report, Tutorial / how-to, Quick share, Save Preset), Active Recording Status Panel (00:42 Timer, Stop, Pause, Marker) (+3 more)

### Community 29 - "timeline-selection.js"
Cohesion: 0.20
Nodes (18): 5.1 Unified Timeline Selection Model, 5.2 Timeline Mouse Interactions, 5.3 Coexistence With Existing In/Out Points, Typed Times, and Auto-Trim Pauses, 5.4 Keyboard Shortcuts (Complementary), 5. E3 Design — Interactive Video Trimming on the Timeline, addOrReplaceSection(), clamp(), cloneState() (+10 more)

### Community 30 - "Architecture Diagram SVG"
Cohesion: 0.26
Nodes (13): 30/60fps Compositor (Bubble · Clicks · Keys), Electron Sandbox Tier, Hardware Engine FFmpeg (VideoToolbox · NVENC·QSV·AMF), Local Archive (MP4 + .txt + GIF), Local Output Tier, Main Host IPC (fsync .webm), Mic & System Audio (WASAPI · SCK / BlackHole), OS Native Bridge (Swift NSPasteboard · PS FileDrop) (+5 more)

### Community 31 - "macOS Settings Modal UI"
Cohesion: 0.23
Nodes (12): Auto-Trim Pause Threshold Input (1.5s), Behavior and Audio Toggle Rows, Two-Column Capture & Camera Defaults Grid, QuickCast Settings Modal Dialog, Dimmed Main Capture Workspace Backdrop, Modal Footer Diagnostics, Version, and Done CTA, Global Hotkeys Configuration Panel, macOS-Native Capture & System Integration (+4 more)

### Community 32 - "Windows Editor Screenshot UI"
Cohesion: 0.23
Nodes (11): Blur Regions Panel, Chapter Markers Panel, Clip Metadata & Action Header, Crop Frame & Aspect Ratio Panel, Cuts & Auto-Trim Pauses Panel, QuickCast Editor View (Windows UI Screenshot), Export Edited File Presets Panel, Timed Sensitive-Data Blur Redaction (+3 more)

### Community 34 - "Region Selector Unit Tests"
Cohesion: 0.20
Nodes (11): assert, createCoordinatedOverlay(), createMockElement(), fs, loadRegionSelectorDom(), path, REGION_HTML_PATH, REGION_JS_PATH (+3 more)

### Community 35 - "adapter-contract.test.js"
Cohesion: 0.14
Nodes (12): applyCaptureExclusion(), getCapabilities(), getEncoderArgs(), getHardwareEncoderCandidates(), applyCaptureExclusion(), checkSystemAudioSupport(), getCapabilities(), getEncoderArgs() (+4 more)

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
Cohesion: 0.17
Nodes (10): camBtn, clickCountLabel, dragHandle, drawBtn, markerBtn, micBtn, pauseBtn, recDot (+2 more)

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
Cohesion: 0.19
Nodes (15): steps, steps, steps, if, name, run, shell, uses (+7 more)

### Community 47 - "capture-session.js"
Cohesion: 0.19
Nodes (14): Automated Unit & Integration Tests (`npm test`), buildNormalizedFieldBlur(), fs, isPointInRect(), mapCropBlurToFull(), path, rerenderStepImage(), applyBlurRegions() (+6 more)

### Community 48 - "Release Workflow Triggers"
Cohesion: 0.29
Nodes (6): name, on, push, permissions, contents, tags

### Community 49 - "setupIPC"
Cohesion: 0.13
Nodes (17): computeAnnotatorBounds(), bgraToRgba(), broadcastAnnotatorState(), checkAllPermissions(), cleanupRecoverablePaths(), createOrShowAnnotatorWindow(), findRecoverablePaths(), getEffectivePlatformAdapter() (+9 more)

### Community 50 - "QuickCast Guide Mode (Smart Capture) — `v2.0.0`"
Cohesion: 0.18
Nodes (11): 1. Overview & Screenshots, 3. Permissions & Why, 4. Data Model & Local Storage, 5. Smart Step Processing (Routes A, B & C), 6. Getting an API Key, 7. Step Editor & Exports, 9. Architecture, macOS 13+ (+3 more)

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
Cohesion: 0.48
Nodes (7): bootEditor(), bootPermissionsScenario(), createDomSandbox(), createMockElement101(), readRenderer(), runAppBootstrapForPlatform(), runWindowRecordingCheck()

### Community 62 - "Three-Tier Architecture Layers"
Cohesion: 0.50
Nodes (4): Electron Sandbox Tier (Compositor, WebAudio Mixer, Main Host IPC, Protected Overlays), Local Output Tier (Bundled FFmpeg Hardware Engine & Local Archive), OS Sources Tier (SCK/DesktopCapturer, WASAPI/SCK/BlackHole, Native Bridge), Cross-Platform System Audio Capture (WASAPI / SCK / BlackHole)

### Community 63 - "Release Tooling & Docs Gates"
Cohesion: 0.67
Nodes (3): Binary Staging (prepare-binaries.js), Dual-OS Release Workflow (release.yml), Docs Version Anti-Drift CI Gate (verify-docs-version.js)

### Community 68 - "capture-outline.test.js"
Cohesion: 0.22
Nodes (8): { applyOutlineUpdateToDom }, assert, DUAL_DISPLAYS, fs, geom, path, ROOT, test

### Community 69 - "testProviderKey"
Cohesion: 0.22
Nodes (10): 4.4 Route C — User's Own API Key (Optional, Main-Process Only), getProviderMeta(), isTrustedProviderKeyUrl(), PROVIDER_CATALOG, TRUSTED_KEY_PAGE_URLS, validateBaseUrl(), ApiSmartStepsProvider, fetchWithTimeout() (+2 more)

### Community 70 - "route-local.js"
Cohesion: 0.23
Nodes (12): Majors, resolveContainedPath(), contextChanged(), detectPasswordStep(), fs, generateRawTitle(), generateStepDescription(), isQuickCastStep() (+4 more)

### Community 71 - "lightbox.js"
Cohesion: 0.43
Nodes (5): enhanceContentImages(), openThisImage(), getImageMeta(), isExcludedImage(), openLightbox()

### Community 72 - "2.2 Evidence to Collect for Each Run"
Cohesion: 0.40
Nodes (5): 2.2 Evidence to Collect for Each Run, copyFileToClipboard(), resolveHelperPath(), runHelper(), startInputMonitor()

### Community 73 - "guide-exporters.test.js"
Cohesion: 0.09
Nodes (32): 2.1 On-Disk Layout, 6. Exports, buildGuideExportBaseName(), buildGuideHtml(), buildSkillMarkdown(), buildSkillMetadataDefaults(), escapeHtml(), escapeYamlString() (+24 more)

### Community 74 - "image-ops.js"
Cohesion: 0.18
Nodes (13): 4.1 Shared Output Shape & Schema Validator, 4.2 Route A — Local Heuristics (Default, Offline, Zero-Key), 4.3 Route B — Prompt Bundle (No API Key Needed), 4. Smart Step Processing, blendPixel(), computeImageDiffRatio(), crc32(), CRC_TABLE (+5 more)

### Community 75 - "canUseGuideMode"
Cohesion: 0.29
Nodes (9): 7. Entitlements Seam, Blockers, Findings & Triage (Round 1), Minors, 8. Entitlements Seam, { entitlements }, canUseGuideMode(), limits() (+1 more)

### Community 77 - "route-api.js"
Cohesion: 0.19
Nodes (10): Blockers (7), decodePngRgba(), downscaleRgbaMaxWidth(), paethPredictor(), buildStepPayload(), fs, loadDownscaledImageBase64(), path (+2 more)

### Community 78 - "ref_node_assert"
Cohesion: 0.22
Nodes (6): assert, geom, path, test, assert, test

### Community 79 - "Minors (6)"
Cohesion: 0.33
Nodes (5): Gate 1 Spec Review — `docs/designs/smart-capture.md`, Majors (11), Minors (6), Resolution Status (Round 1 -> Round 2), Round 1 Findings

### Community 80 - "NullTranscriptionProvider"
Cohesion: 0.21
Nodes (7): 3.1 Session Lifecycle & Hotkeys, 3.2 `CaptureSource` Interface & Cross-Platform Native Hooks, 3.5 Optional Voice Narration & Transcription Seam, 3. Capture Engine, 2. How Capture Works, NullTranscriptionProvider, TranscriptionProvider

### Community 81 - "guide-capture.test.js"
Cohesion: 0.15
Nodes (7): assert, EventEmitter, fs, MockCaptureSource, os, path, test

### Community 82 - "route-prompt.js"
Cohesion: 0.19
Nodes (16): applyPromptImport(), buildPromptMarkdown(), exportPromptBundle(), fs, path, previewPromptImport(), applySmartResultToGuide(), computeSmartDiffPreview() (+8 more)

### Community 83 - "check-release-live.js"
Cohesion: 0.24
Nodes (9): checkUrlStatus(), collectInstallerLinks(), docFiles, expectedAssets, fs, main(), path, pkg (+1 more)

### Community 84 - "QuickCast Guide Mode (Smart Capture) Specification"
Cohesion: 0.17
Nodes (10): 10. Open Questions, 2.2 Typed `Guide` Schema, 2.3 Typed `GuideStep` Schema, 2. Data Model & Storage, 5. Step Editor & Guides Library, 8. Tests & Acceptance Checklist, 9. Definition of Done, Manual Acceptance Checklist (For User Verification in Person) (+2 more)

### Community 85 - "getWindowInfo"
Cohesion: 0.24
Nodes (10): 2.1 Reproduction Matrix, 2.4 Confirmed Cause *(Amended — Prompt 3 Diagnosis)*, 2.5 Fix Design *(Amended — Prompt 3 Diagnosis)*, 2.6 Regression Test Specification *(Amended — Prompt 3 Diagnosis)*, 2. Bug Diagnosis Plan — App-Window Recording Auto-Stopping at ~1.2s, Candidate Cause Elimination, Remaining Windows 10/11 Hardware Verification Notes, Reproduction Matrix Results (`R1`–`R9`) (+2 more)

### Community 86 - "CaptureSource"
Cohesion: 0.27
Nodes (3): CaptureSource, NativeCaptureSource, normalizeButton()

### Community 88 - "guide-renderer.test.js"
Cohesion: 0.20
Nodes (7): assert, fs, path, RENDERER_DIR, ROOT, test, vm

### Community 89 - "sendRecordingCommand"
Cohesion: 0.17
Nodes (8): RecordingLifecycleGuard, registerHotkeysWithRegistry(), buildAppMenu(), getTrayIconPath(), registerGlobalHotkeys(), sendRecordingCommand(), syncTrayEnabled(), updateTrayMenu()

### Community 91 - "guide-route-api.test.js"
Cohesion: 0.25
Nodes (6): assert, fs, makePngBuffer(), os, path, test

### Community 92 - "guide-smart-local.test.js"
Cohesion: 0.29
Nodes (7): encodePngRgba(), assert, fs, os, path, test, writeSolidPng()

### Community 93 - "guide-store.test.js"
Cohesion: 0.29
Nodes (5): assert, fs, os, path, test

### Community 94 - "backend-helpers.js"
Cohesion: 0.16
Nodes (14): checkForUpdates(), computeControlBarBounds(), computeCountdownBounds(), fs, HOTKEY_ACTIONS, importMp4Files(), isNewerVersion(), listRecoverableSessions() (+6 more)

### Community 95 - "guide-ipc.test.js"
Cohesion: 0.25
Nodes (7): DEFAULT_HOTKEYS, assert, fs, os, path, ROOT, test

### Community 96 - "ref_node_path"
Cohesion: 0.29
Nodes (5): assert, fs, mainSrc, path, test

### Community 97 - "migration.test.js"
Cohesion: 0.29
Nodes (5): assert, fs, os, path, test

### Community 98 - "Hallmark Console Theme (Operate Mode)"
Cohesion: 0.40
Nodes (4): Renderer Design Token Rule, CSS Color Tokens (src/renderer/tokens.css), Self-Hosted Typography (Host Grotesk & Atkinson Hyperlegible Mono), Three-Bay Home Workbench

### Community 99 - "Smart Capture (Guide Mode) — Gate 2 Diff Review"
Cohesion: 0.50
Nodes (3): Round 2 Verification (after `70e4083`), Smart Capture (Guide Mode) — Gate 2 Diff Review, Summary Counts (Round 1)

### Community 100 - "broadcastBubbleGeometry"
Cohesion: 1.00
Nodes (4): broadcastBubbleGeometry(), createOrShowBubbleWindow(), getBubbleDefaultBounds(), getBubblePxSize()

## Knowledge Gaps
- **78 isolated node(s):** `ApplicationServices`, `CoreGraphics`, `-init`, `Captured API Inspector Window (Checkout Service 504 Timeout)`, `Top Navigation Bar (QuickCast Brand and Mode Tabs)` (+73 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 592 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **14 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `QuickCastEditor` connect `Lightweight Video Editor UI` to `RecorderEngine`, `timeline-selection.js`, `backend.test.js`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Are the 7 inferred relationships involving `setupIPC()` (e.g. with `.getStatus()` and `.setStatus()`) actually correct?**
  _`setupIPC()` has 7 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ApplicationServices`, `CoreGraphics`, `-init` to the rest of the system?**
  _78 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `main.js` be split into smaller, more focused modules?**
  _Cohesion score 0.12615384615384614 - nodes in this community are weakly interconnected._
- **Why does `jobs` connect `Release Workflow Jobs` to `Release Workflow Triggers`?**
  _High betweenness centrality (0.045) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `QuickCastEditor` (e.g. with `1.4 How Trimming Works Today` and `5.2 Timeline Mouse Interactions`) actually correct?**
  _`QuickCastEditor` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `Main Studio Renderer App` be split into smaller, more focused modules?**
  _Cohesion score 0.12979591836734694 - nodes in this community are weakly interconnected._