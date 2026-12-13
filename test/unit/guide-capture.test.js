'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const EventEmitter = require('node:events');

const { GuideStore } = require('../../src/main/guide/guide-store');
const { GuideCaptureSession, rerenderStepImage } = require('../../src/main/guide/capture-session');
const { CaptureSource } = require('../../src/main/guide/capture-source');
const { NullTranscriptionProvider } = require('../../src/main/guide/transcription-provider');
const { decodePngRgba } = require('../../src/main/guide/image-ops');
const { exportGuideHtml, exportGuidePdf } = require('../../src/main/guide/exporters');

class MockCaptureSource extends CaptureSource {
  constructor() {
    super('mock');
    this.emitter = new EventEmitter();
    this.started = false;
  }

  start(onEvent) {
    this.started = true;
    this.emitter.on('event', onEvent);
  }

  emitClick(ev) {
    this.emitter.emit('event', { type: 'click', button: 0, ts: Date.now(), ...ev });
  }

  stop() {
    this.started = false;
    this.emitter.removeAllListeners('event');
  }
}

function makePatternRgba(width, height, seed = 10) {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const checker = ((Math.floor(x / 8) + Math.floor(y / 8)) % 2) === 0;
      data[idx] = checker ? 230 : seed;
      data[idx + 1] = checker ? 230 : seed + 20;
      data[idx + 2] = checker ? 230 : seed + 40;
      data[idx + 3] = 255;
    }
  }
  return { width, height, data };
}

test('GuideCaptureSession integration: self-click exclusion, pause/resume, password blur, Route A, and exports', async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-cap-ud-'));
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-cap-out-'));
  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error('No network allowed');
  };

  try {
    const store = new GuideStore(userDataDir);
    const source = new MockCaptureSource();
    const transcription = new NullTranscriptionProvider();
    assert.equal(await transcription.transcribe('/tmp/none.webm'), null);

    let frameSeq = 0;
    const contextMap = new Map([
      ['100,100', { appName: 'QuickCast', windowTitle: 'QuickCast', ownerPid: process.pid, elementLabel: 'Stop', isPasswordField: false, fieldBounds: null }],
      ['50,50', { appName: 'Google Chrome', windowTitle: 'Google Chrome', ownerPid: 9999, elementLabel: 'Background', isPasswordField: false, fieldBounds: null }],
      ['300,200', { appName: 'Google Chrome', windowTitle: 'Portal', ownerPid: 9999, elementLabel: 'Settings', isPasswordField: false, fieldBounds: null }],
      ['400,300', { appName: 'Google Chrome', windowTitle: 'Paused Click', ownerPid: 9999, elementLabel: 'Ignored', isPasswordField: false, fieldBounds: null }],
      ['500,350', { appName: 'Google Chrome', windowTitle: 'Sign In', ownerPid: 9999, elementLabel: 'Password', isPasswordField: true, fieldBounds: { x: 420, y: 330, width: 160, height: 40 } }]
    ]);

    const session = new GuideCaptureSession({
      guideStore: store,
      captureSource: source,
      getClickContext: async (x, y) => contextMap.get(`${x},${y}`) || { appName: 'Chrome', windowTitle: 'Tab', ownerPid: 9999, elementLabel: null, isPasswordField: false, fieldBounds: null },
      getDisplayForPoint: () => ({ id: '1', bounds: { x: 0, y: 0, width: 1280, height: 800 }, scaleFactor: 1 }),
      captureDisplayRgba: async () => {
        frameSeq += 1;
        return makePatternRgba(1280, 800, frameSeq * 35);
      },
      getOverlayBounds: () => [{ x: 20, y: 20, width: 80, height: 80 }], // (50,50) hits overlay!
      ownPid: process.pid
    });

    const started = session.start({ title: 'Portal Guide', caseId: 'TKT-9' });
    assert.ok(started.id);
    assert.equal(source.started, true);

    // 1. Click on QuickCast process -> excluded
    source.emitClick({ x: 100, y: 100, ts: 1000 });
    // 2. Click on always-on-top overlay bounds -> excluded
    source.emitClick({ x: 50, y: 50, ts: 1500 });
    // 3. Valid click -> captured
    source.emitClick({ x: 300, y: 200, ts: 2500 });
    // 4. Pause -> click ignored
    session.pause();
    source.emitClick({ x: 400, y: 300, ts: 3500 });
    // 5. Resume -> password field click captured & auto-blurred
    session.resume();
    source.emitClick({ x: 500, y: 350, ts: 5000 });

    const finished = await session.stop({ duplicateThreshold: 0.025 });
    assert.equal(source.started, false);
    assert.equal(finished.rawSteps.length, 2);
    assert.equal(finished.smartSteps.length, 2);
    assert.equal(finished.smartSource.route, 'local');
    assert.equal(finished.rawSteps[1].redacted, true);
    assert.equal(finished.rawSteps[1].elementLabel, '[REDACTED]');
    assert.ok(finished.rawSteps[1].redactionRegions.length >= 1);

    // Verify files exist on disk and are valid PNGs
    for (const s of finished.rawSteps) {
      const fullPath = store.resolveAssetPath(finished.id, s.screenshotPath);
      const cropPath = store.resolveAssetPath(finished.id, s.imagePath);
      assert.ok(fs.existsSync(fullPath));
      assert.ok(fs.existsSync(cropPath));
      const decoded = decodePngRgba(fs.readFileSync(cropPath));
      assert.equal(decoded.width, 960);
      assert.equal(decoded.height, 640);
    }

    // Re-render step with manual blur -> non-destructive
    const guideDir = store.getGuideDir(finished.id);
    const updatedStep = rerenderStepImage(guideDir, {
      ...finished.smartSteps[0],
      redacted: true,
      redactionRegions: [{ id: 'b1', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }]
    });
    assert.equal(updatedStep.redacted, true);

    // Export HTML & PDF
    const htmlPath = path.join(outDir, 'guide.html');
    exportGuideHtml(finished, guideDir, htmlPath);
    assert.ok(fs.readFileSync(htmlPath, 'utf8').includes('Portal Guide'));

    const pdfPath = path.join(outDir, 'guide.pdf');
    await exportGuidePdf(finished, guideDir, pdfPath, async () => Buffer.from('%PDF-1.4\n%%EOF'));
    assert.ok(fs.statSync(pdfPath).size > 0);
    assert.equal(fetchCalled, false);

    // Concurrent stop() is idempotent
    source.start(() => {});
    session.start({ title: 'Idempotent' });
    const [r1, r2] = await Promise.all([session.stop(), session.stop()]);
    assert.equal(r1.id, r2.id);
  } finally {
    globalThis.fetch = origFetch;
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(outDir, { recursive: true, force: true });
  }
});
