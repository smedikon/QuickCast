'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { LocalStore, DEFAULT_HOTKEYS } = require('../../src/main/store');
const { registerHotkeysWithRegistry } = require('../../src/main/backend-helpers');

const ROOT = path.resolve(__dirname, '../..');

test('LocalStore includes guideMode defaults, migrates legacy settings, and never stores API keys', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-guide-store-cfg-'));
  try {
    // Write legacy settings without guideMode or guideStartStop
    fs.writeFileSync(
      path.join(dir, 'settings.json'),
      JSON.stringify({ saveFolder: dir, hotkeys: { startStop: 'CommandOrControl+Shift+R' } }),
      'utf8'
    );
    const ls = new LocalStore(dir);
    const s = ls.getSettings();
    assert.equal(DEFAULT_HOTKEYS.guideStartStop, 'CommandOrControl+Shift+G');
    assert.equal(s.hotkeys.guideStartStop, 'CommandOrControl+Shift+G');
    assert.equal(s.guideMode.aiProvider, 'gemini');
    assert.equal(s.guideMode.duplicateThreshold, 0.025);
    assert.equal(s.guideMode.includeNarration, false);

    const updated = ls.updateSettings({ guideMode: { aiProvider: 'anthropic', duplicateThreshold: 0.04 } });
    assert.equal(updated.guideMode.aiProvider, 'anthropic');
    assert.equal(updated.guideMode.duplicateThreshold, 0.04);
    assert.equal('apiKey' in updated.guideMode, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('registerHotkeysWithRegistry registers guideStartStop dynamically and stays backward compatible', () => {
  const registered = [];
  const res = registerHotkeysWithRegistry(
    { ...DEFAULT_HOTKEYS },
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
  assert.ok(registered.includes('CommandOrControl+Shift+G'));
});

test('controlbar.html supports guide mode click counter with strict CSP and zero literal hexes', () => {
  const cbHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'controlbar.html'), 'utf8');
  assert.match(cbHtml, /id="clickCountLabel"/);
  assert.match(cbHtml, /connect-src 'none'/);
  const hexMatches = cbHtml.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  assert.equal(hexMatches.length, 0);
});

test('main-preload.js exposes Guide Mode IPC APIs', () => {
  const preload = fs.readFileSync(path.join(ROOT, 'src', 'preload', 'main-preload.js'), 'utf8');
  for (const fn of [
    'guideList',
    'guideGet',
    'guideStartCapture',
    'guideStopCapture',
    'guideProcessLocal',
    'guideExportHtml',
    'guideExportPdf',
    'guideExportMarkdownZip',
    'guideExportSkillMd',
    'onGuideCaptureState'
  ]) {
    assert.ok(preload.includes(fn), `main-preload.js must expose ${fn}`);
  }
});

test('main.js enforces video/guide re-entrancy, strips immutable fields on guide:update, and falls back to rawSteps in guide:updateStepBlur', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.js'), 'utf8');
  assert.match(mainSrc, /Stop the active Guide capture session before starting a video recording/);
  assert.match(mainSrc, /delete safePatch\.rawSteps/);
  assert.match(mainSrc, /Array\.isArray\(guide\.smartSteps\)[\s\S]*guide\.rawSteps/);
});
