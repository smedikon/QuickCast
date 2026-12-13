'use strict';

const fs = require('fs');
const path = require('path');
const { writeJsonAtomic } = require('../store');
const { createGuideObject, createStepObject, sanitizeFilenamePart } = require('../../shared/guide-types');

function reindexSteps(steps) {
  return (steps || []).map((s, idx) => ({ ...s, index: idx + 1 }));
}

function resolveContainedPath(baseDir, relPath) {
  const raw = String(relPath || '').trim();
  if (!raw || path.isAbsolute(raw) || raw.includes('..')) {
    throw new Error('Invalid asset path: path traversal is not allowed.');
  }
  const root = path.resolve(baseDir);
  const resolved = path.resolve(root, raw);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error('Invalid asset path: escapes guide directory.');
  }
  return resolved;
}

/**
 * Local-first storage for Guides under <userData>/guides/<guideId>/.
 * Keeps rawSteps immutable and smartSteps independently editable.
 */
class GuideStore {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.guidesRoot = path.join(userDataDir, 'guides');
    fs.mkdirSync(this.guidesRoot, { recursive: true });
  }

  getGuideDir(guideId) {
    const cleanId = String(guideId || '').trim();
    if (!cleanId || cleanId.includes('..') || cleanId.includes('/') || cleanId.includes('\\')) {
      throw new Error('Invalid guide ID.');
    }
    return path.join(this.guidesRoot, cleanId);
  }

  getAssetsDir(guideId) {
    return path.join(this.getGuideDir(guideId), 'assets');
  }

  resolveAssetPath(guideId, relPath) {
    return resolveContainedPath(this.getGuideDir(guideId), relPath);
  }

  createGuide(opts = {}) {
    const guide = createGuideObject(opts);
    const guideDir = this.getGuideDir(guide.id);
    fs.mkdirSync(path.join(guideDir, 'assets'), { recursive: true });
    writeJsonAtomic(path.join(guideDir, 'guide.json'), guide);
    return guide;
  }

  getGuide(guideId) {
    try {
      const jsonPath = path.join(this.getGuideDir(guideId), 'guide.json');
      if (!fs.existsSync(jsonPath)) return null;
      return JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    } catch {
      return null;
    }
  }

  saveGuide(guide) {
    if (!guide || !guide.id) throw new Error('Guide must have an id.');
    const guideDir = this.getGuideDir(guide.id);
    fs.mkdirSync(path.join(guideDir, 'assets'), { recursive: true });
    const next = {
      ...guide,
      updatedAt: new Date().toISOString()
    };
    writeJsonAtomic(path.join(guideDir, 'guide.json'), next);
    return next;
  }

  listGuides(query = '') {
    if (!fs.existsSync(this.guidesRoot)) return [];
    const q = String(query || '').trim().toLowerCase();
    const guides = [];
    for (const ent of fs.readdirSync(this.guidesRoot, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const g = this.getGuide(ent.name);
      if (!g) continue;
      if (q) {
        const hay = `${g.title || ''} ${g.caseId || ''} ${g.sourceApp || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      guides.push(g);
    }
    return guides.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
  }

  updateGuide(guideId, patch = {}) {
    const existing = this.getGuide(guideId);
    if (!existing) throw new Error('Guide not found.');
    const next = {
      ...existing,
      ...patch,
      id: existing.id,
      rawSteps: patch.rawSteps !== undefined ? patch.rawSteps : existing.rawSteps,
      updatedAt: new Date().toISOString()
    };
    if (patch.caseId !== undefined) {
      next.caseId = sanitizeFilenamePart(patch.caseId);
    }
    writeJsonAtomic(path.join(this.getGuideDir(guideId), 'guide.json'), next);
    return next;
  }

  renameGuide(guideId, newTitle) {
    const clean = String(newTitle || '').trim();
    if (!clean) throw new Error('Guide title cannot be empty.');
    return this.updateGuide(guideId, { title: clean });
  }

  duplicateGuide(guideId) {
    const existing = this.getGuide(guideId);
    if (!existing) throw new Error('Guide not found.');
    const copy = createGuideObject({
      ...existing,
      id: undefined,
      title: `${existing.title} (Copy)`,
      createdAt: undefined,
      updatedAt: undefined
    });
    const srcDir = this.getGuideDir(guideId);
    const dstDir = this.getGuideDir(copy.id);
    fs.mkdirSync(path.join(dstDir, 'assets'), { recursive: true });
    const srcAssets = path.join(srcDir, 'assets');
    if (fs.existsSync(srcAssets)) {
      fs.cpSync(srcAssets, path.join(dstDir, 'assets'), { recursive: true });
    }
    writeJsonAtomic(path.join(dstDir, 'guide.json'), copy);
    return copy;
  }

  deleteGuide(guideId) {
    const dir = this.getGuideDir(guideId);
    if (!fs.existsSync(dir)) return false;
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  }

  deleteSmartStep(guideId, stepId) {
    const guide = this.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const list = Array.isArray(guide.smartSteps) ? guide.smartSteps : guide.rawSteps.map((s) => ({ ...s, sourceStepId: s.id }));
    const removed = list.find((s) => s.id === stepId);
    const filtered = reindexSteps(list.filter((s) => s.id !== stepId));
    const dropped = new Set(guide.droppedStepIds || []);
    if (removed && (removed.sourceStepId || guide.rawSteps.some((r) => r.id === removed.id))) {
      dropped.add(removed.sourceStepId || removed.id);
    }
    return this.updateGuide(guideId, {
      smartSteps: filtered,
      droppedStepIds: Array.from(dropped)
    });
  }

  addManualStep(guideId, stepData = {}) {
    const guide = this.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const current = Array.isArray(guide.smartSteps)
      ? [...guide.smartSteps]
      : guide.rawSteps.map((s) => ({ ...s, sourceStepId: s.id }));
    const manual = createStepObject({
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      index: current.length + 1,
      timestampMs: current.length > 0 ? (current[current.length - 1].timestampMs || 0) + 1 : 0,
      type: 'manual',
      button: null,
      screenshotPath: null,
      imagePath: stepData.imagePath || null,
      appName: stepData.appName || guide.sourceApp || '',
      windowTitle: '',
      elementLabel: null,
      rawTitle: stepData.title || 'Manual step',
      title: stepData.title || 'Manual step',
      description: stepData.description || '',
      redacted: false,
      redactionRegions: [],
      sourceStepId: null
    });
    current.push(manual);
    return this.updateGuide(guideId, { smartSteps: reindexSteps(current) });
  }

  reorderSmartSteps(guideId, orderedIds) {
    const guide = this.getGuide(guideId);
    if (!guide) throw new Error('Guide not found.');
    const current = Array.isArray(guide.smartSteps)
      ? guide.smartSteps
      : guide.rawSteps.map((s) => ({ ...s, sourceStepId: s.id }));
    const byId = new Map(current.map((s) => [s.id, s]));
    const next = [];
    for (const id of orderedIds || []) {
      const item = byId.get(id);
      if (item) {
        next.push(item);
        byId.delete(id);
      }
    }
    for (const leftover of byId.values()) {
      next.push(leftover);
    }
    return this.updateGuide(guideId, { smartSteps: reindexSteps(next) });
  }

  listAssetFiles(guideId) {
    const dir = this.getAssetsDir(guideId);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => /\.(png|jpe?g|webp)$/i.test(f) && !f.endsWith('-full.png'))
      .sort()
      .map((f) => `assets/${f}`);
  }
}

module.exports = {
  GuideStore,
  reindexSteps,
  resolveContainedPath
};
