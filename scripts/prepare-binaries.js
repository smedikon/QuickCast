'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const https = require('https');
const { execFileSync, spawnSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const buildDir = path.join(rootDir, 'build');
const binDir = path.join(buildDir, 'bin');
const nativeMacDir = path.join(rootDir, 'native', 'macos');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    const request = (targetUrl, redirects = 0) => {
      if (redirects > 8) {
        return reject(new Error(`Too many redirects for ${url}`));
      }
      https
        .get(
          targetUrl,
          {
            headers: {
              'User-Agent': 'QuickCast-Builder/1.2'
            }
          },
          (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
              res.resume();
              return request(res.headers.location, redirects + 1);
            }
            if (res.statusCode !== 200) {
              res.resume();
              return reject(new Error(`HTTP ${res.statusCode} downloading ${targetUrl}`));
            }
            const out = fs.createWriteStream(destPath);
            res.pipe(out);
            out.on('finish', () => out.close(resolve));
            out.on('error', reject);
          }
        )
        .on('error', reject);
    };
    request(url);
  });
}

async function gunzipFile(gzPath, destPath) {
  await new Promise((resolve, reject) => {
    const inp = fs.createReadStream(gzPath);
    const out = fs.createWriteStream(destPath);
    const gunzip = zlib.createGunzip();
    inp.pipe(gunzip).pipe(out);
    out.on('finish', () => {
      fs.chmodSync(destPath, 0o755);
      resolve();
    });
    inp.on('error', reject);
    gunzip.on('error', reject);
    out.on('error', reject);
  });
}

function generateMacIcons() {
  ensureDir(buildDir);
  const icnsPath = path.join(buildDir, 'icon.icns');
  const iconsetDir = path.join(buildDir, 'icon.iconset');
  console.log('[prepare:mac] Generating QuickCast app icon & tray icons...');
  execFileSync('/usr/bin/swift', [path.join(nativeMacDir, 'generate-icons.swift'), buildDir], {
    stdio: 'inherit'
  });
  execFileSync('/usr/bin/iconutil', ['-c', 'icns', iconsetDir, '-o', icnsPath], {
    stdio: 'inherit'
  });
  console.log(`[prepare:mac] Created ${icnsPath}`);
}

function compileMacHelper() {
  const helperSrc = path.join(nativeMacDir, 'quickcast-mac-helper.swift');
  const targets = [
    { arch: 'x64', triple: 'x86_64-apple-macosx13.0' },
    { arch: 'arm64', triple: 'arm64-apple-macosx13.0' }
  ];

  for (const { arch, triple } of targets) {
    const outDir = path.join(binDir, arch);
    ensureDir(outDir);
    const outFile = path.join(outDir, 'quickcast-mac-helper');
    console.log(`[prepare:mac] Compiling quickcast-mac-helper (${triple})...`);
    execFileSync('/usr/bin/swiftc', ['-O', '-target', triple, helperSrc, '-o', outFile], {
      stdio: 'inherit'
    });
    try {
      execFileSync('/usr/bin/strip', ['-x', outFile], { stdio: 'ignore' });
    } catch {
      // strip is best-effort
    }
    fs.chmodSync(outFile, 0o755);
  }
}

function compileMacTccAddon() {
  const addonSrc = path.join(nativeMacDir, 'quickcast-tcc.m');
  const targets = [
    { arch: 'x64', triple: 'x86_64-apple-macosx13.0' },
    { arch: 'arm64', triple: 'arm64-apple-macosx13.0' }
  ];

  for (const { arch, triple } of targets) {
    const outDir = path.join(binDir, arch);
    ensureDir(outDir);
    const outFile = path.join(outDir, 'quickcast-tcc.node');
    console.log(`[prepare:mac] Compiling quickcast-tcc.node (${triple})...`);
    execFileSync(
      '/usr/bin/clang',
      [
        '-ObjC',
        '-fobjc-arc',
        '-O2',
        '-Wall',
        '-Wextra',
        '-shared',
        '-undefined',
        'dynamic_lookup',
        '-install_name',
        '@loader_path/quickcast-tcc.node',
        '-target',
        triple,
        '-framework',
        'Foundation',
        '-framework',
        'CoreGraphics',
        '-framework',
        'ScreenCaptureKit',
        addonSrc,
        '-o',
        outFile
      ],
      { stdio: 'inherit' }
    );
    fs.chmodSync(outFile, 0o755);
  }
}

async function prepareMacFFmpeg() {
  let releaseTag = 'b6.1.1';
  try {
    const ffPkg = require(path.join(rootDir, 'node_modules', 'ffmpeg-static', 'package.json'));
    if (ffPkg['ffmpeg-static'] && ffPkg['ffmpeg-static']['binary-release-tag']) {
      releaseTag = ffPkg['ffmpeg-static']['binary-release-tag'];
    }
  } catch {
    // Use default b6.1.1 if ffmpeg-static isn't installed yet
  }

  for (const arch of ['x64', 'arm64']) {
    const outDir = path.join(binDir, arch);
    ensureDir(outDir);
    const destBin = path.join(outDir, 'ffmpeg');
    if (fs.existsSync(destBin) && fs.statSync(destBin).size > 10_000_000) {
      fs.chmodSync(destBin, 0o755);
      console.log(`[prepare:mac] ffmpeg (${arch}) already cached.`);
      continue;
    }

    const hostStaticBin = path.join(rootDir, 'node_modules', 'ffmpeg-static', 'ffmpeg');
    if (arch === process.arch && fs.existsSync(hostStaticBin) && fs.statSync(hostStaticBin).size > 10_000_000) {
      fs.copyFileSync(hostStaticBin, destBin);
      fs.chmodSync(destBin, 0o755);
      console.log(`[prepare:mac] Copied host ffmpeg (${arch}) from ffmpeg-static.`);
      continue;
    }

    const gzName = `ffmpeg-darwin-${arch}.gz`;
    const url = `https://github.com/eugeneware/ffmpeg-static/releases/download/${releaseTag}/${gzName}`;
    const tmpGz = path.join(outDir, gzName);
    console.log(`[prepare:mac] Downloading ${url}...`);
    await downloadFile(url, tmpGz);
    await gunzipFile(tmpGz, destBin);
    fs.unlinkSync(tmpGz);
    console.log(`[prepare:mac] Prepared ffmpeg (${arch}) at ${destBin}`);
  }
}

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

function prepareWinFFmpeg() {
  const ffmpegStaticDir = path.join(rootDir, 'node_modules', 'ffmpeg-static');
  const winFfmpegPath = path.join(ffmpegStaticDir, 'ffmpeg.exe');
  const installScript = path.join(ffmpegStaticDir, 'install.js');

  if (!fs.existsSync(installScript)) {
    throw new Error('ffmpeg-static is not installed yet. Run "npm install" first.');
  }

  if (isValidWinPe(winFfmpegPath)) {
    const sizeMb = (fs.statSync(winFfmpegPath).size / (1024 * 1024)).toFixed(2);
    console.log(`[prepare:win] Windows ffmpeg.exe already present (${sizeMb} MB): ${winFfmpegPath}`);
    return;
  }

  console.log('[prepare:win] Downloading Windows x64 ffmpeg.exe via ffmpeg-static...');
  const res = spawnSync(process.execPath, [installScript], {
    cwd: ffmpegStaticDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      npm_config_platform: 'win32',
      npm_config_arch: 'x64'
    }
  });

  if (res.status !== 0) {
    throw new Error(`ffmpeg-static install.js exited with code ${res.status}`);
  }

  if (!isValidWinPe(winFfmpegPath)) {
    throw new Error(`Downloaded file is missing or not a valid Windows PE executable: ${winFfmpegPath}`);
  }

  const sizeMb = (fs.statSync(winFfmpegPath).size / (1024 * 1024)).toFixed(2);
  console.log(`[prepare:win] Verified Windows x64 ffmpeg.exe (${sizeMb} MB): ${winFfmpegPath}`);
}

async function main() {
  if (process.platform === 'darwin') {
    generateMacIcons();
    compileMacHelper();
    compileMacTccAddon();
    await prepareMacFFmpeg();
    return;
  }
  if (process.platform === 'win32') {
    prepareWinFFmpeg();
    return;
  }
  console.log(`[prepare:binaries] Skipping native binary preparation on ${process.platform}.`);
}

main().catch((err) => {
  console.error('[prepare:binaries] Failed:', err);
  process.exit(1);
});
