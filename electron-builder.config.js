const { execSync } = require('child_process');
const path = require('path');

const isMac = process.platform === 'darwin';

function findDeveloperIdIdentity() {
  if (!isMac) return null;
  try {
    const out = execSync('security find-identity -v -p codesigning', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const match = out.match(/"(Developer ID Application:[^"]+)"/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

const hasCscLink = isMac && Boolean(process.env.CSC_LINK);
const devId = isMac ? (process.env.CSC_NAME || findDeveloperIdIdentity()) : null;
const hasSigningIdentity = isMac && (Boolean(devId) || hasCscLink);
const hasAppleIdNotary =
  Boolean(process.env.APPLE_ID) &&
  Boolean(process.env.APPLE_APP_SPECIFIC_PASSWORD) &&
  Boolean(process.env.APPLE_TEAM_ID);
const hasApiKeyNotary =
  Boolean(process.env.APPLE_API_KEY) &&
  Boolean(process.env.APPLE_API_KEY_ID) &&
  Boolean(process.env.APPLE_API_ISSUER);
const hasNotaryCreds = isMac && hasSigningIdentity && (hasAppleIdNotary || hasApiKeyNotary);

if (isMac) {
  console.log(
    hasCscLink
      ? '[electron-builder] Using CSC_LINK signing certificate from environment.'
      : devId
        ? `[electron-builder] Using signing identity: ${devId}`
        : '[electron-builder] No Developer ID certificate found — building ad-hoc signed universal app ("-").'
  );
}

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: isMac ? 'com.quickcast.mac' : 'com.quickcast.recorder',
  productName: 'QuickCast',
  copyright: 'Copyright © 2026 QuickCast Contributors',
  publish: null,
  directories: {
    output: 'dist',
    buildResources: 'build'
  },
  files: [
    'package.json',
    'src/**/*',
    'build/trayTemplate*.png',
    'build/trayRec*.png',
    'build/icon.ico',
    'build/icon.png',
    '!node_modules/**',
    '!test/**',
    '!scripts/**',
    '!native/**',
    '!docs/**',
    '!build/bin/**',
    '!build/icon.iconset/**'
  ],
  asar: true,
  compression: 'maximum',
  electronLanguages: ['en', 'en-US'],
  extraResources: isMac
    ? [
        {
          from: 'build/bin/${arch}/ffmpeg',
          to: 'bin/ffmpeg'
        },
        {
          from: 'build/bin/${arch}/quickcast-mac-helper',
          to: 'bin/quickcast-mac-helper'
        },
        {
          from: 'build/bin/${arch}/quickcast-tcc.node',
          to: 'bin/quickcast-tcc.node'
        }
      ]
    : [
        {
          from: 'node_modules/ffmpeg-static/ffmpeg.exe',
          to: 'bin/ffmpeg.exe'
        }
      ],
  mac: {
    category: 'public.app-category.productivity',
    artifactName: '${productName}-${version}-${arch}.${ext}',
    icon: 'build/icon.icns',
    minimumSystemVersion: '13.0',
    target: [
      {
        target: 'dmg',
        arch: ['universal']
      },
      {
        target: 'zip',
        arch: ['universal']
      }
    ],
    identity: hasCscLink ? undefined : (devId || '-'),
    hardenedRuntime: hasSigningIdentity,
    gatekeeperAssess: false,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize: hasNotaryCreds,
    extendInfo: {
      LSMinimumSystemVersion: '13.0',
      NSCameraUsageDescription:
        'QuickCast uses your camera to show the optional webcam bubble in your screen recordings.',
      NSMicrophoneUsageDescription:
        'QuickCast uses your microphone to record your voice narration.',
      NSAudioCaptureUsageDescription:
        'QuickCast can capture computer system audio during screen recordings when enabled.',
      NSScreenCaptureUsageDescription:
        'QuickCast captures your screen or selected application window to create MP4 recordings.'
    }
  },
  dmg: {
    format: 'ULFO',
    title: 'QuickCast',
    icon: 'build/icon.icns',
    iconSize: 96,
    contents: [
      { x: 150, y: 185 },
      { x: 410, y: 185, type: 'link', path: '/Applications' }
    ],
    window: {
      width: 560,
      height: 370
    }
  },
  win: {
    target: [
      {
        target: 'nsis',
        arch: ['x64']
      },
      {
        target: 'portable',
        arch: ['x64']
      }
    ],
    icon: 'build/icon.ico',
    requestedExecutionLevel: 'asInvoker',
    signExecutable: false
  },
  nsis: {
    artifactName: 'QuickCast-Setup-${version}.exe',
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'QuickCast',
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico'
  },
  portable: {
    artifactName: 'QuickCast-Portable-${version}.exe'
  },
  afterPack: async (context) => {
    if (context.electronPlatformName !== 'darwin') {
      return;
    }
    const fs = require('fs');
    const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
    const binDir = path.join(appPath, 'Contents', 'Resources', 'bin');
    for (const name of ['ffmpeg', 'quickcast-mac-helper', 'quickcast-tcc.node']) {
      const p = path.join(binDir, name);
      if (fs.existsSync(p)) {
        fs.chmodSync(p, 0o755);
      }
    }

    // Strip unused Electron .lproj locales, keeping English only.
    const keepLocales = new Set(['en.lproj', 'en_US.lproj', 'en-US.lproj', 'Base.lproj']);
    const pruneLprojIn = (dir) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name.endsWith('.lproj') && !keepLocales.has(entry.name)) {
          fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true });
        }
      }
    };
    pruneLprojIn(path.join(appPath, 'Contents', 'Resources'));
    const frameworksDir = path.join(appPath, 'Contents', 'Frameworks');
    if (fs.existsSync(frameworksDir)) {
      for (const fw of fs.readdirSync(frameworksDir, { withFileTypes: true })) {
        if (fw.isDirectory() && fw.name.endsWith('.framework')) {
          pruneLprojIn(path.join(frameworksDir, fw.name, 'Resources'));
          pruneLprojIn(path.join(frameworksDir, fw.name, 'Versions', 'A', 'Resources'));
        }
      }
    }
  }
};
