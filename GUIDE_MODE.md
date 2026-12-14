# QuickCast Guide Mode (Smart Capture) — `v2.0.3`

> **Local-First Click-to-Guide Capture & Distillation for macOS 13+ and Windows 10/11**  
> Captures global clicks with cropped marked screenshots, keeps raw history forever, distills steps locally (or via your own prompt/API key), and exports SharePoint-ready HTML, PDF, Markdown `.zip`, and `SKILL.md`.

**Cross-Links:** [Design Spec (`docs/designs/smart-capture.md`)](docs/designs/smart-capture.md) · [Interactive Web Guide (`docs/guide-mode.html`)](docs/guide-mode.html) · [Graphify Report (`graphify-out/GRAPH_REPORT.md`)](graphify-out/GRAPH_REPORT.md) · [Live Interactive Code Graph](https://smedikon.github.io/QuickCast/graphify-out/graph.html)

---

## Table of Contents

- [1. Overview & Screenshots](#1-overview--screenshots)
- [2. How Capture Works](#2-how-capture-works)
- [3. Permissions & Why](#3-permissions--why)
- [4. Data Model & Local Storage](#4-data-model--storage)
- [5. Smart Step Processing (Routes A, B & C)](#5-smart-step-processing-routes-a-b--c)
- [6. Getting an API Key](#6-getting-an-api-key)
- [7. Step Editor & Exports](#7-step-editor--exports)
- [8. Entitlements Seam](#8-entitlements-seam)
- [9. Architecture](#9-architecture)

---

## 1. Overview & Screenshots

Guide Mode is an **additive** mode in QuickCast `v2.0.3` alongside video recording. Perform any multi-step task on screen while QuickCast listens to your clicks, captures cropped screenshots centered on the click point with an amber/white ring marker, and produces an editable, numbered tutorial.

**Guides Library**

![QuickCast Guide Mode Library](docs/screenshots/mac/guide-library.png)

**Step Editor (`Smart Steps` & Inspector)**

![QuickCast Guide Mode Editor](docs/screenshots/mac/guide-editor.png)

---

## 2. How Capture Works

1. Click **Start Guide Capture** in the **Guides** view (or press the global **Guide capture** hotkey, default `⌘⇧G` on macOS / `Ctrl+Shift+G` on Windows).
2. QuickCast opens the compact, capture-excluded floating control pill showing elapsed time, live click count, **Pause**, and **Stop**.

![QuickCast Guide Mode Floating Pill](docs/screenshots/mac/guide-pill.png)

3. On each click outside QuickCast's own windows and pill:
   - **Screenshot:** Captures the active display via Electron `desktopCapturer` at native resolution, crops a `960×640` logical region around the click point (clamped to display bounds), and draws a crisp click ring centered on `(clickX, clickY)`. Both the full frame and the cropped step image are saved locally.
   - **Context:** Queries the active window (`appName`, `windowTitle`) and clicked UI element (`elementLabel` where exposed by the OS Accessibility/UI Automation tree; `null` otherwise — capture never blocks if unavailable).
   - **Cross-platform hooks:** Isolated behind `CaptureSource` (`src/main/guide/capture-source.js`), backed by QuickCast's native helpers (`native/macos/quickcast-mac-helper.swift` on macOS and the Win32 + UI Automation helper in `src/main/platform/win32.js` on Windows).
4. **Privacy & Auto-Redaction (non-negotiable):**
   - Clicks inside QuickCast's own windows, PID, or floating pill are never captured.
   - Pressing **Pause** suspends click listening immediately.
   - If a password or secure input field is detected (via OS secure-field/UIA attributes or password title/label cues), QuickCast flags `redacted: true`, masks `elementLabel` on disk, and automatically blurs the field region on both the full frame and cropped image. You can also draw or clear manual blur regions on any step later.
5. **Optional voice narration:** Enable **Voice narration** before starting to record microphone audio alongside your clicks (`NullTranscriptionProvider` is wired as the offline default behind `TranscriptionProvider`).

---

## 3. Permissions & Why

### macOS 13+
Guide Mode requires two macOS Privacy & Security permissions, both surfaced in the guided **Permissions** modal with plain-language explanations and 1-click System Settings links:

- **Screen Recording:** Captures the full display frame on each click.
- **Accessibility:** Listens for global mouse clicks outside QuickCast and reads the active window title and clicked UI element label. Without Accessibility, Guide Mode cannot capture clicks in other apps.

![QuickCast macOS Permissions Modal](docs/screenshots/mac/permissions-modal.png)

### Windows 10 / 11
No extra elevation or permission modal is required. QuickCast's Win32 helper uses DPI-aware `WindowFromPoint` + `GetAncestor` and UI Automation (`UIAutomationClient`) to read window titles, element labels, and password field attributes.

---

## 4. Data Model & Local Storage

Every guide is stored locally under `<app userData>/guides/<guideId>/`:

```text
guides/<guideId>/
  guide.json          # Typed Guide object (schemaVersion: 1)
  assets/
    raw-001-full.png  # Full native-resolution frame
    step-001.png      # 960x640 cropped frame with click ring (+ any blur regions)
    narration.webm    # Optional voice narration audio
```

- **Dual-List Guarantee (`rawSteps` + `smartSteps`):**
  - `rawSteps[]` is the immutable click history (`All Clicks` in the editor).
  - `smartSteps[]` holds the distilled, editable steps (`Smart Steps` in the editor), linked via `sourceStepId`.
  - Deleting or reordering steps in `smartSteps[]` never deletes or alters `rawSteps[]`.
- **`smartSource`:** Records `{ route: 'local' | 'prompt' | 'api', provider, model?, processedAt }` honestly so you always know how the current step list was produced.

---

## 5. Smart Step Processing (Routes A, B & C)

All three routes sit behind `SmartStepsProvider` (`src/main/guide/smart-provider.js`) and pass through the same strict JSON schema validator (`src/main/guide/smart-schema.js`). Every raw `stepId` must appear in either `kept` or `dropped` exactly once; no route may invent UI elements not present in the captured context or images.

| Route | Key / Network Needed? | How It Works |
| :--- | :--- | :--- |
| **Route A — Local Heuristics** *(Default)* | No key · Zero network | Runs automatically when capture stops: drops QuickCast UI clicks, collapses double-clicks into `doubleClick`, merges rapid clicks (`<= 600 ms` and `<= 12 px`), drops near-duplicate consecutive screenshots, generates `rawTitle` from context, and flags password fields. Produces a complete, exportable guide out of the box. |
| **Route B — AI Prompt Bundle** | No API key · Zero network | **Export AI prompt bundle** writes `prompt.md`, `steps.json`, `schema.json`, and `images/` to a folder. Run the prompt in any AI tool you already use (including **Claude Code**), then click **Import smart steps JSON**, review the diff preview, and apply on confirmation. Malformed or partial JSON is rejected cleanly without changing the guide. |
| **Route C — User API Key (BYOK)** | User's own API key · Optional | Sends sanitized steps and downscaled images directly to your chosen provider (**Gemini**, **Anthropic**, **OpenAI**, **OpenRouter**, **Perplexity**, or any **Custom OpenAI-compatible** endpoint). Keys are stored encrypted in the OS keychain via Electron `safeStorage` — never in `guide.json`, settings JSON, logs, or exports. On any failure, QuickCast keeps your Route A steps and explains why. |

![QuickCast Guide Mode AI Settings](docs/screenshots/mac/guide-settings.png)

---

## 6. Getting an API Key

QuickCast ships with **no developer API key**. Route C is 100% optional, and **all API usage is billed directly to your own account with that provider**. Each provider in **Settings → Guide Mode & Optional AI (Route C)** includes a **How to get a key** button and inline steps:

- **Gemini (Google AI Studio):** [`https://aistudio.google.com/apikey`](https://aistudio.google.com/apikey) — Sign in with your Google account, click **Create API key**, select or create a Google Cloud project, and paste the key into QuickCast.
- **Anthropic (Claude):** [`https://platform.claude.com/keys/api-keys`](https://platform.claude.com/keys/api-keys) — Sign in at Claude Platform (redirects from `console.anthropic.com/settings/keys`), click **Create Key**, name it, and paste it into QuickCast. *(Note: Claude Code subscriptions do not provide a pasteable API key; use an Anthropic API key for Route C, or use Claude Code directly via Route B.)*
- **OpenAI:** [`https://platform.openai.com/api-keys`](https://platform.openai.com/api-keys) — Sign in at OpenAI Platform, click **Create new secret key**, and paste it with Base URL `https://api.openai.com/v1`.
- **OpenRouter:** [`https://openrouter.ai/keys`](https://openrouter.ai/keys) — Sign in at OpenRouter, click **Create Key**, and paste it with Base URL `https://openrouter.ai/api/v1` and your preferred model slug.
- **Perplexity:** [`https://console.perplexity.ai/`](https://console.perplexity.ai/) — Sign in at Perplexity API Platform (redirects from `perplexity.ai/settings/api`), generate an API key, and paste it with Base URL `https://api.perplexity.ai`.
- **Custom OpenAI-compatible:** Enter your internal or local endpoint **Base URL**, **Model name**, and **API key**.

---

## 7. Step Editor & Exports

- **Editor actions:** Rename guide title and Case/Ticket ID, edit guide summary, toggle **Smart Steps (N)** / **All Clicks (M)** (read-only raw history), edit step title and description, drag-and-drop or use **Up / Down** to reorder, remove from Smart Steps (raw click stays intact), add **+ Manual step** (text-only or linked to an image in `assets/`), and **Draw blur** / **Clear blurs** non-destructively on any step image.
- **Exports** (all reflect your current edited state and prefix filenames with `Case ID` when set):
  1. **HTML (SharePoint-ready):** Single self-contained `.html` file with base64-embedded PNGs, inline neutral CSS, zero scripts, and zero external requests.
  2. **PDF:** Rendered from the same clean HTML via Electron `printToPDF` (`A4`, page-break safe per step).
  3. **Markdown (`.zip`):** Archive containing `guide.md` and `assets/step-01.png`… with relative image links.
  4. **`SKILL.md`:** Exportable agent skill file with editable YAML frontmatter (`name`, `description`, `triggers`, `preconditions`, `postconditions`), numbered steps, and a `Verification` section — works even from Route A output alone.

---

## 8. Entitlements Seam

Guide Mode checks `src/main/guide/entitlements.js` at every entry point (`assertGuideAllowed()` in `src/main/main.js` and `GuideCaptureSession.start()` in `src/main/guide/capture-session.js`). In QuickCast `v2.0.3`, `canUseGuideMode()` returns `true` and `limits()` returns unlimited (`Infinity` guides/steps, all exports and AI routes enabled) with zero paywall, account, or upgrade copy in the UI. This single module serves as the clean seam where any future plan policy could plug in.

---

## 9. Architecture

**End-to-End Guide Mode Pipeline**

![QuickCast Guide Mode Workflow](docs/diagrams/guide-mode-workflow.svg)

**Guide Mode Module Subgraph (Graphify AST · `v2.0.3`)**

Below is the Guide Mode subgraph extracted from `graphify-out/graph.json` (showing the new `src/main/guide/*`, `src/shared/guide-types.js`, and `src/renderer/guide-editor.js` modules alongside their direct 1-hop QuickCast neighbors):

![Guide Mode Module Subgraph](docs/images/guide-mode-graph.png)

- **Full Code Graph Report:** [`graphify-out/GRAPH_REPORT.md`](graphify-out/GRAPH_REPORT.md)
- **Live Interactive Graph:** [https://smedikon.github.io/QuickCast/graphify-out/graph.html](https://smedikon.github.io/QuickCast/graphify-out/graph.html)
- **Design Specification:** [`docs/designs/smart-capture.md`](docs/designs/smart-capture.md)
