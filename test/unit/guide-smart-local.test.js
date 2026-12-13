'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { validateSmartResult, applySmartResultToGuide, extractJsonPayload } = require('../../src/main/guide/smart-schema');
const { LocalSmartStepsProvider, generateRawTitle, detectPasswordStep } = require('../../src/main/guide/route-local');
const { encodePngRgba } = require('../../src/main/guide/image-ops');
const { createGuideObject, createStepObject } = require('../../src/shared/guide-types');

function writeSolidPng(filePath, r, g, b) {
  const w = 64;
  const h = 64;
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  fs.writeFileSync(filePath, encodePngRgba({ width: w, height: h, data }));
}

test('validateSmartResult accepts valid payload and rejects malformed, partial, duplicate, or hallucinated IDs', () => {
  const rawSteps = [
    createStepObject({ id: 'step-001', index: 1 }),
    createStepObject({ id: 'step-002', index: 2 })
  ];

  const valid = validateSmartResult(
    {
      summary: 'Open settings and save.',
      kept: [{ stepId: 'step-001', stepType: 'doubleClick', title: 'Open Settings', description: 'Double-click Settings.' }],
      dropped: ['step-002']
    },
    rawSteps
  );
  assert.equal(valid.ok, true);

  assert.equal(validateSmartResult(null, rawSteps).ok, false);
  assert.equal(validateSmartResult({ summary: '', kept: [], dropped: [] }, rawSteps).ok, false);
  // Missing step-002 (partial)
  assert.equal(
    validateSmartResult(
      { summary: 'Sum', kept: [{ stepId: 'step-001', title: 'A', description: 'B' }], dropped: [] },
      rawSteps
    ).ok,
    false
  );
  // Hallucinated step-999
  assert.equal(
    validateSmartResult(
      {
        summary: 'Sum',
        kept: [{ stepId: 'step-001', title: 'A', description: 'B' }],
        dropped: ['step-002', 'step-999']
      },
      rawSteps
    ).ok,
    false
  );
  // Overlap in kept and dropped
  assert.equal(
    validateSmartResult(
      {
        summary: 'Sum',
        kept: [{ stepId: 'step-001', title: 'A', description: 'B' }],
        dropped: ['step-001', 'step-002']
      },
      rawSteps
    ).ok,
    false
  );

  // Markdown fence extraction
  const parsed = extractJsonPayload('```json\n{"summary":"ok","kept":[],"dropped":[]}\n```');
  assert.equal(parsed.summary, 'ok');
});

test('applySmartResultToGuide preserves rawSteps and manual steps and records smartSource', () => {
  const rawSteps = [
    createStepObject({ id: 'step-001', index: 1, appName: 'Chrome', rawTitle: 'Click Login' }),
    createStepObject({ id: 'step-002', index: 2, appName: 'Chrome', rawTitle: 'Click Login' })
  ];
  const existingManual = createStepObject({ id: 'manual-1', type: 'manual', title: 'Check email', description: 'Look for code.' });
  const guide = createGuideObject({ title: 'Test', rawSteps, smartSteps: [existingManual] });

  const validated = validateSmartResult(
    {
      summary: 'Sign in.',
      kept: [{ stepId: 'step-001', stepType: 'doubleClick', title: 'Sign in', description: 'Double-click Login.' }],
      dropped: ['step-002']
    },
    rawSteps
  );
  const updated = applySmartResultToGuide(guide, validated.data, { route: 'local', provider: 'local-heuristics' });
  assert.equal(updated.rawSteps.length, 2);
  assert.equal(updated.smartSteps.length, 2);
  assert.equal(updated.smartSteps[0].type, 'doubleClick');
  assert.equal(updated.smartSteps[0].sourceStepId, 'step-001');
  assert.equal(updated.smartSteps[1].id, 'manual-1');
  assert.equal(updated.smartSource.route, 'local');
  assert.deepEqual(updated.droppedStepIds, ['step-002']);

  // Preserves user-applied blur regions on re-processing
  const withBlur = {
    ...updated,
    smartSteps: [
      { ...updated.smartSteps[0], redacted: true, redactionRegions: [{ id: 'b1', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }] },
      updated.smartSteps[1]
    ]
  };
  const reprocessed = applySmartResultToGuide(withBlur, validated.data, { route: 'prompt', provider: 'prompt-bundle' });
  assert.equal(reprocessed.smartSteps[0].redacted, true);
  assert.equal(reprocessed.smartSteps[0].redactionRegions.length, 1);
});

test('detectPasswordStep flags password cues in windowTitle as well as elementLabel', () => {
  const { detectPasswordStep } = require('../../src/main/guide/route-local');
  assert.equal(detectPasswordStep({ elementLabel: null, windowTitle: 'Change Password — Portal' }), true);
  assert.equal(detectPasswordStep({ elementLabel: 'Submit', windowTitle: 'Dashboard' }), false);
});

test('Route A heuristics: QuickCast drop, double-click collapse, 600ms/12px merge, duplicate screenshot drop, rawTitle, password flag, zero network', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-route-a-'));
  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error('Route A must never call fetch');
  };

  try {
    const assetsDir = path.join(tmpDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    writeSolidPng(path.join(assetsDir, 's1.png'), 20, 40, 80);
    writeSolidPng(path.join(assetsDir, 's2.png'), 20, 40, 80); // identical to s1
    writeSolidPng(path.join(assetsDir, 's3.png'), 220, 210, 40); // distinct
    writeSolidPng(path.join(assetsDir, 's4.png'), 220, 210, 40); // identical to s3
    writeSolidPng(path.join(assetsDir, 's5.png'), 30, 180, 90); // distinct

    const rawSteps = [
      // 1. QuickCast UI click -> dropped
      createStepObject({ id: 's-qc', index: 1, timestampMs: 100, appName: 'QuickCast', windowTitle: 'QuickCast', clickX: 50, clickY: 50, screenshotPath: 'assets/s1.png' }),
      // 2 & 3. Double-click (250ms apart, 4px apart) -> collapse to s-2 as doubleClick, drop s-1
      createStepObject({ id: 's-1', index: 2, timestampMs: 1000, appName: 'Chrome', windowTitle: 'Portal', elementLabel: 'Settings', clickX: 100, clickY: 100, screenshotPath: 'assets/s1.png' }),
      createStepObject({ id: 's-2', index: 3, timestampMs: 1250, appName: 'Chrome', windowTitle: 'Portal', elementLabel: 'Settings', clickX: 103, clickY: 102, screenshotPath: 'assets/s3.png' }),
      // 4 & 5. Rapid repeat (520ms apart, 8px apart) -> merge, keep s-3, drop s-4
      createStepObject({ id: 's-3', index: 4, timestampMs: 3000, appName: 'Chrome', windowTitle: 'Account', elementLabel: null, clickX: 300, clickY: 200, screenshotPath: 'assets/s3.png' }),
      createStepObject({ id: 's-4', index: 5, timestampMs: 3520, appName: 'Chrome', windowTitle: 'Account', elementLabel: null, clickX: 306, clickY: 204, screenshotPath: 'assets/s4.png' }),
      // 6. Near-duplicate screenshot with same context -> drop s-5
      createStepObject({ id: 's-5', index: 6, timestampMs: 6000, appName: 'Chrome', windowTitle: 'Account', elementLabel: null, clickX: 500, clickY: 400, screenshotPath: 'assets/s4.png' }),
      // 7. Password field -> kept & flagged redacted
      createStepObject({ id: 's-6', index: 7, timestampMs: 9000, appName: 'Chrome', windowTitle: 'Sign In', elementLabel: 'Password', clickX: 400, clickY: 300, screenshotPath: 'assets/s5.png' })
    ];

    assert.equal(generateRawTitle(rawSteps[1]), 'Click "Settings" in Chrome');
    assert.equal(generateRawTitle(rawSteps[3]), 'Click in Chrome (Account)');
    assert.equal(detectPasswordStep(rawSteps[6]), true);

    const guide = createGuideObject({ title: 'Portal Flow', rawSteps });
    const provider = new LocalSmartStepsProvider({ duplicateThreshold: 0.025 });
    const result = await provider.process(guide, { guideDir: tmpDir });

    const validated = validateSmartResult(result, rawSteps);
    assert.equal(validated.ok, true, validated.error);

    const keptIds = result.kept.map((k) => k.stepId);
    assert.deepEqual(keptIds, ['s-2', 's-3', 's-6']);
    assert.equal(result.kept[0].stepType, 'doubleClick');
    assert.ok(result.dropped.includes('s-qc'));
    assert.ok(result.dropped.includes('s-1'));
    assert.ok(result.dropped.includes('s-4'));
    assert.ok(result.dropped.includes('s-5'));
    assert.equal(fetchCalled, false, 'Route A must make zero network calls');
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
