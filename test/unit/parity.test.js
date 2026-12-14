'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const store = require(path.join(ROOT, 'src', 'main', 'store.js'));
const backendHelpersPath = path.join(ROOT, 'src', 'main', 'backend-helpers.js');

test('v1.2.3 Parity 1: store & backend hotkeys include toggleDraw and settings defaults', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-v120-'));
  try {
    const ls = new store.LocalStore(tmpDir, tmpDir);
    const def = ls.getSettings();
    assert.ok(def && def.hotkeys, 'LocalStore settings must include hotkeys');

    if (fs.existsSync(backendHelpersPath)) {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
      assert.equal(pkg.version, '2.0.3');
      assert.equal(store.DEFAULT_HOTKEYS.toggleDraw, 'CommandOrControl+Shift+D');
      assert.equal(def.hotkeys.toggleDraw, 'CommandOrControl+Shift+D');
      assert.equal(def.silenceThresholdSec, 1.5);
      assert.equal(def.welcomeDismissed, false);

      const backendHelpers = require(backendHelpersPath);
      const registered = [];
      const res = backendHelpers.registerHotkeysWithRegistry(
        def.hotkeys,
        {
          unregisterAll: () => {},
          register: (acc) => {
            registered.push(acc);
            return true;
          }
        },
        () => {}
      );
      assert.equal(res.ok, true);
      assert.ok(registered.includes('CommandOrControl+Shift+D'), 'toggleDraw hotkey must be registered');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v1.2.1 Parity 2: Compact controlbar & dedicated annotator.html bottom toolbar with 4 color swatches', () => {
  const cbHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'controlbar.html'), 'utf8');
  assert.match(cbHtml, /id="drawBtn"/);
  assert.match(cbHtml, /title="Draw on screen"/);
  assert.match(cbHtml, /title="Drop chapter marker"/);
  assert.doesNotMatch(cbHtml, /id="drawToolsGroup"/, 'Inline drawToolsGroup should be removed from controlbar.html');

  const annHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'annotator.html'), 'utf8');
  assert.match(annHtml, /class="annotator-toolbar"/);
  assert.match(annHtml, /data-annotator-color="--color-accent"/);
  assert.match(annHtml, /data-annotator-color="--color-bad"/);
  assert.match(annHtml, /data-annotator-color="--color-cool"/);
  assert.match(annHtml, /data-annotator-color="--color-ink"/);
  assert.match(annHtml, /id="doneDrawBtn"/);
});

test('v1.2.1 Parity 3: Home welcome banner, live filename preview, Editor Set In/Out & Copy path, Library Sync & Refresh, Settings & Capability IDs', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
  const requiredIds = [
    'welcomeBanner',
    'welcomeFolderPath',
    'dismissWelcomeBtn',
    'filenamePreview',
    'syncLibraryBtn',
    'edCopyPathBtn',
    'setCutStartBtn',
    'setCutEndBtn',
    'setDefaultFpsSelect',
    'setSilenceThresholdInput',
    'hkDrawBtn',
    'setShowWelcomeBtn',
    'settingsVersionLabel',
    'menuBarFieldGroup',
    'updateBanner',
    'setInstallUpdateBtn',
    'setRetryUpdateCheckBtn',
    'setCancelUpdateBtn',
    'setOpenReleasePageBtn'
  ];
  for (const id of requiredIds) {
    assert.match(indexHtml, new RegExp(`id="${id}"`), `index.html must contain #${id}`);
  }
  assert.match(indexHtml, /QuickCast v2\.0\.3/);
  assert.match(indexHtml, /connect-src 'none'/);
  assert.match(indexHtml, /data-hotkey-display="pauseResume"/);
  assert.match(indexHtml, /data-hotkey-display="chapterMarker"/);
  assert.match(indexHtml, /data-hotkey-display="toggleDraw"/);
});

test('v1.2.1 Parity 4: DESIGN.md present and zero literal hex colors outside tokens.css', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'DESIGN.md')), 'DESIGN.md must exist');
  const filesToCheck = ['styles.css', 'index.html', 'controlbar.html', 'region-selector.html'];
  for (const f of filesToCheck) {
    const content = fs.readFileSync(path.join(ROOT, 'src', 'renderer', f), 'utf8');
    const hexMatches = content.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.equal(hexMatches.length, 0, `${f} must not contain literal hex colors, found: ${hexMatches.join(', ')}`);
  }
  const stylesCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  assert.match(stylesCss, /body\[data-platform="darwin"\]\s+\.app-header\s*\{[^}]*padding-left:\s*88px/);
  assert.match(stylesCss, /\.modal-card\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/);
  assert.match(stylesCss, /\.ruled-list\s*\{[^}]*flex-shrink:\s*0/);
});

test('v2.0.0 Parity 5: Workbench region inputs, Editor crop UI IDs, and strict CSP', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
  const requiredIds = [
    'regionSummaryRow',
    'regionXInput',
    'regionYInput',
    'regionWInput',
    'regionHInput',
    'selectRegionBtn',
    'edToggleCropBtn',
    'edResetCropBtn',
    'cropAspectSeg',
    'edCropReadout',
    'cropOverlay',
    'cropBox'
  ];
  for (const id of requiredIds) {
    assert.match(indexHtml, new RegExp(`id="${id}"`), `index.html must contain #${id}`);
  }
  assert.match(indexHtml, /connect-src 'none'/);
  const regHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'region-selector.html'), 'utf8');
  assert.match(regHtml, /connect-src 'none'/);
});
