'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { GuideStore } = require('../../src/main/guide/guide-store');
const { exportPromptBundle, previewPromptImport, applyPromptImport } = require('../../src/main/guide/route-prompt');
const { createStepObject } = require('../../src/shared/guide-types');

test('Route B exportPromptBundle writes prompt.md, steps.json, schema.json, and images/ without secrets or host paths', () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-prompt-ud-'));
  const bundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-prompt-out-'));
  try {
    const store = new GuideStore(userDataDir);
    const guide = store.createGuide({ title: 'VPN Setup' });
    const img1 = store.resolveAssetPath(guide.id, 'assets/step-001.png');
    fs.writeFileSync(img1, Buffer.from('png1'));

    const rawSteps = [
      createStepObject({ id: 'step-001', index: 1, appName: 'System Settings', windowTitle: 'Network', elementLabel: 'VPN', imagePath: 'assets/step-001.png', rawTitle: 'Click "VPN" in System Settings' }),
      createStepObject({ id: 'step-002', index: 2, appName: 'System Settings', windowTitle: 'Secret Token Page', elementLabel: 'Password', redacted: true, imagePath: null, rawTitle: 'Enter password in System Settings' })
    ];
    const saved = store.updateGuide(guide.id, { rawSteps });

    const res = exportPromptBundle(saved, store.getGuideDir(guide.id), bundleDir);
    assert.ok(fs.existsSync(res.promptPath));
    assert.ok(fs.existsSync(res.stepsPath));
    assert.ok(fs.existsSync(res.schemaPath));
    assert.ok(fs.existsSync(path.join(res.imagesDir, 'step-001.png')));

    const promptMd = fs.readFileSync(res.promptPath, 'utf8');
    assert.match(promptMd, /Do NOT invent/i);

    const stepsJson = JSON.parse(fs.readFileSync(res.stepsPath, 'utf8'));
    assert.equal(stepsJson.steps.length, 2);
    assert.equal(stepsJson.steps[0].imageFile, 'images/step-001.png');
    assert.equal(stepsJson.steps[1].windowTitle, '[redacted]', 'windowTitle on redacted step must be redacted');
    assert.equal(JSON.stringify(stepsJson).includes(userDataDir), false, 'Must not leak host userDataDir');

    const schemaJson = JSON.parse(fs.readFileSync(res.schemaPath, 'utf8'));
    assert.equal(schemaJson.title, 'QuickCastSmartStepsResult');
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('Route B previewPromptImport and applyPromptImport accept valid JSON and reject malformed/partial without modifying guide', () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-prompt-imp-'));
  try {
    const store = new GuideStore(userDataDir);
    const guide = store.createGuide({ title: 'VPN Setup' });
    const rawSteps = [
      createStepObject({ id: 'step-001', index: 1, appName: 'Chrome', rawTitle: 'Click A' }),
      createStepObject({ id: 'step-002', index: 2, appName: 'Chrome', rawTitle: 'Click B' })
    ];
    const saved = store.updateGuide(guide.id, { rawSteps });

    // Malformed JSON
    const badJson = previewPromptImport(saved, '{not json');
    assert.equal(badJson.ok, false);
    assert.equal(store.getGuide(guide.id).smartSteps, null);

    // Partial (missing step-002)
    const partial = previewPromptImport(saved, JSON.stringify({
      summary: 'Test',
      kept: [{ stepId: 'step-001', title: 'Step 1', description: 'Do 1.' }],
      dropped: []
    }));
    assert.equal(partial.ok, false);
    assert.equal(store.getGuide(guide.id).smartSteps, null);

    // Wrong schema (missing description)
    const wrongSchema = previewPromptImport(saved, JSON.stringify({
      summary: 'Test',
      kept: [{ stepId: 'step-001', title: 'Step 1' }],
      dropped: ['step-002']
    }));
    assert.equal(wrongSchema.ok, false);

    // Valid import (with markdown fences)
    const validRaw = '```json\n' + JSON.stringify({
      summary: 'Configure VPN in Chrome.',
      kept: [{ stepId: 'step-001', title: 'Open VPN tab', description: 'Click the VPN tab in settings.' }],
      dropped: ['step-002']
    }) + '\n```';
    const preview = previewPromptImport(saved, validRaw);
    assert.equal(preview.ok, true);
    assert.equal(preview.preview.keptCount, 1);
    assert.equal(preview.preview.droppedCount, 1);
    // Still not applied until confirmed
    assert.equal(store.getGuide(guide.id).smartSteps, null);

    const applied = applyPromptImport(store, guide.id, preview.validated);
    assert.equal(applied.smartSource.route, 'prompt');
    assert.equal(applied.smartSource.provider, 'prompt-bundle');
    assert.equal(applied.smartSteps.length, 1);
    assert.equal(applied.smartSteps[0].title, 'Open VPN tab');
    assert.equal(applied.rawSteps.length, 2);
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
