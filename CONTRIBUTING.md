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

Run the automated test suite, syntax lint, docs/version verification, and Electron smoke check before opening a pull request:

```bash
npm run lint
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

## Definition of Done — every change, every release

Every change in QuickCast is finished **only when ALL 9 items below are complete**. None are optional, and none need to be requested per task:

1. **Working feature / fix end to end**: The change works as specified across its real inputs, UI states, and error paths.
2. **Tests, lint, and typecheck**: Full existing test suite + new tests covering any new behavior (and a regression test for any escaped bug), `npm run lint`, and typecheck pass. *(QuickCast is plain CommonJS JavaScript with no TypeScript compiler configured; syntax, parity, CSP, token, and contract checks are enforced via `npm run lint`, `npm test`, and `npm run test:acceptance`.)*
3. **Documentation updated in the same change**: `README.md`, `docs/DOCUMENTATION.md`, `docs/index.html`, `docs/guide-mode.html`, `GUIDE_MODE.md`, and diagrams preserve their established layout, keep every content image enlargeable via the shared lightbox + visible `+` button, keep all links and version strings current, and refresh `graphify-out/` + `docs/graphify-out/` (`graphify update .` followed by `node scripts/generate-guide-graph.js`) whenever code changes.
4. **Explicit version decision & full bump**: Decide the version bump explicitly for every change:
   - New feature surface -> **major** or **minor** bump
   - App bug fix / hardening -> **patch** bump
   - Docs or tooling only -> **no bump**
   When bumping, apply the new version everywhere the current version appears (`package.json`, `package-lock.json`, `src/main/*`, `src/renderer/*`, `test/unit/parity.test.js`, `README.md`, `GUIDE_MODE.md`, `docs/*`, `docs/diagrams/*`, and regenerated `docs/graphify-out/guide-mode-graph.html` + `docs/images/guide-mode-graph.png`).
5. **Production build + smoke check**: `npm run dist` (or `npm run dist:mac` / `npm run dist:win` for the local OS) and `ELECTRON_SMOKE_TEST=1 npx electron .` pass cleanly, and the packaged binary launches and reports the bumped version.
6. **Commit, push to `main`, tag, Release workflow, and live release check**:
   - Commit explicit paths (never `git add .` if untracked scratch/plan files are present) and push to `main`.
   - For any version bump, wait for `main` CI to go green, then push the `v*` tag **last** pointing at the final commit on `main`.
   - Confirm `.github/workflows/release.yml` completes with all 5 assets (`QuickCast-<v>-universal.dmg`, `QuickCast-<v>-universal.zip`, `QuickCast-Setup-<v>.exe`, `QuickCast-Portable-<v>.exe`, `SHA256SUMS.txt`) and its post-publish live gate green, and confirm `node scripts/check-release-live.js` passes.
7. **Every triggered GitHub Actions run green**: All triggered workflows (`CI`, `Release`, `pages-build-deployment`) complete green, or any failure is reported explicitly.
8. **Live verification of the actual user journey per platform touched**: Verify the real user flow on each touched OS (for releases: install the previous published version -> **Settings -> Check for updates** -> self-update -> confirm the new version AND perform a real recording). Explicitly name any platform not verified live (e.g., Windows when releasing from macOS).
9. **Final report with evidence**: Report concrete observed evidence — commands run, test counts, UI/screenshot observations, commits, tag, every Actions run result, `check-release-live.js` output, per-platform live verification results, and any unverified gaps.

### Mechanically Gated vs. Checklist-Only

| Item | Enforcement | Where |
| :--- | :--- | :--- |
| 2. Syntax lint & tests | **Mechanically gated** | `npm run lint`, `npm test`, `npm run test:acceptance` (local + `ci.yml` + `release.yml`) |
| 3. Docs layout, lightbox `+`, vendored graph, current links | **Mechanically gated** | `npm run verify:docs` (`scripts/verify-docs-version.js` in local + `ci.yml` + `release.yml`) |
| 4. Version parity across app, lockfile, docs, diagrams | **Mechanically gated** | `npm run verify:docs` + `test/unit/parity.test.js` |
| 5. Electron smoke & production build + codesign | **Mechanically gated** | `ELECTRON_SMOKE_TEST=1 npx electron .`, `npm run dist`, `codesign --verify` in `ci.yml` & `release.yml` |
| 6. Published `releases/latest` tag, 5 assets, HTTP 200 links | **Mechanically gated** | Post-publish retry gate in `.github/workflows/release.yml` (`scripts/check-release-live.js --retry-seconds 120`) |
| 1, 4 (bump level), 7, 8, 9 | **Checklist / operator-verified** | Explicit version decision, Actions status review, live OS E2E self-update + recording, final report |

### Release Rollback Rule

If the post-publish live release gate in `.github/workflows/release.yml` or post-publish live end-to-end verification fails:

1. Immediately delete the bad GitHub Release and tag:
   ```bash
   gh release delete vX.Y.Z --yes
   git push --delete origin vX.Y.Z
   git tag -d vX.Y.Z
   ```
2. Report the failure and rollback explicitly.
3. Fix forward with a new patch version.

## Cutting a New Release

1. Complete Definition of Done items 1–5 (code, tests, docs, Graphify refresh, version bump, local `npm run lint && npm test && npm run test:acceptance && npm run verify:docs`, smoke test, and `npm run dist`).
2. Commit and push to `main`, and wait for all `CI` jobs (`macos-latest` and `windows-latest`) to complete green.
3. Create and push the release tag **last**, pointing at the final commit on `main`:
   ```bash
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
4. `.github/workflows/release.yml` runs parallel `build-macos` and `build-windows` jobs, publishes `QuickCast-<version>-universal.dmg`, `QuickCast-<version>-universal.zip`, `QuickCast-Setup-<version>.exe`, `QuickCast-Portable-<version>.exe`, and `SHA256SUMS.txt` to the GitHub Release, runs the post-publish live release gate (`scripts/check-release-live.js --expected-tag "$TAG_NAME" --retry-seconds 120 --interval-seconds 10`), and updates the Homebrew cask if `HOMEBREW_TAP_TOKEN` is configured.
5. Run `node scripts/check-release-live.js` locally and complete Definition of Done items 8–9 (live self-update + real recording verification per touched platform, and final evidence report).

## Code Graph (Graphify)

`graphify-out/graph.json` and `graphify-out/GRAPH_REPORT.md` are a committed [Graphify](https://github.com/safishamsi/graphify) map of the codebase (built locally, nothing uploaded). Use them to answer structural questions (`graphify query "..."`, `graphify callers NAME`, `graphify path A B`). After changing code, refresh with `graphify update .` and commit both files. Other `graphify-out/` files (`graph.html`, `cache/`, `manifest.json`, `cost.json`) are local-only and ignored.

## UI & Design System Rules

- All styles consume tokens from `src/renderer/tokens.css` as documented in `DESIGN.md`.
- Keep literal hex colors out of `src/renderer/styles.css`.
- Keep `connect-src 'none'` intact across all HTML views in `src/renderer/`.
- **GitHub Pages docs (`docs/*.html`):** Every content image on every GitHub Pages docs page must be enlargeable: click-to-enlarge into the shared lightbox at native resolution, plus a visible `+` enlarge button that does not require hovering. A new docs page is not done until its images enlarge, and docs verification (`npm run verify:docs`) must fail if they do not.
