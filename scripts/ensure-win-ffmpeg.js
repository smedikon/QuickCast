'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const ffmpegStaticDir = path.join(rootDir, 'node_modules', 'ffmpeg-static');
const winFfmpegPath = path.join(ffmpegStaticDir, 'ffmpeg.exe');
const installScript = path.join(ffmpegStaticDir, 'install.js');

function isValidWinPe(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 20 * 1024 * 1024) {
      return false;
    }
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(2);
    fs.readSync(fd, buf, 0, 2, 0);
    fs.closeSync(fd);
    return buf[0] === 0x4d && buf[1] === 0x5a; // "MZ"
  } catch {
    return false;
  }
}

if (!fs.existsSync(installScript)) {
  console.error('ffmpeg-static is not installed yet. Run "npm install" first.');
  process.exit(1);
}

if (isValidWinPe(winFfmpegPath)) {
  const sizeMb = (fs.statSync(winFfmpegPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Windows ffmpeg.exe already present (${sizeMb} MB): ${winFfmpegPath}`);
  process.exit(0);
}

console.log('Downloading Windows x64 ffmpeg.exe via ffmpeg-static...');
const res = spawnSync(process.execPath, [installScript], {
  cwd: ffmpegStaticDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    npm_config_platform: 'win32',
    npm_config_arch: 'x64',
  },
});

if (res.status !== 0) {
  console.error(`ffmpeg-static install.js exited with code ${res.status}`);
  process.exit(res.status || 1);
}

if (!isValidWinPe(winFfmpegPath)) {
  console.error(`Downloaded file is missing or not a valid Windows PE executable: ${winFfmpegPath}`);
  process.exit(1);
}

const sizeMb = (fs.statSync(winFfmpegPath).size / (1024 * 1024)).toFixed(2);
console.log(`Verified Windows x64 ffmpeg.exe (${sizeMb} MB): ${winFfmpegPath}`);
