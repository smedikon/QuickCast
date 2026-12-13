# Smart Capture (Guide Mode) — Gate 2 Diff Review

**Branch:** `feature/click-guides` vs `main`  
**Spec:** `docs/designs/smart-capture.md`  
**Reviewers:** `egm-codebase-details` (`ea454fdb`), `egm-design` (`8da2838f`)  
**Date:** 2026-12-12

---

## Summary Counts (Round 1)

- **Blockers:** 1
- **Majors:** 8
- **Minors:** 9

Hard Rules compliance (additive only, no embedded API keys, `rawSteps` + `smartSteps` both retained, zero new network calls outside Route C, entitlements seam only) was verified by both reviewers, subject to the re-entrancy and immutability fixes below.

---

## Findings & Triage (Round 1)

### Blockers

1. **B1 — Video Recording & Guide Capture Session Re-Entrancy Collision**
   - **Location:** `src/main/main.js:209-211`, `1740-1743`, `1781`, `1841`
   - **Finding:** `guide:startCapture` checks `lifecycleGuard.getStatus() !== 'idle'`, but `sendRecordingCommand('toggle-record')` and `recording:prepareUI` do not check `activeGuideSession && activeGuideSession.state !== 'idle'`. Starting video recording while Guide Mode is active runs both sessions simultaneously and overwrites `controlBarWindow`.
   - **Triage:** **Fix** in `src/main/main.js`.

### Majors

1. **M1 — Path Traversal in Asset Readers/Writers Outside `GuideStore.resolveAssetPath`**
   - **Location:** `src/main/guide/exporters.js:35,234`, `route-api.js:28`, `route-prompt.js:43`, `route-local.js:83`, `capture-session.js:70-71`
   - **Finding:** Raw `path.join(guideDir, step.imagePath)` / `screenshotPath` allows `../` traversal if metadata is tampered with.
   - **Triage:** **Fix** with shared containment-checked resolver (`resolveContainedPath`).

2. **M2 — Immutable `rawSteps` Not Enforced on `guide:update` IPC**
   - **Location:** `src/main/main.js:2500-2503`, `src/main/guide/guide-store.js:95-110`
   - **Finding:** `guide:update` forwards arbitrary `patch` objects directly to `guideStore.updateGuide()`, allowing `rawSteps`, `id`, `schemaVersion`, or `createdAt` to be overwritten.
   - **Triage:** **Fix** by stripping immutable fields in `guide:update`.

3. **M3 — Password Detection Ignores `windowTitle` & Clearing Blurs Unredacts Metadata**
   - **Location:** `src/main/guide/route-local.js:28-33`, `src/main/main.js:2628-2634`, `src/main/guide/capture-session.js:302-304`
   - **Finding:** `detectPasswordStep` only tests `elementLabel`, not `windowTitle`; `guide:updateStepBlur` clears `redacted` when regions are empty even for auto-redacted password steps; `rawSteps` stores unredacted `elementLabel`/`windowTitle` on disk for password steps.
   - **Triage:** **Fix** in `route-local.js`, `capture-session.js`, and `main.js`.

4. **M4 — Re-Processing Smart Steps Wipes User-Applied Manual Blurs from Step Metadata**
   - **Location:** `src/main/main.js:2619-2635`, `src/main/guide/smart-schema.js:132-143`
   - **Finding:** `applySmartResultToGuide` rebuilds `smartSteps` from `rawSteps`, resetting `redactionRegions` and `redacted` even after manual blurs were applied.
   - **Triage:** **Fix** by preserving existing `redactionRegions`/`redacted` on matching step IDs in `applySmartResultToGuide` and syncing in `guide:updateStepBlur`.

5. **M5 — Windows `getClickContext` Uses `GetForegroundWindow()` Instead of `WindowFromPoint()`**
   - **Location:** `src/main/platform/win32.js:170-181`
   - **Finding:** `GetForegroundWindow()` can race with click focus activation and misattribute clicks on unfocused windows (including QuickCast's own window).
   - **Triage:** **Fix** using `WindowFromPoint` + `GetAncestor(..., GA_ROOT)` with `GetForegroundWindow()` fallback.

6. **M6 — Control Bar Race on `guide:startCapture`, `stop()` Non-Idempotency, & Silent `onWarning`**
   - **Location:** `src/main/main.js:638-643, 2548-2576`, `src/main/guide/capture-session.js:324-357`
   - **Finding:** `ready-to-show` sends `recordingState` instead of Guide state; concurrent `stop()` calls can race; `onWarning` is omitted in `main.js`.
   - **Triage:** **Fix** all three in `main.js` and `capture-session.js`.

7. **M7 — Saved `guideMode.aiProvider`, `aiBaseUrl`, and `aiModel` Not Restored in Settings UI**
   - **Location:** `src/renderer/guide-editor.js:345-349`
   - **Finding:** `syncSettingsUI()` reads `provSel.value` (always `'gemini'` initially) before `this.settings.aiProvider`, ignoring saved settings.
   - **Triage:** **Fix** in `src/renderer/guide-editor.js`.

8. **M8 — `guide:updateStepBlur` Fails When `guide.smartSteps` Is `null`**
   - **Location:** `src/main/main.js:2625-2627`
   - **Finding:** Does not fall back to `guide.rawSteps` when `smartSteps` is `null`.
   - **Triage:** **Fix** in `src/main.js`.

### Minors

1. **`guideNarrationToggle` not synced with `settings.guideMode.includeNarration`** (`src/renderer/guide-editor.js`) — **Fix** (safe local).
2. **Swift `click-context` force-unwrap `as! AXValue`** (`native/macos/quickcast-mac-helper.swift:265-266`) — **Fix** with `as?` conditional cast (safe local).
3. **`guide:saveNarration` unchecked `uint8Array` input** (`src/main/main.js:2590-2595`) — **Fix** with validation guard (safe local).
4. **`before-quit` skips capture queue flush** (`src/main/main.js:2968-2970`) — **Fix** cleanly (safe local).
5. **Blur canvas overlays `.guide-blur-stage` padding instead of exact `<img>` bounds** (`src/renderer/styles.css:1961-1993`) — **Fix** by removing padding on `.guide-blur-stage` (safe local).
6. **`limits()` seam defined but only `canUseGuideMode()` is enforced** (`entitlements.js`) — **Log** (no limits exist in v2.0.0; `limits()` is the future seam).
7. **Windows click coordinate DIP roundtrip 1px rounding** (`capture-source.js`, `win32.js`) — **Log** (acceptable 1px tolerance).
8. **Library rows omit `updatedAt` and All Clicks cards omit `timestampMs`** (`guide-editor.js`) — **Log** (covered in Phase 4 Impeccable pass if helpful).

---

## Round 2 Verification (after `70e4083`)

- **Reviewers:** `egm-codebase-details` (`c7cdbdd2`), `egm-design` (`a07c09bd`)
- **Result:** **0 Blockers, 0 Majors** (All Round 1 Blockers and Majors verified resolved; non-blocking Minors logged).

