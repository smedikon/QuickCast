'use strict';

/**
 * Standalone screenshot and live CDP inspection harness.
 * Keeps dev-only DOM demo sanitization & capturePage logic out of production src/main/main.js.
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const mainApp = require('../src/main/main.js');

const outDir = process.env.QUICKCAST_SCREENSHOT_DIR
  ? path.resolve(process.env.QUICKCAST_SCREENSHOT_DIR)
  : path.resolve(__dirname, '../docs/screenshots');

app.whenReady().then(async () => {
  await new Promise((r) => setTimeout(r, 250));
  const mainWin = mainApp.getMainWindow();
  if (!mainWin || mainWin.isDestroyed()) {
    console.error('Main window unavailable for screenshot capture.');
    mainApp.setQuitting(true);
    app.quit();
    return;
  }

  const runCapture = async () => {
    try {
      fs.mkdirSync(outDir, { recursive: true });
      await new Promise((r) => setTimeout(r, 1200));

      // Sanitize machine-specific paths and device names for clean public screenshots
      await mainWin.webContents.executeJavaScript(`
        (() => {
          const welcomeFolder = document.getElementById('welcomeFolderPath');
          if (welcomeFolder) welcomeFolder.textContent = 'C:\\\\Users\\\\Alex\\\\Videos\\\\QuickCast';
          const settingsFolder = document.getElementById('settingsSaveFolder');
          if (settingsFolder) settingsFolder.value = 'C:\\\\Users\\\\Alex\\\\Videos\\\\QuickCast';

          const micSelect = document.getElementById('micSelect');
          if (micSelect) {
            micSelect.innerHTML = '';
            const opt = document.createElement('option');
            opt.value = 'default';
            opt.textContent = 'USB Studio Microphone';
            micSelect.appendChild(opt);
            micSelect.value = 'default';
          }

          const cameraSelect = document.getElementById('cameraSelect');
          if (cameraSelect) {
            cameraSelect.innerHTML = '';
            const opt = document.createElement('option');
            opt.value = 'default';
            opt.textContent = '1080p HD Webcam';
            cameraSelect.appendChild(opt);
            cameraSelect.value = 'default';
          }

          if (navigator.mediaDevices) {
            navigator.mediaDevices.addEventListener = () => {};
          }
        })();
      `);

      await new Promise((r) => setTimeout(r, 150));
      const idleImg = await mainWin.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'main-window-idle.png'), idleImg.toPNG());

      // Switch deck into active recording preview + open floating control bar
      await mainWin.webContents.executeJavaScript(`
        (() => {
          const micSelect = document.getElementById('micSelect');
          if (micSelect) {
            micSelect.innerHTML = '';
            const opt = document.createElement('option');
            opt.value = 'default';
            opt.textContent = 'USB Studio Microphone';
            micSelect.appendChild(opt);
            micSelect.value = 'default';
          }
          const cameraSelect = document.getElementById('cameraSelect');
          if (cameraSelect) {
            cameraSelect.innerHTML = '';
            const opt = document.createElement('option');
            opt.value = 'default';
            opt.textContent = '1080p HD Webcam';
            cameraSelect.appendChild(opt);
            cameraSelect.value = 'default';
          }
          const btn = document.getElementById('btnHeroRecord');
          const dot = document.getElementById('heroRecordDot');
          const lbl = document.getElementById('heroRecordLabel');
          const gate = document.getElementById('tallyGate');
          const badge = document.getElementById('deckStateBadge');
          const tc = document.getElementById('deckTimecode');
          if (btn) btn.classList.add('is-recording');
          if (dot) dot.classList.add('is-recording');
          if (lbl) lbl.textContent = 'Stop recording (00:14)';
          if (gate) gate.classList.add('is-recording');
          if (badge) badge.textContent = 'Recording';
          if (tc) tc.textContent = '00:14';
          const meter = document.getElementById('micMeterFill');
          if (meter) meter.style.setProperty('--fill-scale', '0.62');
        })();
      `);

      const bar = mainApp.createControlBarWindow();
      if (bar) {
        await new Promise((r) => {
          if (bar.webContents.isLoading()) bar.webContents.once('did-finish-load', r);
          else r();
        });
        bar.webContents.send('control:state-update', {
          isRecording: true,
          paused: false,
          elapsedSec: 14,
          micMuted: false,
          micAvailable: true,
          cameraVisible: true,
          cameraAvailable: true,
        });
      }

      await new Promise((r) => setTimeout(r, 450));
      const recImg = await mainWin.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, 'main-window-recording.png'), recImg.toPNG());
      if (bar && !bar.isDestroyed()) {
        const barImg = await bar.webContents.capturePage();
        fs.writeFileSync(path.join(outDir, 'control-bar-recording.png'), barImg.toPNG());
      }

      console.log('Captured sanitized screenshots to', outDir);
      if (process.env.QUICKCAST_KEEP_OPEN_FOR_CDP !== '1') {
        mainApp.setQuitting(true);
        app.quit();
      }
    } catch (err) {
      console.error('Screenshot capture failed:', err);
      if (process.env.QUICKCAST_KEEP_OPEN_FOR_CDP !== '1') {
        mainApp.setQuitting(true);
        app.quit();
      }
    }
  };

  if (mainWin.webContents.isLoading()) {
    mainWin.webContents.once('did-finish-load', runCapture);
  } else {
    runCapture();
  }
});
