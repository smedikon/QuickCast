'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '../..');
const RENDERER_DIR = path.join(ROOT, 'src', 'renderer');

function createDomMock() {
  const elements = new Map();
  const makeEl = (id = '', tag = 'DIV') => {
    const classSet = new Set();
    const listeners = {};
    const el = {
      id,
      tagName: tag,
      value: '',
      textContent: '',
      _innerHTML: '',
      get innerHTML() { return el._innerHTML; },
      set innerHTML(v) { el._innerHTML = String(v || ''); if (!v) el.children = []; },
      checked: false,
      disabled: false,
      src: '',
      children: [],
      dataset: {},
      style: {},
      classList: {
        add: (...c) => c.forEach((x) => classSet.add(x)),
        remove: (...c) => c.forEach((x) => classSet.delete(x)),
        toggle: (c, force) => {
          if (force === undefined) {
            if (classSet.has(c)) classSet.delete(c);
            else classSet.add(c);
          } else if (force) classSet.add(c);
          else classSet.delete(c);
        },
        contains: (c) => classSet.has(c)
      },
      addEventListener: (ev, cb) => {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(cb);
      },
      dispatchEvent: async (ev) => {
        const eventObj = typeof ev === 'string' ? { type: ev } : ev;
        eventObj.preventDefault = eventObj.preventDefault || (() => {});
        eventObj.stopPropagation = eventObj.stopPropagation || (() => {});
        for (const cb of listeners[eventObj.type] || []) await cb(eventObj);
      },
      click: async () => el.dispatchEvent({ type: 'click', target: el }),
      appendChild: (c) => { el.children.push(c); return c; },
      querySelector: (sel) => {
        el._qs = el._qs || new Map();
        if (!el._qs.has(sel)) el._qs.set(sel, makeEl(sel));
        return el._qs.get(sel);
      },
      querySelectorAll: () => [],
      closest: () => null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 400 }),
      getContext: () => ({
        clearRect: () => {},
        fillRect: () => {},
        strokeRect: () => {},
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        setLineDash: () => {}
      })
    };
    return el;
  };
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  };
  return {
    getEl,
    document: {
      getElementById: (id) => getEl(id),
      createElement: (tag) => makeEl('', tag.toUpperCase()),
      querySelectorAll: () => []
    }
  };
}

test('Static UI lint: zero upgrade/limit copy, zero literal hexes outside tokens.css, strict CSP, zero emojis', () => {
  const forbiddenCopy = /\b(upgrade|paywall|subscribe|subscription|free\s+tier|pro\s+plan|unlock\s+pro|usage\s+limit)\b/i;
  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

  for (const file of fs.readdirSync(RENDERER_DIR)) {
    const full = path.join(RENDERER_DIR, file);
    if (!fs.statSync(full).isFile()) continue;
    const text = fs.readFileSync(full, 'utf8');
    if (/\.(html|js|css)$/i.test(file)) {
      assert.equal(forbiddenCopy.test(text), false, `Forbidden upgrade/limit copy found in ${file}`);
    }
    if ((file.endsWith('.html') || file.endsWith('.css')) && file !== 'tokens.css') {
      const hexes = text.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
      assert.equal(hexes.length, 0, `${file} contains literal hexes: ${hexes.join(', ')}`);
    }
    if (file.endsWith('.html')) {
      assert.match(text, /connect-src\s+'none'/, `${file} missing connect-src 'none'`);
    }
    if (file.endsWith('.html') || file.endsWith('.js')) {
      assert.equal(emojiRegex.test(text), false, `${file} contains emoji`);
    }
  }
});

test('index.html includes Permissions Accessibility row, Settings Guide AI section, and Guides View IDs', () => {
  const html = fs.readFileSync(path.join(RENDERER_DIR, 'index.html'), 'utf8');
  const requiredIds = [
    'navGuidesBtn',
    'guidesView',
    'guidesLibraryPane',
    'guideEditorPane',
    'guideStartBtn',
    'guideSearchInput',
    'guidesList',
    'guideTitleInput',
    'guideListModeSeg',
    'guideStepsList',
    'guideStepImage',
    'guideBlurCanvas',
    'guideSmartStatusBadge',
    'guideRunLocalBtn',
    'guideExportBundleBtn',
    'guideImportBundleBtn',
    'guideRunApiBtn',
    'guideExportHtmlBtn',
    'guideExportPdfBtn',
    'guideExportZipBtn',
    'guideExportSkillBtn',
    'guideImportModal',
    'guideSkillModal',
    'permAxRow',
    'permAxBadge',
    'permAxRequestBtn',
    'permAxOpenBtn',
    'guideAiProviderSelect',
    'guideAiBaseUrlInput',
    'guideAiModelInput',
    'guideAiKeyInput',
    'guideAiSaveKeyBtn',
    'guideAiTestKeyBtn',
    'guideAiHelpLink',
    'guideAiHelpSteps',
    'hotkeyGuideStartStopBtn'
  ];
  for (const id of requiredIds) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html missing #${id}`);
  }
  assert.match(html, /guide-editor\.js/);
});

test('GuideModeController manages library, Smart/All Clicks toggle, deletes from smart only, Route A/B/C, and Settings AI help', async () => {
  const guideTypesCode = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'guide-types.js'), 'utf8');
  const guideEditorCode = fs.readFileSync(path.join(RENDERER_DIR, 'guide-editor.js'), 'utf8');
  const { document, getEl } = createDomMock();

  const raw1 = { id: 'step-001', index: 1, type: 'click', appName: 'Chrome', rawTitle: 'Click Login', title: 'Click Login', description: '', imagePath: 'assets/step-001.png', redactionRegions: [] };
  const raw2 = { id: 'step-002', index: 2, type: 'click', appName: 'Chrome', rawTitle: 'Click Submit', title: 'Click Submit', description: '', imagePath: 'assets/step-002.png', redactionRegions: [] };
  let activeGuide = {
    id: 'guide-1',
    title: 'Login Guide',
    caseId: 'INC-1',
    summary: 'Sign in.',
    rawSteps: [raw1, raw2],
    smartSteps: [{ ...raw1, sourceStepId: 'step-001', title: 'Sign in', description: 'Click Login.' }],
    droppedStepIds: ['step-002'],
    smartSource: { route: 'local', provider: 'local-heuristics', processedAt: '2026-12-12T00:00:00Z' }
  };

  let deletedSmartId = null;
  let openExternalUrlCalled = null;
  const api = {
    guideList: async () => [activeGuide],
    guideGet: async () => activeGuide,
    guideUpdate: async (id, patch) => { activeGuide = { ...activeGuide, ...patch }; return activeGuide; },
    guideDeleteSmartStep: async (id, stepId) => {
      deletedSmartId = stepId;
      activeGuide = { ...activeGuide, smartSteps: activeGuide.smartSteps.filter((s) => s.id !== stepId) };
      return activeGuide;
    },
    guideProcessApi: async () => ({ ok: false, error: 'Invalid API key (HTTP 401)', guide: activeGuide }),
    guideGetProviderHelp: async () => ({
      gemini: {
        id: 'gemini',
        label: 'Gemini',
        defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        defaultModel: 'gemini-2.5-flash',
        keyPageUrl: 'https://aistudio.google.com/apikey',
        helpSteps: ['Sign in at Google AI Studio.', 'Create API key.'],
        billingNotice: 'Billed to your own Google account.'
      },
      openai: {
        id: 'openai',
        label: 'OpenAI',
        defaultBaseUrl: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4o-mini',
        keyPageUrl: 'https://platform.openai.com/api-keys',
        helpSteps: ['Sign in at OpenAI.', 'Create secret key.'],
        billingNotice: 'Billed to your own OpenAI account.'
      }
    }),
    guideGetApiKeyStatus: async () => ({ encryptionAvailable: true, hasKey: false }),
    guideOpenProviderKeyPage: async (url) => { openExternalUrlCalled = url; return { ok: true }; },
    guideResolveAssetUrl: async () => 'file:///tmp/step.png',
    guideListAssets: async () => ['assets/step-001.png'],
    updateSettings: async (p) => p,
    onGuideCaptureState: () => () => {},
    onGuideCaptureStopped: () => () => {}
  };

  const sandbox = { window: {}, document, console, confirm: () => true, prompt: () => 'Renamed' };
  vm.createContext(sandbox);
  vm.runInContext(guideTypesCode, sandbox);
  vm.runInContext(guideEditorCode, sandbox);

  const toasts = [];
  const ctrl = new sandbox.window.GuideModeController(api, (m) => toasts.push(m), {
    aiProvider: 'gemini',
    aiBaseUrl: '',
    aiModel: '',
    duplicateThreshold: 0.025,
    includeNarration: false
  });
  await ctrl.init();
  assert.equal(getEl('guidesList').children.length, 1);

  await ctrl.openGuide('guide-1');
  assert.equal(getEl('guideTitleInput').value, 'Login Guide');
  assert.match(getEl('guideSmartStatusBadge').textContent, /Local heuristics/i);

  // Switch to All Clicks and back
  await ctrl.setListMode('raw');
  assert.equal(getEl('guideStepsList').children.length, 2);
  await ctrl.setListMode('smart');
  assert.equal(getEl('guideStepsList').children.length, 1);

  // Delete from smart steps preserves rawSteps
  await ctrl.deleteSmartStep('step-001');
  assert.equal(deletedSmartId, 'step-001');
  assert.equal(activeGuide.rawSteps.length, 2);

  // Route C failure keeps existing state & reports error
  await ctrl.runApiProcess();
  assert.ok(toasts.some((t) => /401|Invalid API key/i.test(t)));

  // Settings AI help
  await getEl('guideAiHelpLink').click();
  assert.equal(openExternalUrlCalled, 'https://aistudio.google.com/apikey');

  // openai-compatible hides help link and shows custom endpoint guidance
  const provSel = getEl('guideAiProviderSelect');
  provSel.value = 'openai-compatible';
  await provSel.dispatchEvent('change');
  assert.equal(getEl('guideAiHelpLink').classList.contains('hidden'), true);
  assert.match(getEl('guideAiHelpSteps').textContent, /Base URL/);

  // Cache-busting on resolved asset URL
  assert.match(getEl('guideStepImage').src, /^file:\/\/\/tmp\/step\.png\?t=\d+/);
});

test('GuideModeController supports drag-to-reorder, manual step asset selector, and Smart/All Clicks counts', async () => {
  const guideTypesCode = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'guide-types.js'), 'utf8');
  const guideEditorCode = fs.readFileSync(path.join(RENDERER_DIR, 'guide-editor.js'), 'utf8');
  const { document, getEl } = createDomMock();

  const smartBtn = document.createElement('button');
  smartBtn.dataset.listMode = 'smart';
  const rawBtn = document.createElement('button');
  rawBtn.dataset.listMode = 'raw';
  getEl('guideListModeSeg').querySelectorAll = () => [smartBtn, rawBtn];

  let reordered = null;
  let updatedPatch = null;
  let activeGuide = {
    id: 'guide-2',
    title: 'Manual Step Guide',
    caseId: '',
    summary: '',
    rawSteps: [
      { id: 'step-001', index: 1, type: 'click', appName: 'Chrome', rawTitle: 'Click 1', title: 'Click 1', description: '', imagePath: 'assets/step-001.png' },
      { id: 'step-002', index: 2, type: 'click', appName: 'Chrome', rawTitle: 'Click 2', title: 'Click 2', description: '', imagePath: 'assets/step-002.png' }
    ],
    smartSteps: [
      { id: 'step-001', index: 1, type: 'click', appName: 'Chrome', rawTitle: 'Click 1', title: 'Click 1', description: '', imagePath: 'assets/step-001.png' },
      { id: 'step-m1', index: 2, type: 'manual', appName: 'Manual', rawTitle: 'Note', title: 'Note', description: '', imagePath: null }
    ],
    droppedStepIds: ['step-002'],
    smartSource: { route: 'local', provider: 'local-heuristics', processedAt: '2026-12-12T00:00:00Z' }
  };

  const api = {
    guideList: async () => [activeGuide],
    guideGet: async () => activeGuide,
    guideUpdate: async (id, patch) => { updatedPatch = patch; activeGuide = { ...activeGuide, ...patch }; return activeGuide; },
    guideReorderSteps: async (id, ids) => {
      reordered = ids;
      const byId = new Map(activeGuide.smartSteps.map((s) => [s.id, s]));
      activeGuide = { ...activeGuide, smartSteps: ids.map((sid) => byId.get(sid)) };
      return activeGuide;
    },
    guideResolveAssetUrl: async () => 'file:///tmp/step.png',
    guideListAssets: async () => ['assets/step-001.png', 'assets/step-002.png'],
    guideGetProviderHelp: async () => ({}),
    guideGetApiKeyStatus: async () => ({ encryptionAvailable: true, hasKey: false }),
    updateSettings: async (p) => p,
    onGuideCaptureState: () => () => {},
    onGuideCaptureStopped: () => () => {}
  };

  const sandbox = { window: {}, document, console, confirm: () => true, prompt: () => 'Renamed' };
  vm.createContext(sandbox);
  vm.runInContext(guideTypesCode, sandbox);
  vm.runInContext(guideEditorCode, sandbox);

  const ctrl = new sandbox.window.GuideModeController(api, () => {}, { aiProvider: 'gemini', duplicateThreshold: 0.025 });
  await ctrl.init();
  await ctrl.openGuide('guide-2');

  assert.equal(smartBtn.textContent, 'Smart Steps (2)');
  assert.equal(rawBtn.textContent, 'All Clicks (2)');

  const cards = getEl('guideStepsList').children;
  assert.equal(cards.length, 2);
  assert.equal(cards[0].draggable, true);
  await cards[1].dispatchEvent({ type: 'dragstart', dataTransfer: { setData: () => {}, effectAllowed: '' } });
  await cards[0].dispatchEvent({ type: 'drop', dataTransfer: { getData: () => 'step-m1' } });
  assert.deepEqual(reordered, ['step-m1', 'step-001']);

  // Manual step has asset select
  const manualCard = getEl('guideStepsList').children.find((c) => c.dataset.stepId === 'step-m1');
  const selectEl = manualCard.querySelector('.guide-step-body').children.find((c) => c.className === 'step-asset-select');
  assert.ok(selectEl, 'Manual step should include step-asset-select');
  selectEl.value = 'assets/step-002.png';
  await selectEl.dispatchEvent('change');
  assert.equal(updatedPatch.smartSteps.find((s) => s.id === 'step-m1').imagePath, 'assets/step-002.png');
});

test('GuideModeController restores saved aiProvider/includeNarration in syncSettingsUI and toasts capture warnings', async () => {
  const guideTypesCode = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'guide-types.js'), 'utf8');
  const guideEditorCode = fs.readFileSync(path.join(RENDERER_DIR, 'guide-editor.js'), 'utf8');
  const { document, getEl } = createDomMock();

  const toasts = [];
  getEl('guideAiProviderSelect').value = 'gemini';
  const api = {
    guideList: async () => [],
    guideGetProviderHelp: async () => ({
      gemini: { defaultBaseUrl: 'https://gemini.example', defaultModel: 'gemini-2.5-flash', helpSteps: ['g'], billingNotice: 'b' },
      anthropic: { defaultBaseUrl: 'https://api.anthropic.com/v1', defaultModel: 'claude-sonnet-4-20250514', helpSteps: ['a'], billingNotice: 'b' }
    }),
    guideGetApiKeyStatus: async () => ({ encryptionAvailable: true, hasKey: true }),
    updateSettings: async (p) => p,
    onGuideCaptureState: () => () => {},
    onGuideCaptureStopped: () => () => {}
  };

  const sandbox = { window: {}, document, console, confirm: () => true, prompt: () => 'Renamed' };
  vm.createContext(sandbox);
  vm.runInContext(guideTypesCode, sandbox);
  vm.runInContext(guideEditorCode, sandbox);

  const ctrl = new sandbox.window.GuideModeController(api, (m) => toasts.push(m), {
    aiProvider: 'anthropic',
    aiBaseUrl: 'https://custom.anthropic.local/v1',
    aiModel: 'claude-3-7-sonnet',
    duplicateThreshold: 0.05,
    includeNarration: true
  });
  await ctrl.init();

  assert.equal(getEl('guideAiProviderSelect').value, 'anthropic');
  assert.equal(getEl('guideAiBaseUrlInput').value, 'https://custom.anthropic.local/v1');
  assert.equal(getEl('guideAiModelInput').value, 'claude-3-7-sonnet');
  assert.equal(getEl('guideNarrationToggle').checked, true);

  ctrl._onCaptureState({ status: 'recording', clickCount: 1, warning: 'Disk space low' });
  assert.ok(toasts.includes('Disk space low'));
});
