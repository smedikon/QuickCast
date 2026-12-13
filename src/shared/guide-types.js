'use strict';

(function (global) {
  function slugifyTitle(title) {
    const slug = String(title || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    return slug || 'quickcast-guide';
  }

  function sanitizeFilenamePart(text, maxLen = 80) {
    return String(text || '')
      .trim()
      .replace(/[\/\\:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .slice(0, maxLen)
      .trim();
  }

  function createGuideObject(opts = {}) {
    const now = new Date().toISOString();
    const id = opts.id || `guide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    return {
      id,
      schemaVersion: 1,
      title: String(opts.title || 'Untitled Guide').trim() || 'Untitled Guide',
      caseId: sanitizeFilenamePart(opts.caseId || ''),
      createdAt: opts.createdAt || now,
      updatedAt: opts.updatedAt || now,
      sourceApp: opts.sourceApp || '',
      sourceApps: Array.isArray(opts.sourceApps) ? [...opts.sourceApps] : [],
      rawSteps: Array.isArray(opts.rawSteps) ? [...opts.rawSteps] : [],
      smartSteps: opts.smartSteps === undefined ? null : opts.smartSteps,
      droppedStepIds: Array.isArray(opts.droppedStepIds) ? [...opts.droppedStepIds] : [],
      smartSource: opts.smartSource || null,
      summary: typeof opts.summary === 'string' ? opts.summary : '',
      narrationAudioPath: opts.narrationAudioPath || null
    };
  }

  function createStepObject(opts = {}) {
    return {
      id: opts.id || `step-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      index: Number.isFinite(opts.index) ? opts.index : 1,
      timestampMs: Number.isFinite(opts.timestampMs) ? opts.timestampMs : 0,
      type: opts.type || 'click',
      button: opts.button !== undefined ? opts.button : 'left',
      screenshotPath: opts.screenshotPath !== undefined ? opts.screenshotPath : null,
      imagePath: opts.imagePath !== undefined ? opts.imagePath : null,
      clickX: Number.isFinite(opts.clickX) ? opts.clickX : null,
      clickY: Number.isFinite(opts.clickY) ? opts.clickY : null,
      displayBounds: opts.displayBounds || null,
      cropRect: opts.cropRect || null,
      appName: String(opts.appName || ''),
      windowTitle: String(opts.windowTitle || ''),
      elementLabel: opts.elementLabel !== null && opts.elementLabel !== undefined && opts.elementLabel !== '' ? String(opts.elementLabel) : null,
      rawTitle: String(opts.rawTitle || ''),
      title: String(opts.title || opts.rawTitle || ''),
      description: String(opts.description || ''),
      ...(opts.narrationText !== undefined ? { narrationText: String(opts.narrationText) } : {}),
      redacted: Boolean(opts.redacted),
      redactionRegions: Array.isArray(opts.redactionRegions) ? opts.redactionRegions.map((r) => ({ ...r })) : [],
      sourceStepId: opts.sourceStepId !== undefined ? opts.sourceStepId : null
    };
  }

  const exported = {
    slugifyTitle,
    sanitizeFilenamePart,
    createGuideObject,
    createStepObject
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (global) {
    global.QuickCastGuideTypes = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
