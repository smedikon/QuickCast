# QuickCast Guide Mode (Smart Capture) Specification

**Status:** Implemented (`v2.0.0`, `2026-12-12`, merge commit `b941d76`)  
**Version:** `2.0.0` (bumped from `1.2.5` in Phase 5)  
**Target Repository:** QuickCast (Electron `35.7.5`, Node `>=20.0.0`, macOS 13+ & Windows 10/11)  
**Cross-Links:** [Guide Mode User Guide (`GUIDE_MODE.md`)](../../GUIDE_MODE.md) · [Graphify Report](../../graphify-out/GRAPH_REPORT.md) · [Live Interactive Graph](https://smedikon.github.io/QuickCast/graphify-out/graph.html)

---

## Table of Contents

- [1. Scope and Non-Goals](#1-scope-and-non-goals)
- [2. Data Model & Storage](#2-data-model--storage)
- [3. Capture Engine](#3-capture-engine)
- [4. Smart Step Processing](#4-smart-step-processing)
- [5. Step Editor & Guides Library](#5-step-editor--guides-library)
- [6. Exports](#6-exports)
- [7. Entitlements Seam](#7-entitlements-seam)
- [8. Tests & Acceptance Checklist](#8-tests--acceptance-checklist)
- [9. Definition of Done](#9-definition-of-done)
- [10. Open Questions](#10-open-questions)

---

## 1. Scope and Non-Goals

QuickCast `v2.0.0` adds **Guide Mode (Smart Capture)** as a strictly additive workflow alongside existing video recording (`screen`, `window`, `region`) and the non-destructive MP4/GIF editor.

### In Scope
- Global click-triggered capture of screenshots, click coordinates, active app/window metadata, and optional OS accessibility element labels while the user performs a task.
- Automatic local-first distillation of raw clicks into a numbered, editable step-by-step tutorial (`Smart Steps`) while permanently preserving the full `All Clicks` (`rawSteps`) history.
- Three smart step processing routes behind a single `SmartStepsProvider` interface and schema validator:
  - **Route A (Local heuristics)**: default, offline, deterministic, zero-key.
  - **Route B (Prompt bundle)**: export `prompt.md`, `steps.json`, `schema.json`, and `images/`, then import and validate the user's AI-generated JSON with diff preview.
  - **Route C (User's own API key)**: optional main-process adapters for Gemini, Anthropic (Claude), and OpenAI-compatible endpoints (OpenAI, OpenRouter, Perplexity, internal endpoints) using keys stored in the OS keychain via Electron `safeStorage`.
- Dedicated Guide Library & Step Editor matching QuickCast's existing Hallmark Console (`tokens.css` / `DESIGN.md`) UI without modifying existing video recording behavior or styling.
- One-click exports from the current edited state: self-contained HTML (SharePoint-compatible), PDF (`printToPDF`), Markdown `.zip` with relative `assets/`, and `SKILL.md` with editable YAML frontmatter.

### Explicit Non-Goals
- **No accounts or authentication**: zero user sign-in, zero workspace accounts.
- **No cloud sync or telemetry**: all guides, screenshots, and settings remain on the user's machine.
- **No paywall, licensing, or upgrade UI**: no plan gates, usage limits, or upgrade prompts; only a single internal entitlements seam (`src/main/guide/entitlements.js`).
- **No developer-paid AI**: QuickCast ships with zero embedded API keys and never proxies AI calls.
- **No new runtime npm dependencies**: `package.json` `"dependencies"` remains `{}` so universal macOS builds (`electron-builder --mac --universal`) and Windows builds stay zero-dependency and codesign cleanly.
- **No changes to existing video recording modes**: `RecorderEngine`, `QuickCastEditor` (video), `TempSessionManager`, and existing presets keep their exact behavior.

---

## 2. Data Model & Storage

### 2.1 On-Disk Layout

Guides are stored under Electron's `app.getPath('userData')` in a dedicated `guides/` directory, isolated from video `saveFolder` and `library.json`:

```text
<userData>/guides/
  <guideId>/
    guide.json
    assets/
      step-001-full.png
      step-001.png
      step-002-full.png
      step-002.png
      narration.webm        # optional, present only when voice narration was recorded
```

- All JSON writes use `writeJsonAtomic()` from `src/main/store.js`.
- `guide.json` stores **relative asset paths** (e.g., `assets/step-001.png`) rather than absolute host paths, making guides portable and preventing user home-directory leaks in prompt bundles or exports.
- Asset resolution in `GuideStore` (`src/main/guide/guide-store.js`) normalizes and verifies that every resolved path stays strictly within `<userData>/guides/<guideId>/` (rejecting any `..` path traversal).

### 2.2 Typed `Guide` Schema

```js
/**
 * @typedef {Object} SmartSource
 * @property {'local'|'prompt'|'api'} route
 * @property {string} provider        // 'local-heuristics' | 'prompt-bundle' | 'gemini' | 'anthropic' | 'openai-compatible'
 * @property {string} [model]
 * @property {string} processedAt     // ISO-8601 timestamp
 */

/**
 * @typedef {Object} Guide
 * @property {string} id              // e.g. 'guide-1765580000000-a1b2'
 * @property {number} schemaVersion   // 1
 * @property {string} title
 * @property {string} caseId          // '' by default; optional Case / Ticket / Project ID for export filename prefixing
 * @property {string} createdAt       // ISO-8601
 * @property {string} updatedAt       // ISO-8601
 * @property {string} sourceApp       // primary app name (first non-QuickCast app) or ''
 * @property {string[]} sourceApps    // distinct app names captured
 * @property {GuideStep[]} rawSteps   // immutable raw click history (never deleted by smart edits)
 * @property {GuideStep[]|null} smartSteps // null until processed; editable tutorial steps
 * @property {string[]} droppedStepIds // raw step IDs excluded from smartSteps
 * @property {SmartSource|null} smartSource
 * @property {string} summary         // '' by default
 * @property {string|null} narrationAudioPath // relative path e.g. 'assets/narration.webm'
 */
```

### 2.3 Typed `GuideStep` Schema

```js
/**
 * @typedef {Object} CropRect
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * @typedef {Object} BlurBox
 * @property {string} id
 * @property {number} x               // normalized 0..1 relative to imagePath
 * @property {number} y               // normalized 0..1 relative to imagePath
 * @property {number} w               // normalized 0..1
 * @property {number} h               // normalized 0..1
 */

/**
 * @typedef {Object} GuideStep
 * @property {string} id              // e.g. 'step-001'
 * @property {number} index           // 1-based display order within its list
 * @property {number} timestampMs     // elapsed ms since guide capture start
 * @property {'click'|'doubleClick'|'manual'} type
 * @property {'left'|'right'|'middle'|null} button
 * @property {string|null} screenshotPath // relative path to full display frame ('assets/step-001-full.png')
 * @property {string|null} imagePath      // relative path to cropped, ring-marked image ('assets/step-001.png')
 * @property {number|null} clickX         // display-relative logical X (or null for manual)
 * @property {number|null} clickY         // display-relative logical Y (or null for manual)
 * @property {{x:number,y:number,width:number,height:number,scaleFactor?:number}|null} displayBounds
 * @property {CropRect|null} cropRect     // logical px rect within display
 * @property {string} appName
 * @property {string} windowTitle
 * @property {string|null} elementLabel   // OS accessibility element label, null if unavailable
 * @property {string} rawTitle            // deterministic Route A / context title
 * @property {string} title               // editable step title
 * @property {string} description         // editable 1-2 sentence instruction
 * @property {string} [narrationText]
 * @property {boolean} redacted           // true if password/secure field detected or manually blurred
 * @property {BlurBox[]} redactionRegions // normalized blur regions applied to imagePath
 * @property {string|null} sourceStepId   // links smartStep back to originating rawStep.id (null for manual steps)
 */
```

---

## 3. Capture Engine

### 3.1 Session Lifecycle & Hotkeys

- **Start / Stop**: Triggered from the Guides Library (**Start Guide Capture** button) or global hotkey `guideStartStop` (default `CommandOrControl+Shift+G`), added to `DEFAULT_HOTKEYS` in `src/main/store.js` and `HOTKEY_ACTIONS` in `src/main/backend-helpers.js`. `registerHotkeysWithRegistry()` in `src/main/backend-helpers.js` is updated to iterate `HOTKEY_ACTIONS` dynamically rather than hardcoding 4 keys.
- **Pause / Resume**: Reuses the existing `pauseResume` hotkey (`CommandOrControl+Shift+P`) when a Guide capture session is active, and the Pause/Resume button on the floating control pill.
- **Entitlements gate**: `canUseGuideMode()` is checked before starting a Guide capture session.
- **Floating Control Pill (reusing `controlbar`)**:
  - Reuse the existing `controlBarWindow` (`src/renderer/controlbar.html`, `src/renderer/controlbar.js`, `src/preload/controlbar-preload.js`) with a `mode: 'guide'` state payload (always-on-top, frameless, transparent, `skipTaskbar: true`, `platform.applyCaptureExclusion(win, true)`, `connect-src 'none'`, zero literal hexes).
  - In `mode: 'guide'`, hides mic/cam/draw/marker buttons and displays: live recording/paused LED dot, elapsed `MM:SS` timer, captured click count (`0 clicks`), **Pause/Resume** button, and **Stop** button.

### 3.2 `CaptureSource` Interface & Cross-Platform Native Hooks

Rather than adding `uiohook-napi` (which introduces native prebuild/universal-macOS signing risk and breaks zero-dependency `package.json`), Guide Mode isolates global input listening behind a `CaptureSource` interface (`src/main/guide/capture-source.js`) that wraps the repo's existing native helpers:

- **macOS (`native/macos/quickcast-mac-helper.swift` + `src/main/platform/darwin.js`)**:
  - `startInputMonitor()` already spawns `quickcast-mac-helper monitor-input` (`NSEvent.addGlobalMonitorForEvents` for `.leftMouseDown`, `.rightMouseDown`, `.otherMouseDown`, emitting `{ type: 'click', x, y, button, ts }` in top-left global DIP coordinates).
  - Extend `quickcast-mac-helper.swift` with `click-context <x> <y>` returning JSON `{ appName, windowTitle, ownerPid, elementLabel, isPasswordField, fieldBounds }`:
    - Uses `NSWorkspace.shared.frontmostApplication` for `appName` and `ownerPid`.
    - Uses `CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)` to match the topmost non-QuickCast window containing `(x, y)` for `windowTitle`.
    - When `AXIsProcessTrusted()` is true, queries `AXUIElementCreateSystemWide()` -> `AXUIElementCopyElementAtPosition` for `kAXTitleAttribute` / `kAXDescriptionAttribute` / `kAXValueAttribute` (omitting value for secure fields), `kAXRoleAttribute`, `kAXSubroleAttribute`, `kAXPositionAttribute`, and `kAXSizeAttribute`. Sets `isPasswordField: true` when `kAXSubroleAttribute == "AXSecureTextField"` or role/title indicates a password input.
- **Windows (`src/main/platform/win32.js`)**:
  - `startInputMonitor()` already compiles and spawns `qc-input-helper.exe` (`GetAsyncKeyState` + `GetCursorPos`). When `dpiAware: true` is passed (`--dpi-aware=1` for Guide Mode), `Main()` calls `EnablePerMonitorDpi()` so `GetCursorPos` returns consistent physical pixels; `CaptureSource` normalizes `button` (`'left'`->`0`, `'right'`->`2`, `'middle'`->`1`), synthesizes `ts = Date.now()` when absent, and converts physical pixels to Electron DIPs via `screen.screenToDipPoint` before display matching and bounds checks.
  - Extend `CSHARP_HELPER_SOURCE` with `--click-context <x> <y>` using pure COM/Win32 P/Invoke (`System.dll` only, zero extra assembly dependencies so `csc.exe` compiles reliably):
    - `GetForegroundWindow` + `GetWindowThreadProcessId` + `Process.GetProcessById` for `appName` and `ownerPid`, plus `GetWindowText` for `windowTitle`.
    - Query Windows UI Automation (`IUIAutomation` COM vtable P/Invoke `ElementFromPoint`) for `CurrentIsPassword`, `CurrentName` (`elementLabel`), and `CurrentBoundingRectangle` (`fieldBounds` in physical pixels, converted to DIPs in `win32.js`), with Win32 `WindowFromPoint` + `GetClassName` + `GetWindowLong(GWL_STYLE)` (`ES_PASSWORD = 0x0020`) + `SendMessageTimeout(EM_GETPASSWORDCHAR)` (`200ms` timeout) + `GetWindowRect` as fallback (never reading password text).
- **Platform Adapter Contract**: Add `'getClickContext'` to `ADAPTER_METHODS` in `src/main/platform/index.js` and `REQUIRED_METHODS` in `test/platform/adapter-contract.test.js`. Both `darwin.js` and `win32.js` export `getClickContext(x, y, ctx)` returning `{ appName, windowTitle, ownerPid, elementLabel, isPasswordField, fieldBounds }`, bounded by a `350ms` timeout so capture never blocks. If accessibility/element data is unavailable, `elementLabel` remains `null` and capture proceeds normally.

### 3.3 Guided Permissions (macOS)

- Extend `#permissionsModal` in `src/renderer/index.html` and `renderPermissions()` in `src/renderer/app.js` with an **Accessibility** permission row (`#permAxBadge`, `#permAxRequestBtn`, `#permAxOpenBtn`), using the already-existing `permissions.accessibility` field returned by `darwin.checkPermissions()` and `darwin.requestPermission('accessibility')` / `darwin.openPermissionSettings('accessibility')`.
- Plain-language copy explains why: *"Used to detect global mouse clicks, window titles, and clicked button labels in Guide Mode. Without it, Guide Mode cannot capture clicks outside QuickCast."*
- On Windows (`capabilities.needsPermissionsFlow === false`), the permissions modal remains hidden as today.

### 3.4 Per-Click Screenshot Capture, Cropping & Ring Marking

On each click event `(x, y, button, ts)` from `CaptureSource`:
1. **Self-click exclusion (non-negotiable)**: Reject the click immediately if:
   - `(x, y)` falls inside the bounds of any visible always-on-top QuickCast overlay (`controlBarWindow`, `bubbleWindow`, `countdownWindow`, `captureOutlineWindows`, `annotatorWindow`, `regionSelectorWindows`), OR
   - `context.ownerPid === process.pid` or `context.appName === 'QuickCast'` (so clicks on `mainWindow` are excluded when QuickCast is foreground, without blocking clicks on foreground apps behind `mainWindow`).
2. **Pause check**: Ignore clicks while session state is `'paused'`.
3. **Serialized async capture queue & parallel context**:
   - Immediately trigger `desktopCapturer.getSources({ types: ['screen'], thumbnailSize })` in parallel with `getClickContext(x, y)` so the pre/at-click frame is captured before UI transitions.
   - Serialize step numbering, asset writes, and `guide.json` updates through a per-session async queue so rapid clicks never race or reorder.
   - If `desktopCapturer` returns empty (e.g., Screen Recording revoked mid-session) or a disk write fails, emit a non-fatal warning to the UI and continue/preserve already captured steps.
4. **Display & frame capture**:
   - Locate target display via `screen.getDisplayNearestPoint({ x, y })`.
   - Use `source.thumbnail.toBitmap()` + `source.thumbnail.getSize()` in Electron main (avoiding redundant PNG encode -> decode roundtrips).
5. **Crop, Blur & Click Ring (`src/main/guide/image-ops.js`)**:
   - Compute `cropRect` in logical display pixels: `960 × 640` (or clamped to display width/height if smaller) centered on `(clickX, clickY)` and clamped to `[0, displayBounds.width - cropW]`, `[0, displayBounds.height - cropH]`.
   - Scale to native pixel coordinates using `imgW / displayBounds.width` and `imgH / displayBounds.height`.
   - If `isPasswordField` is true (or `elementLabel` / `windowTitle` matches secure password input cues), compute normalized `fieldBounds` relative to `cropRect` (or a `220×44` fallback box centered at the click point), store in `step.redactionRegions`, set `step.redacted = true`, and blur that region in **both** the full frame (`assets/step-NNN-full.png`) and the cropped image (`assets/step-NNN.png`).
   - `imagePath` is always rendered from `screenshotPath` -> `cropRect` -> apply `redactionRegions` -> draw click ring last (so blurs never obscure the click ring and editor manual blurs are non-destructive and reversible).
   - Click ring centered **exactly** on the click point: dark contrast halo, `#E5AF36` amber ring (radius `18px`, `4px` stroke), `#ECEEF2` inner ring (radius `11px`, `2px` stroke — matching `RecorderEngine._drawCompositeFrame`).

### 3.5 Optional Voice Narration & Transcription Seam

- If the user enables **Include voice narration** before starting Guide Mode, the renderer records microphone audio only (`navigator.mediaDevices.getUserMedia({ audio: ... })` + audio-only `MediaRecorder`) and saves `assets/narration.webm` into the guide folder on stop (with a bounded `2000ms` flush timeout when stopped via global hotkey).
- `TranscriptionProvider` (`src/main/guide/transcription-provider.js`) defines `{ id, transcribe(audioPath) -> Promise<{ text, segments[] } | null> }` with default `NullTranscriptionProvider` (returns `null`, zero network calls). Called post-stop only when `narrationAudioPath` is non-null.

---

## 4. Smart Step Processing

All three routes sit behind `SmartStepsProvider` (`src/main/guide/smart-provider.js`, exposing `{ id, route, process(guide, opts) -> Promise<{ summary, kept, dropped, model? }> }`) and pass through the same `validateSmartResult(payload, rawSteps)` validator (`src/main/guide/smart-schema.js`) before any change is applied to `guide.smartSteps`.

### 4.1 Shared Output Shape & Schema Validator

Every route produces JSON matching:
```json
{
  "summary": "1-2 sentence overview of the captured workflow.",
  "kept": [
    { "stepId": "step-001", "stepType": "click", "title": "Open Settings", "description": "Click the Settings button in the top navigation bar." }
  ],
  "dropped": ["step-002"]
}
```

`validateSmartResult(payload, rawSteps)` enforces:
1. `payload` is a non-null object; `summary` is a non-empty string (`<= 600` chars).
2. `kept` is a non-empty array (unless `rawSteps.length === 0`); every item has a valid `stepId` present in `rawSteps`, optional `stepType` (`'click' | 'doubleClick'`), non-empty `title` (`<= 140` chars), and non-empty `description` (`<= 600` chars).
3. `dropped` is an array of valid `stepId` strings present in `rawSteps`.
4. **No duplicates, no overlaps, no missing IDs**: every `rawStep.id` appears in either `kept` or `dropped` exactly once (no partial or hallucinated step IDs).
5. **Manual steps preservation**: Manual steps (`type === 'manual'`) live only in `smartSteps` (never in `rawSteps`). `applySmartResultToGuide(guide, validated, smartSource)` validates against `rawSteps` only, links each smart step via `sourceStepId: rawStep.id`, applies `stepType` if provided, and preserves any existing manual steps in `guide.smartSteps`.
6. On any validation failure, returns `{ ok: false, error: '<plain-language reason>' }` and **mutates nothing**.

### 4.2 Route A — Local Heuristics (Default, Offline, Zero-Key)

Implemented in `src/main/guide/route-local.js` (`LocalSmartStepsProvider`):
1. **QuickCast UI filter**: drops any step whose `appName` is `'QuickCast'` or `windowTitle` matches QuickCast overlay titles.
2. **Password redaction flag**: `detectPasswordStep(step)` flags `redacted: true` if `step.redacted` was set at capture or `elementLabel` / `windowTitle` indicates a password/passcode/PIN/secret field.
3. **Double-click collapse**: if step `i` and `i+1` are in the same app/window, `<= 400 ms` apart, and Euclidean distance `<= 10 px`, collapse into one `doubleClick` step (keeping the **second** step for post-action state and adding the first to `dropped`).
4. **Rapid repeat merge**: if consecutive steps are `<= 600 ms` apart and `<= 12 px` apart (in the same app, non-chaining pairwise), merge into one step (keeping the **first** step and dropping the repeat).
5. **Near-duplicate screenshot drop**: compare consecutive kept step full-frame images (`screenshotPath`, falling back to `imagePath`) via `computeImageDiffRatio()` (downsampled 32×32 luminance mean-absolute-difference); if `diffRatio < threshold` (default `settings.guideMode.duplicateThreshold = 0.025`, deep-merged in `LocalStore`), drop the redundant step unless `appName`, `windowTitle`, or non-null `elementLabel` changed.
6. **Grounded title & description generation**:
   - `generateRawTitle(step)`: if `elementLabel` is present, `"Click \"<elementLabel>\" in <appName>"` (or `"Double-click ..."`, `"Right-click ..."` when `button === 'right'`, `"Enter password in <appName>"` when `redacted`); if `elementLabel` is `null`, `"Click in <windowTitle || appName>"`. Never invents unseen UI labels.
   - Generates clean `title`, 1-sentence `description`, and workflow `summary`.
   - Records `smartSource: { route: 'local', provider: 'local-heuristics', processedAt }`.
   - Presented honestly in the UI as **Basic steps (local)** — a complete, exportable guide, never an error state.

### 4.3 Route B — Prompt Bundle (No API Key Needed)

Implemented in `src/main/guide/route-prompt.js`:
- **Export AI prompt bundle**: User chooses an output folder; writes:
  - `prompt.md`: self-contained instructions telling any AI tool (e.g., Claude Code, ChatGPT, Gemini web) to distill `steps.json` + `images/` into `smart-steps.json` conforming strictly to `schema.json`, **explicitly forbidding inventing UI elements, menu items, or results not visible in the screenshots or step context**.
  - `steps.json`: sanitized metadata for `rawSteps` (`id`, `index`, `timestampMs`, `type`, `button`, `appName`, `windowTitle` — omitted if `redacted: true` — `elementLabel`, `redacted`, `imageFile`, `rawTitle`; zero API keys or host paths).
  - `schema.json`: Draft-07 JSON Schema for `validateSmartResult`.
  - `images/`: copies of each raw step's `imagePath` (`step-001.png`, ...; skipped cleanly for text-only manual steps with `imagePath: null`).
- **Import smart steps**: User picks a `.json` file; `previewPromptImport()` parses (stripping optional markdown fences) and validates it with `validateSmartResult()`. If invalid/partial/malformed, shows a plain-language error and changes nothing. If valid, opens a **Diff Preview modal** showing kept count, dropped count, and before/after titles/descriptions; applies to `guide.smartSteps` **only on user confirmation**, setting `smartSource: { route: 'prompt', provider: 'prompt-bundle', processedAt }`.

### 4.4 Route C — User's Own API Key (Optional, Main-Process Only)

Implemented in `src/main/guide/ai-providers.js`, `src/main/guide/secret-store.js`, and `src/main/guide/route-api.js`:
- **Supported providers & wire formats**:
  1. `gemini` — Google Gemini `generateContent` (`https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent`, header `x-goog-api-key`, `inlineData` PNGs). Default model: `gemini-2.5-flash`.
  2. `anthropic` — Anthropic Messages API (`https://api.anthropic.com/v1/messages`, headers `x-api-key` + `anthropic-version: 2023-06-01`, base64 `image` blocks). Default model: `claude-sonnet-4-20250514`.
  3. `openai-compatible` — OpenAI Chat Completions (`<baseUrl>/chat/completions`, header `Authorization: Bearer <key>`, `image_url` data URIs), with editable **Base URL** and **Model** fields (presets/examples for OpenAI `https://api.openai.com/v1`, OpenRouter `https://openrouter.ai/api/v1`, Perplexity `https://api.perplexity.ai`, or any internal OpenAI-compatible endpoint). `baseUrl` must use `https://` (`http://` allowed only for `localhost` / `127.0.0.1`).
- **Prompt, image caps & JSON extraction**:
  - Sends only cropped `imagePath` images (never `-full.png`), downscaled/capped to `<= 768px` width and `<= 20` images / `<= 16 MB` total payload; omits `windowTitle` on `redacted: true` steps.
  - Extracts JSON by stripping optional markdown ` ```json ... ``` ` fences before `JSON.parse` + `validateSmartResult`.
  - Enforces `AbortController` timeouts: `45000ms` for Smart Steps processing, `15000ms` for `testProviderKey`.
- **Claude Code clarification**: Claude Code is a CLI/subscription rather than an API key; users paste an Anthropic API key for Route C, or use Claude Code directly via Route B (export prompt bundle, run in Claude Code, import result).
- **Config & Key storage (`src/main/guide/secret-store.js`)**:
  - Provider selection, `baseUrl`, `model`, and `duplicateThreshold` live in `settings.guideMode` (`src/main/store.js`).
  - API keys use Electron `safeStorage.encryptString()` / `safeStorage.decryptString()` (macOS Keychain / Windows DPAPI) persisted to `<userData>/secrets/guide-ai-keys.enc` (`mode: 0o600`).
  - Refuses plaintext fallback when `safeStorage.isEncryptionAvailable()` is false (surfaces clear UI notice).
  - Keys are **never** written to `guide.json`, `settings.json`, logs, error messages, prompt bundles, or exports.
- **Test key & failure resilience**:
  - **Test key** button in Settings runs one minimal request (`max_tokens: 16`) and reports `Key verified` or a plain-language error (without echoing the key).
  - On any Route C processing failure (network error, 401/403/404, rate limit, timeout, invalid JSON, schema mismatch), the guide **preserves its existing Route A `smartSteps`** (or runs Route A automatically if `smartSteps` is `null`) and displays the plain-language reason.
- **In-app key help**:
  - Each provider carries a **"How to get a key"** link (`guide:openProviderKeyPage` validated against `isTrustedProviderKeyUrl` allowlist), a hover tooltip with short steps, and a plain billing notice (*"Usage is billed directly to your own account with this provider."*):
    - Gemini: `https://aistudio.google.com/apikey`
    - Anthropic: `https://platform.claude.com/keys/api-keys` (redirects from `console.anthropic.com/settings/keys`)
    - OpenAI: `https://platform.openai.com/api-keys`
    - OpenRouter: `https://openrouter.ai/keys`
    - Perplexity: `https://console.perplexity.ai/` (redirects from `perplexity.ai/settings/api`)

---

## 5. Step Editor & Guides Library

All new UI elements live in `src/renderer/index.html` (with `<script src="guide-editor.js"></script>` loaded before `app.js` and mocked/loaded in `test/unit/renderer.test.js`), `src/renderer/styles.css`, `src/renderer/guide-editor.js`, and `src/renderer/app.js`, using exclusively tokens from `src/renderer/tokens.css` (zero literal hexes, zero emojis, strict `connect-src 'none'`). All `guide:*` IPC handlers are exposed on `window.quickcast` in `src/preload/main-preload.js`:

- **IPC Surface (`main.js` <-> `main-preload.js`)**: `guide:list`, `guide:get`, `guide:update`, `guide:rename`, `guide:duplicate`, `guide:delete`, `guide:startCapture`, `guide:stopCapture`, `guide:pauseCapture`, `guide:saveNarration`, `guide:addManualStep`, `guide:reorderSteps`, `guide:updateStepBlur`, `guide:processLocal`, `guide:exportPromptBundle`, `guide:previewPromptImport`, `guide:applyPromptImport`, `guide:processApi`, `guide:getProviderHelp`, `guide:getApiKeyStatus`, `guide:setApiKey`, `guide:clearApiKey`, `guide:testApiKey`, `guide:openProviderKeyPage`, `guide:exportHtml`, `guide:exportPdf`, `guide:exportMarkdownZip`, `guide:getSkillDefaults`, `guide:exportSkillMd`, plus push events `guide:captureState` and `guide:captureStopped`.

- **Header Navigation**: Add `#navGuidesBtn` (**Guides**) next to **Home & Library** and **Editor**.
- **Guides Library (`#guidesLibraryPane`)**:
  - Top bar: **Start Guide Capture** primary button (`⌘⇧G` / `Ctrl+Shift+G`), Case ID input, **Voice narration** toggle, and title search input (`#guideSearchInput`).
  - List of saved guides showing title, source app(s), step count, updated timestamp, and **Open**, **Rename**, **Duplicate**, **Delete** actions, plus clean empty states.
- **Guide Step Editor (`#guideEditorPane`)**:
  - **Top bar**: Back to Guides, inline editable guide title (`#guideTitleInput`), Case ID (`#guideCaseIdInput`), **Smart Steps / All Clicks** segmented toggle (`#guideListModeSeg`), and **+ Add Manual Step** button (text-only or choosing an image from `guide/assets/`).
  - **Steps list**:
    - In **Smart Steps** mode: numbered cards with thumbnail, editable step title, editable description, redacted badge (if `redacted`), **Blur region** button, **Move Up / Move Down** + HTML5 drag-and-drop reorder, and **Remove from Smart Steps** button (removes from `smartSteps` only; `rawSteps` is untouched).
    - In **All Clicks** mode: read-only chronological list of `rawSteps` showing `rawTitle`, timestamp, `appName`, `windowTitle`, `elementLabel`, and full/cropped screenshot preview.
  - **Step Image & Blur Canvas**: Selecting a step shows its marked image with an interactive drag-to-blur overlay (matching the video editor's normalized `{ x, y, w, h }` blur interaction) that updates `redactionRegions` and re-renders `imagePath`.
  - **Smart Steps & Exports Sidebar**:
    - Honest processing status badge: `Not processed yet` | `Basic steps (local)` | `Smart steps (Prompt bundle)` | `Smart steps (API · <Provider>)`.
    - Actions: **Run Local Cleanup (Route A)**, **Export AI Prompt Bundle**, **Import Smart Steps JSON**, **Enhance with AI Key (Route C)**.
    - Export buttons: **Export HTML**, **Export PDF**, **Export Markdown (.zip)**, **Export SKILL.md**.

---

## 6. Exports

Implemented in `src/main/guide/exporters.js` and `src/main/guide/zip-writer.js`, always reading from the guide's **current edited state** (`smartSteps` if non-null, otherwise `rawSteps`), and prefixing filenames with `<caseId> - ` when `guide.caseId` is set (matching `LocalStore.prototype.sanitizeCaseId`; OS-reserved characters stripped from `title` and `caseId`, base name `<caseId> - <sanitizedTitle>` or `<sanitizedTitle>`):

1. **Self-Contained HTML (`exportGuideHtml`)**:
   - Single `.html` file; all step screenshots with non-null `imagePath` embedded as `data:image/png;base64,...` data URIs (text-only manual steps render cleanly without an `<img>`).
   - Inline `<style>` only; **zero external assets**, **zero `<script>` tags**; neutral light readable document styling (not app-themed) so it renders cleanly when uploaded to SharePoint or opened directly from disk.
   - Header includes guide title, `Generated on <date>`, and `summary`; numbered step blocks with `break-inside: avoid` and marked screenshot below each step's title and description. All user text strictly HTML-escaped.
2. **PDF (`exportGuidePdf`)**:
   - Renders the exact self-contained HTML through a hidden Electron `BrowserWindow` (`webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 } })`, ~14mm margins).
3. **Markdown `.zip` (`exportGuideMarkdownZip`)**:
   - Pure-Node ZIP archive (`zip-writer.js`, store `method: 0` with CRC32) containing `guide.md` and `assets/step-01.png`, `assets/step-02.png`, ... (omitting steps with `imagePath: null`).
   - `guide.md` uses relative links `![Step 1: ...](assets/step-01.png)` that resolve inside the unzipped folder.
4. **SKILL.md (`exportGuideSkillMd`)**:
   - Saved as `<baseName>-SKILL.md` (with valid YAML frontmatter: `name` slugified from `guide.title`, `description` from `summary` or first step, `triggers` derived from `sourceApps` + `title`, `preconditions` derived from `sourceApp`, `postconditions` derived from final step — all YAML-string-escaped and **editable in a pre-export modal** before saving).
   - Body contains numbered steps (referencing step titles/descriptions) plus a `## Verification` section. Works cleanly from Route A output alone.

---

## 7. Entitlements Seam

- Single module: `src/main/guide/entitlements.js`.
- Exposes:
  - `canUseGuideMode()` -> returns `true` today.
  - `limits()` -> returns `{ maxGuides: Infinity, maxStepsPerGuide: Infinity, exportsEnabled: true, aiRoutesEnabled: true }` today.
- Marked with an explicit comment as the **single seam where a future plan or paywall plugs in**.
- Checked at every Guide Mode entry point (`guide:startCapture`, `guide:processSmart`, `guide:export*`, and UI entry).
- **Hard rule**: Zero upgrade, plan, trial, license, or limit copy anywhere in the UI.

---

## 8. Tests & Acceptance Checklist

### Automated Unit & Integration Tests (`npm test`)
1. `test/unit/guide-store.test.js`: entitlements seam, guide CRUD, rename, duplicate, delete, title search, path traversal guard, immutable `rawSteps` preservation, manual step & reorder.
2. `test/unit/guide-image-ops.test.js`: PNG encode/decode, `computeCropRect` centering & edge clamping, `drawClickRing` centering, `applyBlurRegions` variance reduction, `computeImageDiffRatio` thresholds.
3. `test/unit/guide-smart-local.test.js`: schema validator (valid, malformed, partial, duplicate, hallucinated IDs), Route A heuristics (QuickCast drop, 600ms/12px merge, double-click collapse, duplicate-screenshot drop, `rawTitle` with/without `elementLabel`, password-field redaction), no-key default path with zero `fetch` calls.
4. `test/unit/guide-route-prompt.test.js`: Route B bundle export (`prompt.md`, `steps.json`, `schema.json`, `images/`, no secrets/home paths), import preview & confirm apply (`smartSource.route === 'prompt'`), rejection of malformed/partial/wrong-schema files without mutating guide.
5. `test/unit/guide-route-api.test.js`: all 3 wire formats (`gemini`, `anthropic`, `openai-compatible` with custom `baseUrl` + `model`), `safeStorage` encryption & zero-leak checks, error resilience keeping Route A results, provider key-page URL & help metadata, static scan confirming zero embedded developer API keys in `src/`.
6. `test/unit/guide-exporters.test.js`: HTML (all steps, base64 images, inline CSS, zero scripts/external refs, Case ID prefix), Markdown `.zip` (relative links resolve to files in zip), `SKILL.md` (valid YAML frontmatter keys, Route A alone), PDF renderer integration producing non-empty `%PDF-` output.
7. `test/unit/guide-capture.test.js`: integration test with mocked `CaptureSource` & mocked screenshot provider verifying QuickCast self-click exclusion, pause/resume, password auto-blur, `guide.json` + PNG asset creation, and Route A post-processing.
8. `test/unit/guide-renderer.test.js` & `test/platform/*.test.js`: Permissions Accessibility row, Settings AI help UI, Guides Library & Step Editor DOM/state flows, `getClickContext` platform contract, zero upgrade/limit copy, zero hexes outside `tokens.css`, strict `connect-src 'none'`, zero emojis.

### Manual Acceptance Checklist (For User Verification in Person)
- [ ] On **macOS**: grant Accessibility + Screen Recording in Permissions modal, record a real 10-click task in a browser, confirm QuickCast UI clicks are ignored, Smart Steps drops junk clicks while All Clicks retains all 10+ raw clicks.
- [ ] On **Windows**: record a real 10-click task in a browser, confirm click coordinates, window titles, and password-field auto-redaction work at 100% and 125%/150% DPI.
- [ ] Open exported `.html` directly from disk and after uploading to a SharePoint document library; verify all images and layout render cleanly.
- [ ] Unzip the Markdown `.zip` export and verify `guide.md` displays all relative `assets/step-XX.png` images in a Markdown viewer.
- [ ] Open the exported `.pdf` and `SKILL.md` and verify formatting and frontmatter.

---

## 9. Definition of Done

- `npm test`, `npm run test:acceptance`, `npm run verify:docs`, `ELECTRON_SMOKE_TEST=1 npx electron .`, and `node --check` all pass on `feature/click-guides` and merged `main`.
- Zero embedded developer API keys and zero network calls except Route C with a user-supplied key (plus existing manual update check).
- Version bumped from `1.2.5` to `2.0.0` everywhere (`package.json`, `package-lock.json`, `src/renderer/index.html`, `src/renderer/app.js`, `src/main/updater.js`, `src/main/backend-helpers.js`, `README.md`, `docs/DOCUMENTATION.md`, `docs/index.html`, `GUIDE_MODE.md`, `docs/guide-mode.html`, `docs/designs/smart-capture.md`, tests).
- `GUIDE_MODE.md` and `docs/guide-mode.html` written to the repo's Console docs standard, visually verified rendered, with Table of Contents, native-resolution screenshots, `docs/images/guide-mode-graph.png`, link to `graphify-out/GRAPH_REPORT.md`, and live `https://smedikon.github.io/QuickCast/graphify-out/graph.html`.
- Production universal build (`npm run dist`) and running-app Guide Mode smoke check pass on merged `main`.
- Graphify code graph refreshed (`graphify-out/graph.json`, `graphify-out/GRAPH_REPORT.md`, `graphify-out/graph.html`, `docs/graphify-out/graph.html`) and pushed to `origin/main` with CI status reported per OS.

---

## 10. Open Questions

1. **Windows UI element label & password detection mechanism**: Windows UI Automation (`UIAutomationClient`) requires extra COM/assembly references that can fail on minimal `.NET Framework 4.x` `csc.exe` installs, whereas pure Win32 P/Invoke (`WindowFromPoint`, `GetClassName`, `GetWindowText`, `EM_GETPASSWORDCHAR`, `ES_PASSWORD`) compiles with `System.dll` alone.  
   **Recommendation:** Use pure Win32 P/Invoke in `CSHARP_HELPER_SOURCE` (`src/main/platform/win32.js`) so zero extra runtime/SDK dependencies are needed; `elementLabel` gracefully stays `null` on custom-drawn web/Electron controls.
2. **Default PDF page size**: SharePoint/corporate teams in North America often use Letter while international teams use A4.  
   **Recommendation:** Default `printToPDF` to `A4` with `preferCSSPageSize: false` and `printBackground: true` (matching `break-inside: avoid` step cards cleanly).
3. **Image processing without native dependencies**: Electron provides `nativeImage` in the main process, while unit tests run in plain Node without Electron.  
   **Recommendation:** Implement pure-Node zlib PNG encode/decode + crop/ring/blur/diff in `src/main/guide/image-ops.js` (zero dependencies, works identically in both Node unit tests and Electron main).
