'use strict';

class CaptureSource {
  constructor(id = 'capture-source') {
    this.id = id;
  }

  start(_onEvent) {
    throw new Error('CaptureSource.start() must be implemented by subclass.');
  }

  stop() {
    throw new Error('CaptureSource.stop() must be implemented by subclass.');
  }
}

function normalizeButton(btn) {
  if (btn === 2 || btn === 'right') return 'right';
  if (btn === 1 || btn === 'middle' || btn === 'other') return 'middle';
  return 'left';
}

class NativeCaptureSource extends CaptureSource {
  constructor({ platform, systemPreferences, userDataDir, screen } = {}) {
    super('native');
    this.platform = platform;
    this.systemPreferences = systemPreferences;
    this.userDataDir = userDataDir;
    this.screen = screen;
    this.monitor = null;
  }

  start(onEvent) {
    this.stop();
    this.monitor = this.platform.startInputMonitor(
      {
        systemPreferences: this.systemPreferences,
        userDataDir: this.userDataDir,
        clickHighlight: true,
        keystrokeOverlay: false,
        dpiAware: true
      },
      (ev) => {
        if (!ev || ev.type !== 'click') return;
        let x = Number(ev.x) || 0;
        let y = Number(ev.y) || 0;
        if (process.platform === 'win32' && this.screen && typeof this.screen.screenToDipPoint === 'function') {
          try {
            const dip = this.screen.screenToDipPoint({ x: Math.round(x), y: Math.round(y) });
            x = dip.x;
            y = dip.y;
          } catch {
            // keep raw coordinates if screenToDipPoint unavailable
          }
        }
        onEvent({
          type: 'click',
          x,
          y,
          button: normalizeButton(ev.button),
          ts: Number.isFinite(ev.ts) ? ev.ts : Date.now()
        });
      }
    );
    return this.monitor;
  }

  stop() {
    if (this.monitor && typeof this.monitor.stop === 'function') {
      this.monitor.stop();
    }
    this.monitor = null;
  }
}

module.exports = {
  CaptureSource,
  NativeCaptureSource,
  normalizeButton
};
