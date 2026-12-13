# Contributing to QuickCast

Thanks for helping improve **QuickCast**! Everything in QuickCast runs 100% locally with zero telemetry or external network calls.

## Prerequisites

- **Node.js 20+** and `npm`
- **macOS 13 Ventura or later** (Apple silicon or Intel):
  - **Xcode Command Line Tools** (`swift`, `swiftc`, `iconutil`): `xcode-select --install`
- **Windows 10 / 11 (x64)**:
  - No native compiler required; `ffmpeg-static` provides `ffmpeg.exe`.

## Local Development Setup

```bash
git clone https://github.com/smedikon/QuickCast.git
cd QuickCast
npm install
npm start
```

`npm install` runs `scripts/prepare-binaries.js`, which stages OS-appropriate local binaries:
- **macOS**: generates `build/icon.icns` and menu-bar tray PNGs via `native/macos/generate-icons.swift`, compiles `native/macos/quickcast-mac-helper.swift` into a universal (`x86_64` + `arm64`) binary, and caches `ffmpeg` binaries in `build/bin/`.
- **Windows**: verifies `ffmpeg.exe` from `ffmpeg-static` is ready for packaging.

## Verification & Testing

Run the automated test suite and Electron smoke check before opening a pull request:

```bash
npm test
npm run test:acceptance
npm run verify:docs
ELECTRON_SMOKE_TEST=1 npx electron .
```

To build local installers for the current OS:

```bash
npm run dist
```

- On **macOS**, `npm run dist` builds `QuickCast-<version>-universal.dmg` and `QuickCast-<version>-universal.zip`.
- On **Windows**, `npm run dist` builds `QuickCast-Setup-<version>.exe` (NSIS per-user installer) and `QuickCast-Portable-<version>.exe`.

## Cutting a New Release

1. Update the version and create a git tag:
   ```bash
   npm version patch
   git push --follow-tags
   ```
2. `.github/workflows/release.yml` runs parallel `build-macos` and `build-windows` jobs, publishes `QuickCast-<version>-universal.dmg`, `QuickCast-<version>-universal.zip`, `QuickCast-Setup-<version>.exe`, `QuickCast-Portable-<version>.exe`, and a combined `SHA256SUMS.txt` to the GitHub Release.
3. Adding an optional `HOMEBREW_TAP_TOKEN` repository secret (with repo write access to `smedikon/homebrew-tap` (installed via `brew tap smedikon/tap`)) lets the workflow auto-update the Homebrew cask as well.

## Code Graph (Graphify)

`graphify-out/graph.json` and `graphify-out/GRAPH_REPORT.md` are a committed [Graphify](https://github.com/safishamsi/graphify) map of the codebase (built locally, nothing uploaded). Use them to answer structural questions (`graphify query "..."`, `graphify callers NAME`, `graphify path A B`). After changing code, refresh with `graphify update .` and commit both files. Other `graphify-out/` files (`graph.html`, `cache/`, `manifest.json`, `cost.json`) are local-only and ignored.

## UI & Design System Rules

- All styles consume tokens from `src/renderer/tokens.css` as documented in `DESIGN.md`.
- Keep literal hex colors out of `src/renderer/styles.css`.
- Keep `connect-src 'none'` intact across all HTML views in `src/renderer/`.
- **GitHub Pages docs (`docs/*.html`):** Every content image on every GitHub Pages docs page must be enlargeable: click-to-enlarge into the shared lightbox at native resolution, plus a visible `+` enlarge button that does not require hovering. A new docs page is not done until its images enlarge, and docs verification (`npm run verify:docs`) must fail if they do not.
