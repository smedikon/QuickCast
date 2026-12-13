'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const entitlements = require('../../src/main/guide/entitlements');
const { GuideStore, resolveContainedPath } = require('../../src/main/guide/guide-store');
const { slugifyTitle, createGuideObject, createStepObject } = require('../../src/shared/guide-types');

test('entitlements seam exposes canUseGuideMode() = true and unlimited limits()', () => {
  assert.equal(entitlements.canUseGuideMode(), true);
  const lim = entitlements.limits();
  assert.equal(lim.maxGuides, Infinity);
  assert.equal(lim.maxStepsPerGuide, Infinity);
  assert.equal(lim.exportsEnabled, true);
  assert.equal(lim.aiRoutesEnabled, true);
});

test('guide-types slugifyTitle and constructors produce expected shapes', () => {
  assert.equal(slugifyTitle('Reset VPN Password (macOS)!'), 'reset-vpn-password-macos');
  assert.equal(slugifyTitle('   '), 'quickcast-guide');

  const guide = createGuideObject({ title: 'My Guide', caseId: 'CASE-42' });
  assert.ok(guide.id.startsWith('guide-'));
  assert.equal(guide.schemaVersion, 1);
  assert.equal(guide.title, 'My Guide');
  assert.equal(guide.caseId, 'CASE-42');
  assert.deepEqual(guide.rawSteps, []);
  assert.equal(guide.smartSteps, null);
  assert.deepEqual(guide.droppedStepIds, []);
  assert.equal(guide.smartSource, null);
  assert.equal(guide.summary, '');
  assert.equal(guide.narrationAudioPath, null);

  const step = createStepObject({ id: 'step-001', index: 1, appName: 'Safari' });
  assert.equal(step.id, 'step-001');
  assert.equal(step.type, 'click');
  assert.equal(step.elementLabel, null);
  assert.equal(step.redacted, false);
  assert.deepEqual(step.redactionRegions, []);
});

test('GuideStore CRUD, search, duplicate, path traversal guard, and immutable rawSteps preservation', () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-guide-store-'));
  try {
    const store = new GuideStore(userDataDir);
    const created = store.createGuide({ title: 'Login Flow', caseId: 'INC-101' });
    const guideDir = path.join(userDataDir, 'guides', created.id);
    assert.ok(fs.existsSync(path.join(guideDir, 'guide.json')));
    assert.ok(fs.existsSync(path.join(guideDir, 'assets')));

    // Path traversal must throw
    assert.throws(() => store.resolveAssetPath(created.id, '../../etc/passwd'), /traversal|invalid/i);
    assert.throws(() => store.resolveAssetPath(created.id, '/abs/path.png'), /traversal|invalid/i);
    const validAsset = store.resolveAssetPath(created.id, 'assets/step-001.png');
    assert.equal(validAsset, path.join(guideDir, 'assets', 'step-001.png'));
    fs.writeFileSync(validAsset, Buffer.from('fake-png'));

    // Add raw steps + smart steps
    const r1 = createStepObject({ id: 'step-001', index: 1, appName: 'Chrome', rawTitle: 'Click Sign In', imagePath: 'assets/step-001.png' });
    const r2 = createStepObject({ id: 'step-002', index: 2, appName: 'Chrome', rawTitle: 'Click Next', imagePath: 'assets/step-001.png' });
    store.updateGuide(created.id, {
      rawSteps: [r1, r2],
      smartSteps: [
        { ...r1, sourceStepId: 'step-001', title: 'Sign in', description: 'Click Sign In.' },
        { ...r2, sourceStepId: 'step-002', title: 'Continue', description: 'Click Next.' }
      ],
      smartSource: { route: 'local', provider: 'local-heuristics', processedAt: new Date().toISOString() }
    });

    // Delete from smartSteps only -> rawSteps remains intact
    const afterDelete = store.deleteSmartStep(created.id, 'step-001');
    assert.equal(afterDelete.smartSteps.length, 1);
    assert.equal(afterDelete.smartSteps[0].id, 'step-002');
    assert.equal(afterDelete.smartSteps[0].index, 1);
    assert.equal(afterDelete.rawSteps.length, 2, 'rawSteps must never be deleted');

    // Add manual step & reorder
    const afterManual = store.addManualStep(created.id, { title: 'Verify dashboard', description: 'Confirm page loads.' });
    assert.equal(afterManual.smartSteps.length, 2);
    assert.equal(afterManual.smartSteps[1].type, 'manual');
    assert.equal(afterManual.rawSteps.length, 2, 'manual step must not mutate rawSteps');

    const manualId = afterManual.smartSteps[1].id;
    const reordered = store.reorderSmartSteps(created.id, [manualId, 'step-002']);
    assert.equal(reordered.smartSteps[0].id, manualId);
    assert.equal(reordered.smartSteps[0].index, 1);
    assert.equal(reordered.smartSteps[1].id, 'step-002');
    assert.equal(reordered.smartSteps[1].index, 2);

    // Rename & Duplicate
    const renamed = store.renameGuide(created.id, 'Updated Login Flow');
    assert.equal(renamed.title, 'Updated Login Flow');

    const dup = store.duplicateGuide(created.id);
    assert.notEqual(dup.id, created.id);
    assert.match(dup.title, /Updated Login Flow \(Copy\)/);
    assert.ok(fs.existsSync(store.resolveAssetPath(dup.id, 'assets/step-001.png')));

    // List & Search
    const all = store.listGuides();
    assert.equal(all.length, 2);
    const filtered = store.listGuides('Copy');
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, dup.id);

    // Delete
    assert.equal(store.deleteGuide(created.id), true);
    assert.equal(store.getGuide(created.id), null);
    assert.equal(store.listGuides().length, 1);
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('resolveContainedPath rejects traversal outside guideDir', () => {
  const baseDir = path.join(os.tmpdir(), 'qc-contain-test');
  assert.throws(() => resolveContainedPath(baseDir, '../secrets/keys.enc'), /traversal|escapes/i);
  assert.throws(() => resolveContainedPath(baseDir, '/etc/passwd'), /traversal/i);
  assert.equal(resolveContainedPath(baseDir, 'assets/step-01.png'), path.resolve(baseDir, 'assets/step-01.png'));
});
