'use strict';

const fs = require('fs');
const path = require('path');
const { entitlements } = (() => {
  try {
    return { entitlements: require('./entitlements') };
  } catch {
    return { entitlements: { canUseGuideMode: () => true } };
  }
})();
const {
  encodePngRgba,
  decodePngRgba,
  computeCropRect,
  cropRgba,
  drawClickRing,
  applyBlurRegions
} = require('./image-ops');
const { LocalSmartStepsProvider, generateRawTitle, detectPasswordStep } = require('./route-local');
const { validateSmartResult, applySmartResultToGuide } = require('./smart-schema');
const { resolveContainedPath } = require('./guide-store');
const { createStepObject } = require('../../shared/guide-types');

function isPointInRect(x, y, rect) {
  if (!rect) return false;
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function buildNormalizedFieldBlur(fieldBounds, clickX, clickY, displayBounds, cropRect) {
  const cw = Math.max(1, cropRect.width);
  const ch = Math.max(1, cropRect.height);
  if (fieldBounds && fieldBounds.width > 1 && fieldBounds.height > 1) {
    const relX = fieldBounds.x - displayBounds.x - cropRect.x;
    const relY = fieldBounds.y - displayBounds.y - cropRect.y;
    const nx = Math.max(0, Math.min(1, relX / cw));
    const ny = Math.max(0, Math.min(1, relY / ch));
    const nw = Math.max(0.03, Math.min(1 - nx, fieldBounds.width / cw));
    const nh = Math.max(0.02, Math.min(1 - ny, fieldBounds.height / ch));
    return { id: `auto-blur-${Date.now()}`, x: Number(nx.toFixed(4)), y: Number(ny.toFixed(4)), w: Number(nw.toFixed(4)), h: Number(nh.toFixed(4)) };
  }
  const boxW = Math.min(220, cw);
  const boxH = Math.min(44, ch);
  const localX = clickX - displayBounds.x - cropRect.x;
  const localY = clickY - displayBounds.y - cropRect.y;
  const nx = Math.max(0, Math.min(1 - boxW / cw, (localX - boxW / 2) / cw));
  const ny = Math.max(0, Math.min(1 - boxH / ch, (localY - boxH / 2) / ch));
  return {
    id: `auto-blur-${Date.now()}`,
    x: Number(nx.toFixed(4)),
    y: Number(ny.toFixed(4)),
    w: Number((boxW / cw).toFixed(4)),
    h: Number((boxH / ch).toFixed(4))
  };
}

function mapCropBlurToFull(blurBox, cropRect, displayBounds) {
  const dw = Math.max(1, displayBounds.width);
  const dh = Math.max(1, displayBounds.height);
  return {
    id: blurBox.id,
    x: (cropRect.x + blurBox.x * cropRect.width) / dw,
    y: (cropRect.y + blurBox.y * cropRect.height) / dh,
    w: (blurBox.w * cropRect.width) / dw,
    h: (blurBox.h * cropRect.height) / dh
  };
}

function rerenderStepImage(guideDir, step) {
  if (!guideDir || !step || !step.screenshotPath || !step.imagePath) return step;
  const fullPath = resolveContainedPath(guideDir, step.screenshotPath);
  const cropPath = resolveContainedPath(guideDir, step.imagePath);
  if (!fs.existsSync(fullPath)) return step;

  const fullImg = decodePngRgba(fs.readFileSync(fullPath));
  const db = step.displayBounds || { x: 0, y: 0, width: fullImg.width, height: fullImg.height };
  const cropRect = step.cropRect || { x: 0, y: 0, width: db.width, height: db.height };
  const scaleX = fullImg.width / Math.max(1, db.width);
  const scaleY = fullImg.height / Math.max(1, db.height);

  const pxCropRect = {
    x: Math.round(cropRect.x * scaleX),
    y: Math.round(cropRect.y * scaleY),
    width: Math.max(1, Math.round(cropRect.width * scaleX)),
    height: Math.max(1, Math.round(cropRect.height * scaleY))
  };

  const cropped = cropRgba(fullImg, pxCropRect);
  const regions = Array.isArray(step.redactionRegions) ? step.redactionRegions : [];
  if (regions.length > 0) {
    applyBlurRegions(cropped, regions, Math.max(8, Math.round(10 * scaleX)));
  }

  if (Number.isFinite(step.clickX) && Number.isFinite(step.clickY)) {
    const cx = (step.clickX - db.x - cropRect.x) * scaleX;
    const cy = (step.clickY - db.y - cropRect.y) * scaleY;
    drawClickRing(cropped, cx, cy, scaleX);
  }

  fs.writeFileSync(cropPath, encodePngRgba(cropped));
  return {
    ...step,
    redacted: Boolean(step.redacted || regions.length > 0)
  };
}

class GuideCaptureSession {
  constructor({
    guideStore,
    captureSource,
    getClickContext,
    getDisplayForPoint,
    captureDisplayRgba,
    getOverlayBounds = () => [],
    ownPid = process.pid,
    onStateChange = () => {},
    onWarning = () => {}
  }) {
    this.guideStore = guideStore;
    this.captureSource = captureSource;
    this.getClickContext = getClickContext;
    this.getDisplayForPoint = getDisplayForPoint;
    this.captureDisplayRgba = captureDisplayRgba;
    this.getOverlayBounds = getOverlayBounds;
    this.ownPid = ownPid;
    this.onStateChange = onStateChange;
    this.onWarning = onWarning;

    this.state = 'idle'; // idle | capturing | paused | stopping
    this.guide = null;
    this.startedAtMs = 0;
    this.elapsedMs = 0;
    this.lastResumeAtMs = 0;
    this.timer = null;
    this.queue = Promise.resolve();
    this.stepCounter = 0;
  }

  getElapsedSec() {
    if (this.state === 'capturing' && this.lastResumeAtMs > 0) {
      return Math.floor((this.elapsedMs + (Date.now() - this.lastResumeAtMs)) / 1000);
    }
    return Math.floor(this.elapsedMs / 1000);
  }

  getStatePayload() {
    return {
      mode: 'guide',
      status: this.state === 'paused' ? 'paused' : this.state === 'capturing' ? 'recording' : 'idle',
      guideId: this.guide ? this.guide.id : null,
      elapsedSec: this.getElapsedSec(),
      clickCount: this.guide ? this.guide.rawSteps.length : 0
    };
  }

  start({ title = 'New Guide', caseId = '' } = {}) {
    if (!entitlements.canUseGuideMode()) {
      throw new Error('Guide Mode is unavailable.');
    }
    if (this.state !== 'idle') {
      throw new Error('A Guide capture session is already active.');
    }
    this.guide = this.guideStore.createGuide({ title, caseId });
    this.stepCounter = 0;
    this.startedAtMs = Date.now();
    this.elapsedMs = 0;
    this.lastResumeAtMs = this.startedAtMs;
    this.state = 'capturing';
    this.queue = Promise.resolve();

    this.captureSource.start((ev) => this._onCaptureEvent(ev));
    this.timer = setInterval(() => {
      if (this.state === 'capturing') {
        this.onStateChange(this.getStatePayload());
      }
    }, 500);
    this.onStateChange(this.getStatePayload());
    return this.guide;
  }

  pause() {
    if (this.state !== 'capturing') return;
    this.elapsedMs += Date.now() - this.lastResumeAtMs;
    this.state = 'paused';
    this.onStateChange(this.getStatePayload());
  }

  resume() {
    if (this.state !== 'paused') return;
    this.lastResumeAtMs = Date.now();
    this.state = 'capturing';
    this.onStateChange(this.getStatePayload());
  }

  togglePause() {
    if (this.state === 'capturing') this.pause();
    else if (this.state === 'paused') this.resume();
  }

  _onCaptureEvent(ev) {
    if (this.state !== 'capturing' || !ev || ev.type !== 'click') return;
    const x = Number(ev.x) || 0;
    const y = Number(ev.y) || 0;

    // 1. Immediate always-on-top overlay bounds self-click exclusion
    const overlays = this.getOverlayBounds() || [];
    if (overlays.some((rect) => isPointInRect(x, y, rect))) {
      return;
    }

    const disp = this.getDisplayForPoint(x, y) || {
      id: 'primary',
      bounds: { x: 0, y: 0, width: 1280, height: 800 },
      scaleFactor: 1
    };

    // 2. Capture frame & context immediately in parallel
    const framePromise = Promise.resolve()
      .then(() => this.captureDisplayRgba(disp))
      .catch(() => null);
    const contextPromise = Promise.resolve()
      .then(() => this.getClickContext(x, y))
      .catch(() => ({ appName: '', windowTitle: '', ownerPid: null, elementLabel: null, isPasswordField: false, fieldBounds: null }));

    const clickTs = Number.isFinite(ev.ts) ? ev.ts : Date.now();
    const button = ev.button === 2 || ev.button === 'right' ? 'right' : ev.button === 1 || ev.button === 'middle' ? 'middle' : 'left';

    // 3. Serialize step persistence through per-session queue
    this.queue = this.queue.then(async () => {
      if (!this.guide) return;
      const [rgbaImg, ctx] = await Promise.all([framePromise, contextPromise]);
      if (ctx && (ctx.ownerPid === this.ownPid || String(ctx.appName || '').toLowerCase() === 'quickcast')) {
        return;
      }
      if (!rgbaImg || !rgbaImg.data) {
        this.onWarning('Screen capture returned an empty frame for a click.');
        return;
      }

      this.stepCounter += 1;
      const numStr = String(this.stepCounter).padStart(3, '0');
      const stepId = `step-${numStr}`;
      const fullRel = `assets/${stepId}-full.png`;
      const cropRel = `assets/${stepId}.png`;
      const db = disp.bounds || { x: 0, y: 0, width: rgbaImg.width, height: rgbaImg.height };
      const cropRect = computeCropRect(x, y, db, 960, 640);
      const scaleX = rgbaImg.width / Math.max(1, db.width);
      const scaleY = rgbaImg.height / Math.max(1, db.height);

      const tempStep = {
        id: stepId,
        appName: (ctx && ctx.appName) || '',
        windowTitle: (ctx && ctx.windowTitle) || '',
        elementLabel: ctx && ctx.elementLabel ? ctx.elementLabel : null,
        button,
        redacted: Boolean(ctx && ctx.isPasswordField)
      };
      const isPassword = Boolean((ctx && ctx.isPasswordField) || detectPasswordStep(tempStep));
      const redactionRegions = [];

      if (isPassword) {
        const cropBlur = buildNormalizedFieldBlur(ctx && ctx.fieldBounds, x, y, db, cropRect);
        redactionRegions.push(cropBlur);
        const fullBlur = mapCropBlurToFull(cropBlur, cropRect, db);
        applyBlurRegions(rgbaImg, [fullBlur], Math.max(8, Math.round(10 * scaleX)));
      }

      try {
        const fullAbs = this.guideStore.resolveAssetPath(this.guide.id, fullRel);
        fs.writeFileSync(fullAbs, encodePngRgba(rgbaImg));

        const pxCrop = {
          x: Math.round(cropRect.x * scaleX),
          y: Math.round(cropRect.y * scaleY),
          width: Math.max(1, Math.round(cropRect.width * scaleX)),
          height: Math.max(1, Math.round(cropRect.height * scaleY))
        };
        const cropped = cropRgba(rgbaImg, pxCrop);
        const cx = (x - db.x - cropRect.x) * scaleX;
        const cy = (y - db.y - cropRect.y) * scaleY;
        drawClickRing(cropped, cx, cy, scaleX);

        const cropAbs = this.guideStore.resolveAssetPath(this.guide.id, cropRel);
        fs.writeFileSync(cropAbs, encodePngRgba(cropped));
      } catch (err) {
        this.onWarning(`Failed to save step screenshot: ${err.message}`);
        return;
      }

      const rawTitle = generateRawTitle(tempStep);
      const step = createStepObject({
        id: stepId,
        index: this.guide.rawSteps.length + 1,
        timestampMs: Math.max(0, clickTs - this.startedAtMs),
        type: 'click',
        button,
        screenshotPath: fullRel,
        imagePath: cropRel,
        clickX: x,
        clickY: y,
        displayBounds: { ...db, scaleFactor: disp.scaleFactor || 1 },
        cropRect,
        appName: tempStep.appName,
        windowTitle: tempStep.windowTitle,
        elementLabel: isPassword && tempStep.elementLabel ? '[REDACTED]' : tempStep.elementLabel,
        rawTitle,
        title: rawTitle,
        description: '',
        redacted: isPassword,
        redactionRegions,
        sourceStepId: null
      });

      const apps = new Set(this.guide.sourceApps || []);
      if (step.appName) apps.add(step.appName);
      this.guide = this.guideStore.updateGuide(this.guide.id, {
        sourceApp: this.guide.sourceApp || step.appName || '',
        sourceApps: Array.from(apps),
        rawSteps: [...this.guide.rawSteps, step]
      });
      this.onStateChange(this.getStatePayload());
    });
  }

  async stop({ duplicateThreshold = 0.025 } = {}) {
    if (this._stopPromise) return this._stopPromise;
    if (this.state === 'idle') return null;
    this._stopPromise = (async () => {
      if (this.state === 'capturing') {
        this.elapsedMs += Date.now() - this.lastResumeAtMs;
      }
      this.state = 'stopping';
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
      this.captureSource.stop();
      await this.queue;

      let finalGuide = this.guide;
      if (finalGuide && finalGuide.rawSteps.length > 0) {
        const localProvider = new LocalSmartStepsProvider({ duplicateThreshold });
        const guideDir = this.guideStore.getGuideDir(finalGuide.id);
        const res = await localProvider.process(finalGuide, { guideDir, duplicateThreshold });
        const validated = validateSmartResult(res, finalGuide.rawSteps);
        if (validated.ok) {
          finalGuide = applySmartResultToGuide(finalGuide, validated.data, {
            route: 'local',
            provider: 'local-heuristics',
            processedAt: new Date().toISOString()
          });
          finalGuide = this.guideStore.saveGuide(finalGuide);
        }
      }

      this.state = 'idle';
      this.guide = null;
      this.onStateChange(this.getStatePayload());
      return finalGuide;
    })();
    try {
      return await this._stopPromise;
    } finally {
      this._stopPromise = null;
    }
  }
}

module.exports = {
  GuideCaptureSession,
  rerenderStepImage,
  isPointInRect
};
