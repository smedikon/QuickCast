const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const mainSrc = fs.readFileSync(
  path.resolve(__dirname, '..', '..', 'src', 'main', 'main.js'),
  'utf8'
);

test('lifecycle: destroyAuxiliaryWindows destroys all 5 auxiliary windows and nulls refs', () => {
  assert.match(mainSrc, /function destroyAuxiliaryWindows\(\)/);
  const fnMatch = mainSrc.match(/function destroyAuxiliaryWindows\(\)\s*\{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'destroyAuxiliaryWindows function body must exist');
  const body = fnMatch[0];
  for (const winName of [
    'bubbleWindow',
    'controlBarWindow',
    'countdownWindow',
    'regionSelectorWindow',
    'regionSelectorWindows',
    'captureOutlineWindows',
    'annotatorWindow'
  ]) {
    assert.ok(body.includes(winName), `destroyAuxiliaryWindows must handle ${winName}`);
  }
  for (const winName of [
    'bubbleWindow',
    'controlBarWindow',
    'countdownWindow',
    'regionSelectorWindow',
    'annotatorWindow'
  ]) {
    assert.match(body, new RegExp(`${winName}\\s*=\\s*null`), `destroyAuxiliaryWindows must null ${winName}`);
  }
  assert.ok(body.includes('captureOutlineWindows.clear()'));
  assert.ok(body.includes('regionSelectorWindows.clear()'));
  assert.ok(body.includes('stopOutlineWindowTracking()'));
});

test('lifecycle & hygiene: capture outline windows are capture-excluded, click-through, and filtered from getSources', () => {
  assert.match(mainSrc, /ensureOutlineWindowForDisplay[\s\S]*?applyCaptureExclusion\(win,\s*true\)/);
  assert.match(mainSrc, /ensureOutlineWindowForDisplay[\s\S]*?setIgnoreMouseEvents\(true\)/);
  assert.ok(mainSrc.includes('mergeNativeWindowsWithDesktopSources'), 'capture:getSources must filter own windows via mergeNativeWindowsWithDesktopSources');
  const geom = require(path.resolve(__dirname, '..', '..', 'src', 'shared', 'region-geometry.js'));
  assert.ok(geom.QUICKCAST_OWN_WINDOW_TITLES.has('quickcast capture outline'), 'own window title set must include quickcast capture outline');
  assert.ok(mainSrc.includes('outlineRefreshSeq'), 'syncOutlineFromState must guard async calls with outlineRefreshSeq');
  assert.match(mainSrc, /hideCaptureOutline[\s\S]*?pendingOutlinePayloads\.clear\(\)/);
  assert.match(mainSrc, /syncOutlineOnDisplayEvent[\s\S]*?syncOutlineFromState\(\)/);
});

test('lifecycle: mainWindow close prompts Stop & Quit vs Keep Running when recording or exporting', () => {
  assert.match(mainSrc, /mainWindow\.on\('close'/);
  assert.match(mainSrc, /dialog\.showMessageBoxSync/);
  assert.ok(mainSrc.includes('Stop & Quit'), 'close dialog must offer Stop & Quit');
  assert.ok(mainSrc.includes('Keep Running'), 'close dialog must offer Keep Running');
  assert.match(mainSrc, /lifecycleGuard\.getStatus\(\)\s*!==\s*'idle'\s*\|\|\s*(?:Boolean\()?activeExportController/);
});

test('lifecycle: mainWindow closed cleans up auxiliary windows, inputMonitor, and quits when not macOS tray', () => {
  const closedMatch = mainSrc.match(/mainWindow\.on\('closed',\s*\(\)\s*=>\s*\{[\s\S]*?\n\s*\}\);/);
  assert.ok(closedMatch, 'mainWindow.on("closed") handler must exist');
  const body = closedMatch[0];
  assert.ok(body.includes('destroyAuxiliaryWindows()'));
  assert.ok(body.includes('inputMonitor.stop()'));
  assert.match(body, /process\.platform\s*!==\s*'darwin'\s*\|\|\s*!store\s*\|\|\s*!store\.getSettings\(\)\.menuBarIcon/);
  assert.ok(body.includes('app.quit()'));
});

test('lifecycle: before-quit aborts controllers, kills FFmpeg processes, destroys tray and auxiliary windows', () => {
  const quitMatch = mainSrc.match(/app\.on\('before-quit',\s*\(\)\s*=>\s*\{[\s\S]*?\n\s*\}\);/);
  assert.ok(quitMatch, 'app.on("before-quit") handler must exist');
  const body = quitMatch[0];
  assert.match(body, /isQuitting\s*=\s*true/);
  assert.ok(body.includes('globalShortcut.unregisterAll()'));
  assert.ok(body.includes('inputMonitor.stop()'));
  assert.ok(body.includes('activeExportController.abort()'));
  assert.ok(body.includes('activeUpdateController.abort()'));
  assert.ok(body.includes('ffmpegService.killAllActiveProcesses()'));
  assert.ok(body.includes('tempSessionManager.closeAll()'));
  assert.ok(body.includes('tray.destroy()'));
  assert.ok(body.includes('destroyAuxiliaryWindows()'));
});

test('lifecycle: second-instance restores existing window or recreates mainWindow when !isQuitting', () => {
  const secMatch = mainSrc.match(/app\.on\('second-instance',\s*\(\)\s*=>\s*\{[\s\S]*?\n\s*\}\);/);
  assert.ok(secMatch, 'app.on("second-instance") handler must exist');
  const body = secMatch[0];
  assert.ok(body.includes('mainWindow.restore()'));
  assert.ok(body.includes('mainWindow.show()'));
  assert.ok(body.includes('mainWindow.focus()'));
  assert.match(body, /!isQuitting/);
  assert.ok(body.includes('createMainWindow()'));
});

test('ipc: openRegionSelector and capture:selectRegion accept optsOrDisplayId and forward initialRegion', () => {
  assert.match(mainSrc, /function openRegionSelector\(optsOrDisplayId\)/);
  assert.match(mainSrc, /initialRegion/);
  assert.match(mainSrc, /ipcMain\.handle\('capture:selectRegion',\s*\(_,\s*optsOrDisplayId\)\s*=>/);
});

test('ipc: editor:export and editor:exportGif forward payload.crop to ffmpegService', () => {
  const exportMatch = mainSrc.match(/ipcMain\.handle\('editor:export'[\s\S]*?ffmpegService\.exportEditedVideo\(\{[\s\S]*?\}\)/);
  assert.ok(exportMatch, 'editor:export must call exportEditedVideo');
  assert.match(exportMatch[0], /\bcrop\b/);

  const gifMatch = mainSrc.match(/ipcMain\.handle\('editor:exportGif'[\s\S]*?ffmpegService\.exportGif\(\{[\s\S]*?\}\)/);
  assert.ok(gifMatch, 'editor:exportGif must call exportGif');
  assert.match(gifMatch[0], /\bcrop\b/);
});
