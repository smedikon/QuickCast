# Gate 1 Spec Review — `docs/designs/smart-capture.md`

**Reviewers:** `egm-codebase-details`, `egm-design`, `egm-implementation-readiness`, `egm-zoom-out`  
**Date:** 2026-12-12  

---

## Round 1 Findings

### Blockers (7)
1. **[Design] Windows password-field auto-redaction fails on modern browsers/apps (§3.2, §3.4):** Pure Win32 `ES_PASSWORD` / `EM_GETPASSWORDCHAR` only detects legacy `EDIT` controls, not Chrome/Edge/Firefox/Electron password inputs. **Fix:** Query Windows UI Automation (`IUIAutomation` COM P/Invoke in `qc-input-helper.exe`, zero extra assemblies) for `CurrentIsPassword` + `CurrentBoundingRectangle` + `CurrentName`, with Win32 `ES_PASSWORD` fallback.
2. **[Design] Self-click exclusion drops legitimate clicks behind `mainWindow` (§3.4):** Bounds-checking `mainWindow` when another app is in the foreground would drop clicks on that app. **Fix:** Apply bounds-only hit-testing solely to always-on-top overlays (`controlBarWindow`, `bubbleWindow`, `countdownWindow`, `captureOutlineWindows`); for `mainWindow`, exclude via `ownerPid === process.pid` / `appName === 'QuickCast'`.
3. **[Design + Codebase] Windows DPI & click event shape mismatch (§3.2, §3.4):** `CSHARP_HELPER_SOURCE` `Main()` does not call `EnablePerMonitorDpi()` and emits `button: "left"|"right"` with no `ts` field, whereas `quickcast-mac-helper.swift` emits integer `button` (`0|1|2`) and `ts`. **Fix:** Enable Per-Monitor V2 DPI awareness in `qc-input-helper.exe` when `--dpi-aware=1` is passed for Guide Mode, normalize `button` and synthesize `ts`, and convert physical pixels to Electron DIPs via `screen.screenToDipPoint`.
4. **[Readiness] `SmartStepsProvider` contract & full `guide:*` IPC surface undefined (§4, §5):** Method signatures and complete `guide:*` IPC + `main-preload.js` bridge methods were omitted. **Fix:** Define `SmartStepsProvider` (`id`, `route`, `process(guide, opts)`), enumerate all `guide:*` IPC channels, and document `src/preload/main-preload.js` exposure.
5. **[Readiness] `validateSmartResult` vs. `doubleClick` & `button` (§2.3, §4.1):** `kept` lacked `stepType` to record collapsed `doubleClick` steps, and `GuideStep` lacked `button`. **Fix:** Add `button` to `GuideStep` and optional `stepType` (`'click' | 'doubleClick'`) to `validateSmartResult` `kept` items.
6. **[Readiness] Manual steps vs. `validateSmartResult` & `rawSteps` invariance (§2.2, §4.1, §5):** Manual steps live only in `smartSteps` and have no `rawStep.id`. **Fix:** Specify that manual steps are preserved outside `rawSteps` validation when re-running Route A/B/C, and `smartSteps` link via `sourceStepId`.
7. **[Readiness] Route C prompt, JSON extraction, and multi-image limits (§4.4):** Missing prompt schema, markdown fence stripping, image downscaling/payload caps, and HTTP timeouts. **Fix:** Specify prompt format, fence-stripping JSON extraction, image downscale/cap (`<= 768px` width, `<= 16 MB` total payload), and `45s`/`15s` `AbortController` timeouts.

### Majors (11)
1. **[Zoom-Out] Reuse `controlbar` instead of duplicating `guide-pill.*` (§3.1):** Reuse `controlbar.html` / `controlbar.js` / `controlbar-preload.js` with `mode: 'guide'` (dot, timer, click count, Pause/Resume, Stop).
2. **[Design] Avoid `toPNG()` -> JS decode roundtrip (§3.4):** Use `source.thumbnail.toBitmap()` + `getSize()` in Electron main to avoid double PNG encode/decode.
3. **[Design] Async click capture race & serialization (§3.4):** Run `desktopCapturer` in parallel with `getClickContext` and serialize step numbering, asset writes, and `guide.json` updates via a per-session async queue.
4. **[Design] Route C `baseUrl` HTTPS enforcement (§4.4):** Require `https://` for remote `baseUrl` (`http://` allowed only for `localhost`/`127.0.0.1`).
5. **[Design] In-session capture & narration error resilience (§3.4, §3.5, §4.4):** Handle empty `desktopCapturer`, disk write errors, unavailable `safeStorage`, and bounded `2000ms` `MediaRecorder` flush timeout on stop.
6. **[Readiness] Blur coordinate space & non-destructive re-rendering (§3.4, §5):** Render `imagePath` from `screenshotPath` -> `cropRect` -> `redactionRegions` -> click ring so blurs never obscure the click ring and editor blurs are reversible.
7. **[Readiness] Route A tie-breakers & diff target (§4.2):** Keep 2nd click in double-click collapse, 1st click in rapid-repeat merge (non-chaining); compare `screenshotPath` for duplicate-screenshot diff.
8. **[Readiness] Data model defaults & Route B `steps.json`/`schema.json` (§2.2, §4.3):** Default `caseId: ''`, `summary: ''`; omit `windowTitle` on `redacted: true` steps; specify `steps.json` allowlist & Draft-07 `schema.json`.
9. **[Readiness + Codebase] `store.js` `guideMode` defaults & `registerHotkeysWithRegistry` (§3.1, §4.2, §4.4):** Add `guideMode` deep-merge defaults to `LocalStore`, update `registerHotkeysWithRegistry` in `backend-helpers.js` to iterate `HOTKEY_ACTIONS` dynamically, and fall back to Route A if Route C fails when `smartSteps === null`.
10. **[Readiness] Export filename, PDF margins, ZIP method, `SKILL.md` derivation (§6):** Specify `<caseId> - <sanitizedTitle>` naming, `14mm` PDF margins, ZIP store (`method: 0`) with CRC32, and `SKILL.md` YAML escaping & derivation.
11. **[Codebase] Platform contract & renderer test sandbox (§3.2, §5, §8):** Add `getClickContext` to `ADAPTER_METHODS` and `REQUIRED_METHODS`, add `<script src="guide-editor.js">` to `index.html`, and load/mock it in `test/unit/renderer.test.js`.

### Minors (6)
1. Remove unused `'keypress'` from `GuideStep.type` for `v2.0.0` (mouse-click + manual only).
2. Clarify `LocalStore.prototype.sanitizeCaseId` is an instance method.
3. Match `RecorderEngine` outer ring stroke width (`4px`) and inner (`2px`).
4. Clarify `TranscriptionProvider` runs post-stop when `narrationAudioPath` is non-null.
5. Handle `imagePath: null` (text-only manual steps) cleanly in Route B, HTML, and Markdown exports.
6. Note `entitlements.js`, `CaptureSource`, and `TranscriptionProvider` are kept as explicit prompt requirements.

---

## Resolution Status (Round 1 -> Round 2)
All 7 Blockers and 11 Majors were resolved directly in `docs/designs/smart-capture.md`.
- **Round 2 Check:** Re-verified all updated sections against `src/main/main.js`, `src/main/store.js`, `src/main/backend-helpers.js`, `src/main/platform/{darwin,win32,index}.js`, `src/preload/main-preload.js`, `src/renderer/controlbar.*`, and `test/unit/{parity,renderer}.test.js`. **0 Blockers remaining.** Ready for Phase 2.
