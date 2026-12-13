'use strict';

const fs = require('fs');
const path = require('path');
const {
  SMART_RESULT_JSON_SCHEMA,
  extractJsonPayload,
  validateSmartResult,
  applySmartResultToGuide,
  computeSmartDiffPreview
} = require('./smart-schema');
const { resolveContainedPath } = require('./guide-store');

function buildPromptMarkdown(guideTitle) {
  return [
    `# QuickCast Smart Steps Prompt — ${guideTitle || 'Untitled Guide'}`,
    '',
    'You are turning raw screen-capture clicks into a clear, accurate step-by-step tutorial.',
    '',
    '## Input Files',
    '- `steps.json`: Ordered list of captured raw clicks with timestamps, app names, window titles, and element labels (when available).',
    '- `images/`: Marked screenshots for each step (the gold/white ring marks the exact click point).',
    '- `schema.json`: Strict JSON Schema your output must satisfy.',
    '',
    '## Strict Grounding Rules',
    '1. **Do NOT invent** UI elements, menu items, button names, or outcomes that are not visible in the screenshots or `steps.json`.',
    '2. Every `stepId` in `steps.json` must appear in **either** `kept` or `dropped` exactly once (no missing IDs, no invented IDs).',
    '3. Drop accidental, duplicate, or redundant clicks; keep all meaningful transitions and set `stepType: "doubleClick"` where appropriate.',
    '4. Write concise, imperative titles (max 140 chars) and 1–2 sentence descriptions (max 600 chars) grounded in what is shown.',
    '5. Output **only** valid JSON matching `schema.json` (save as `smart-steps.json` to import back into QuickCast).',
    ''
  ].join('\n');
}

function exportPromptBundle(guide, guideDir, outputDir) {
  fs.mkdirSync(outputDir, { recursive: true });
  const imagesDir = path.join(outputDir, 'images');
  fs.mkdirSync(imagesDir, { recursive: true });

  const rawSteps = Array.isArray(guide.rawSteps) ? guide.rawSteps : [];
  const sanitizedSteps = rawSteps.map((s) => {
    let imageFile = null;
    if (s.imagePath && guideDir) {
      try {
        const srcPath = resolveContainedPath(guideDir, s.imagePath);
        if (fs.existsSync(srcPath)) {
          const fileName = path.basename(s.imagePath);
          fs.copyFileSync(srcPath, path.join(imagesDir, fileName));
          imageFile = `images/${fileName}`;
        }
      } catch {
        // Skip invalid asset path safely
      }
    }
    return {
      id: s.id,
      index: s.index,
      timestampMs: s.timestampMs,
      type: s.type,
      button: s.button || 'left',
      appName: s.appName || '',
      windowTitle: s.redacted ? '[redacted]' : (s.windowTitle || ''),
      elementLabel: s.redacted ? null : (s.elementLabel || null),
      redacted: Boolean(s.redacted),
      rawTitle: s.rawTitle || '',
      imageFile
    };
  });

  const promptPath = path.join(outputDir, 'prompt.md');
  const stepsPath = path.join(outputDir, 'steps.json');
  const schemaPath = path.join(outputDir, 'schema.json');

  fs.writeFileSync(promptPath, buildPromptMarkdown(guide.title), 'utf8');
  fs.writeFileSync(
    stepsPath,
    JSON.stringify(
      {
        guideId: guide.id,
        title: guide.title,
        sourceApp: guide.sourceApp || '',
        steps: sanitizedSteps
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(schemaPath, JSON.stringify(SMART_RESULT_JSON_SCHEMA, null, 2), 'utf8');

  return { outputDir, promptPath, stepsPath, schemaPath, imagesDir };
}

function previewPromptImport(guide, jsonInput) {
  let parsed;
  try {
    parsed = extractJsonPayload(jsonInput);
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${err.message}` };
  }
  const validated = validateSmartResult(parsed, guide.rawSteps || []);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }
  return {
    ok: true,
    validated: validated.data,
    preview: computeSmartDiffPreview(guide, validated.data)
  };
}

function applyPromptImport(guideStore, guideId, validatedData) {
  const guide = guideStore.getGuide(guideId);
  if (!guide) throw new Error('Guide not found.');
  const recheck = validateSmartResult(validatedData, guide.rawSteps || []);
  if (!recheck.ok) {
    throw new Error(recheck.error);
  }
  const updated = applySmartResultToGuide(guide, recheck.data, {
    route: 'prompt',
    provider: 'prompt-bundle',
    processedAt: new Date().toISOString()
  });
  return guideStore.saveGuide(updated);
}

module.exports = {
  buildPromptMarkdown,
  exportPromptBundle,
  previewPromptImport,
  applyPromptImport
};
