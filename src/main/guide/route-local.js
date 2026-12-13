'use strict';

const fs = require('fs');
const path = require('path');
const { SmartStepsProvider } = require('./smart-provider');
const { decodePngRgba, computeImageDiffRatio } = require('./image-ops');
const { resolveContainedPath } = require('./guide-store');

const QUICKCAST_WINDOW_TITLES = new Set([
  'quickcast',
  'quickcast camera',
  'quickcast controls',
  'quickcast countdown',
  'quickcast capture outline',
  'quickcast: local screen recorder'
]);

const PASSWORD_CUE_RE = /\b(password|passcode|pin|secret|token|api[\s_-]?key)\b/i;

function isQuickCastStep(step) {
  if (!step) return true;
  const app = String(step.appName || '').trim().toLowerCase();
  const win = String(step.windowTitle || '').trim().toLowerCase();
  if (app === 'quickcast') return true;
  if (QUICKCAST_WINDOW_TITLES.has(win)) return true;
  return false;
}

function detectPasswordStep(step) {
  if (!step) return false;
  if (step.redacted) return true;
  const label = String(step.elementLabel || '');
  const win = String(step.windowTitle || '');
  return PASSWORD_CUE_RE.test(label) || PASSWORD_CUE_RE.test(win);
}

function generateRawTitle(step) {
  if (!step) return 'Step';
  if (step.type === 'manual') return step.title || 'Manual step';
  const app = String(step.appName || '').trim();
  const win = String(step.windowTitle || '').trim();
  const target = app || win || 'application';
  const label = step.elementLabel ? String(step.elementLabel).trim() : '';

  if (detectPasswordStep(step)) {
    return `Enter password in ${target}`;
  }
  const verb = step.type === 'doubleClick'
    ? 'Double-click'
    : step.button === 'right'
      ? 'Right-click'
      : 'Click';

  if (label) {
    return `${verb} "${label}" in ${target}`;
  }
  if (win && app && win !== app) {
    return `${verb} in ${app} (${win.slice(0, 60)})`;
  }
  return `${verb} in ${win || target}`;
}

function generateStepDescription(step, isDoubleClick) {
  const app = String(step.appName || '').trim() || String(step.windowTitle || '').trim() || 'the active window';
  const label = step.elementLabel ? String(step.elementLabel).trim() : '';
  if (detectPasswordStep(step)) {
    return `Enter your credentials in the protected field in ${app}.`;
  }
  const action = isDoubleClick
    ? 'Double-click'
    : step.button === 'right'
      ? 'Right-click'
      : 'Click';
  if (label) {
    return `${action} "${label}" in ${app}.`;
  }
  return `${action} the highlighted area in ${app}.`;
}

function loadStepImageSafe(step, guideDir) {
  if (!guideDir) return null;
  const rel = step.screenshotPath || step.imagePath;
  if (!rel) return null;
  try {
    const abs = resolveContainedPath(guideDir, rel);
    if (!fs.existsSync(abs)) return null;
    return decodePngRgba(fs.readFileSync(abs));
  } catch {
    return null;
  }
}

function contextChanged(prev, curr) {
  if (!prev || !curr) return true;
  if (String(prev.appName || '') !== String(curr.appName || '')) return true;
  if (String(prev.windowTitle || '') !== String(curr.windowTitle || '')) return true;
  if (curr.elementLabel && String(prev.elementLabel || '') !== String(curr.elementLabel)) return true;
  return false;
}

class LocalSmartStepsProvider extends SmartStepsProvider {
  constructor(opts = {}) {
    super('local-heuristics', 'local');
    this.duplicateThreshold = Number.isFinite(opts.duplicateThreshold) ? opts.duplicateThreshold : 0.025;
  }

  async process(guide, opts = {}) {
    const rawSteps = Array.isArray(guide && guide.rawSteps) ? guide.rawSteps : [];
    const guideDir = opts.guideDir || null;
    const threshold = Number.isFinite(opts.duplicateThreshold) ? opts.duplicateThreshold : this.duplicateThreshold;

    if (rawSteps.length === 0) {
      return { summary: guide.title || 'Empty guide.', kept: [], dropped: [] };
    }

    const droppedSet = new Set();
    const candidates = [];

    // Pass 1: drop QuickCast UI clicks
    for (const step of rawSteps) {
      if (isQuickCastStep(step)) {
        droppedSet.add(step.id);
      } else {
        candidates.push({ ...step, redacted: detectPasswordStep(step) });
      }
    }

    // Pass 2: double-click collapse (<= 400ms, <= 10px) & rapid-repeat merge (<= 600ms, <= 12px)
    const afterTemporal = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const curr = candidates[i];
      const next = candidates[i + 1];
      if (
        next &&
        curr.appName === next.appName &&
        curr.windowTitle === next.windowTitle &&
        curr.clickX !== null &&
        next.clickX !== null
      ) {
        const dt = Math.abs((next.timestampMs || 0) - (curr.timestampMs || 0));
        const dist = Math.hypot((next.clickX || 0) - (curr.clickX || 0), (next.clickY || 0) - (curr.clickY || 0));
        if (dt <= 400 && dist <= 10 && curr.button === 'left' && next.button === 'left') {
          // Collapse to second click as doubleClick
          droppedSet.add(curr.id);
          afterTemporal.push({ ...next, type: 'doubleClick' });
          i += 1;
          continue;
        }
        if (dt <= 600 && dist <= 12) {
          // Rapid repeat merge: keep first, drop second
          droppedSet.add(next.id);
          afterTemporal.push(curr);
          i += 1;
          continue;
        }
      }
      afterTemporal.push(curr);
    }

    // Pass 3: drop near-duplicate consecutive screenshots when context is unchanged
    const finalKept = [];
    let lastDecoded = null;
    let lastKeptStep = null;

    for (const step of afterTemporal) {
      const decoded = loadStepImageSafe(step, guideDir);
      if (lastKeptStep && lastDecoded && decoded && !contextChanged(lastKeptStep, step)) {
        const diff = computeImageDiffRatio(lastDecoded, decoded);
        if (diff < threshold) {
          droppedSet.add(step.id);
          continue;
        }
      }
      finalKept.push(step);
      lastKeptStep = step;
      if (decoded) lastDecoded = decoded;
    }

    // Fallback: if every candidate was dropped, keep the first non-QuickCast step (or first raw step)
    if (finalKept.length === 0) {
      const fallback = candidates[0] || rawSteps[0];
      droppedSet.delete(fallback.id);
      finalKept.push(fallback);
    }

    const kept = finalKept.map((s) => {
      const isDouble = s.type === 'doubleClick';
      const rawTitle = generateRawTitle(s);
      return {
        stepId: s.id,
        ...(isDouble ? { stepType: 'doubleClick' } : {}),
        title: rawTitle.slice(0, 140),
        description: generateStepDescription(s, isDouble).slice(0, 600)
      };
    });

    const apps = Array.from(new Set(finalKept.map((s) => s.appName).filter(Boolean)));
    const appText = apps.length > 0 ? ` in ${apps.slice(0, 3).join(', ')}` : '';
    const summary = `${kept.length}-step workflow captured${appText}.`;

    return {
      summary,
      kept,
      dropped: rawSteps.filter((s) => droppedSet.has(s.id)).map((s) => s.id)
    };
  }
}

module.exports = {
  LocalSmartStepsProvider,
  isQuickCastStep,
  detectPasswordStep,
  generateRawTitle
};
