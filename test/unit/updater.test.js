'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const updater = require('../../src/main/updater');
const backendHelpers = require('../../src/main/backend-helpers');

function sha256Buf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeWebStream(chunks) {
  let idx = 0;
  return {
    getReader() {
      return {
        async read() {
          if (idx >= chunks.length) return { done: true, value: undefined };
          const value = chunks[idx];
          idx += 1;
          return { done: false, value };
        },
        releaseLock() {}
      };
    }
  };
}

test('updater: isTrustedReleaseUrl and isTrustedRepoPageUrl enforce strict HTTPS allowlists', () => {
  assert.equal(
    updater.isTrustedReleaseUrl('https://github.com/smedikon/QuickCast/releases/download/v1.2.2/QuickCast-1.2.2-universal.zip'),
    true
  );
  assert.equal(
    updater.isTrustedReleaseUrl('https://objects.githubusercontent.com/github-production-release-asset-123/file'),
    true
  );
  assert.equal(
    updater.isTrustedReleaseUrl('https://release-assets.githubusercontent.com/file'),
    true
  );

  // Reject insecure, wrong-repo, or untrusted URLs
  assert.equal(updater.isTrustedReleaseUrl('https://github.com/other/repo/releases/download/v1.0.0/QuickCast.zip'), false);
  assert.equal(updater.isTrustedReleaseUrl('https://github.com/smedikon/QuickCast/archive/refs/heads/main.zip'), false);
  assert.equal(updater.isTrustedReleaseUrl('http://github.com/smedikon/QuickCast/releases/download/v1.2.3/QuickCast.zip'), false);
  assert.equal(updater.isTrustedReleaseUrl('https://evil.example.com/QuickCast.zip'), false);
  assert.equal(updater.isTrustedReleaseUrl('https://github.com.evil.com/QuickCast.zip'), false);
  assert.equal(updater.isTrustedReleaseUrl('https://user:pass@github.com/smedikon/QuickCast/releases/download/v1/a.zip'), false);
  assert.equal(updater.isTrustedReleaseUrl('file:///Applications/QuickCast.app'), false);
  assert.equal(updater.isTrustedReleaseUrl(''), false);

  assert.equal(updater.isTrustedRepoPageUrl('https://github.com/smedikon/QuickCast/releases/tag/v1.2.2'), true);
  assert.equal(updater.isTrustedRepoPageUrl('https://github.com/other/repo/releases/tag/v1.2.2'), false);
  assert.equal(updater.isTrustedRepoPageUrl('javascript:alert(1)'), false);
});

test('updater: selectUpdateAsset chooses correct platform installer and parses digest/checksums', () => {
  const assets = [
    {
      name: 'QuickCast-1.2.2-universal.dmg',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.2/QuickCast-1.2.2-universal.dmg',
      size: 220_000_000,
      digest: `sha256:${'a'.repeat(64)}`
    },
    {
      name: 'QuickCast-1.2.2-universal.zip',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.2/QuickCast-1.2.2-universal.zip',
      size: 215_000_000,
      digest: `sha256:${'b'.repeat(64)}`
    },
    {
      name: 'QuickCast-Setup-1.2.2.exe',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.2/QuickCast-Setup-1.2.2.exe',
      size: 105_000_000
    },
    {
      name: 'QuickCast-Portable-1.2.2.exe',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.2/QuickCast-Portable-1.2.2.exe',
      size: 98_000_000
    },
    {
      name: 'SHA256SUMS.txt',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.2/SHA256SUMS.txt',
      size: 400
    }
  ];

  const macAsset = updater.selectUpdateAsset(assets, { platform: 'darwin' });
  assert.equal(macAsset.name, 'QuickCast-1.2.2-universal.zip');
  assert.equal(macAsset.kind, 'mac-zip');
  assert.equal(macAsset.expectedSha256, 'b'.repeat(64));
  assert.ok(macAsset.checksumsUrl.endsWith('SHA256SUMS.txt'));

  // macOS falls back to .dmg when .zip is absent
  const macDmgOnly = updater.selectUpdateAsset([assets[0], assets[4]], { platform: 'darwin' });
  assert.equal(macDmgOnly.name, 'QuickCast-1.2.2-universal.dmg');
  assert.equal(macDmgOnly.kind, 'mac-dmg');

  // Windows NSIS vs Portable
  const winNsis = updater.selectUpdateAsset(assets, { platform: 'win32', isPortable: false });
  assert.equal(winNsis.name, 'QuickCast-Setup-1.2.2.exe');
  assert.equal(winNsis.kind, 'win-nsis');

  const winPortable = updater.selectUpdateAsset(assets, { platform: 'win32', isPortable: true });
  assert.equal(winPortable.name, 'QuickCast-Portable-1.2.2.exe');
  assert.equal(winPortable.kind, 'win-portable');

  // Untrusted asset URLs are ignored
  assert.equal(
    updater.selectUpdateAsset(
      [{ name: 'QuickCast-1.2.2-universal.zip', browser_download_url: 'https://evil.example.com/a.zip' }],
      { platform: 'darwin' }
    ),
    null
  );
  assert.equal(updater.selectUpdateAsset([], { platform: 'darwin' }), null);
});

test('updater: parseSha256Sums matches plain and binary-prefixed entries', () => {
  const sumA = '1'.repeat(64);
  const sumB = '2'.repeat(64);
  const sumsText = [
    `${sumA}  QuickCast-1.2.2-universal.zip`,
    `${sumB} *QuickCast-Setup-1.2.2.exe`,
    'not-a-valid-line'
  ].join('\n');

  assert.equal(updater.parseSha256Sums(sumsText, 'QuickCast-1.2.2-universal.zip'), sumA);
  assert.equal(updater.parseSha256Sums(sumsText, 'QuickCast-Setup-1.2.2.exe'), sumB);
  assert.equal(updater.parseSha256Sums(sumsText, 'missing.dmg'), '');
});

test('updater: checkForUpdates returns platform asset metadata and canDirectInstall', async () => {
  const mockFetch = async () => ({
    ok: true,
    json: async () => ({
      tag_name: 'v1.2.3',
      html_url: 'https://github.com/smedikon/QuickCast/releases/tag/v1.2.3',
      name: 'QuickCast v1.2.3',
      assets: [
        {
          name: 'QuickCast-1.2.3-universal.zip',
          browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/QuickCast-1.2.3-universal.zip',
          size: 123456
        }
      ]
    })
  });

  const res = await backendHelpers.checkForUpdates({
    currentVersion: '1.2.2',
    platform: 'darwin',
    fetchImpl: mockFetch
  });

  assert.equal(res.ok, true);
  assert.equal(res.updateAvailable, true);
  assert.equal(res.latestVersion, '1.2.3');
  assert.equal(res.canDirectInstall, true);
  assert.equal(res.asset.kind, 'mac-zip');
});

test('updater: checkForUpdates covers newer release, same version, newer installed, API errors, malformed payloads, and missing platform assets', async () => {
  const allAssets = [
    {
      name: 'QuickCast-2.0.2-universal.dmg',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v2.0.2/QuickCast-2.0.2-universal.dmg',
      size: 220_000_000
    },
    {
      name: 'QuickCast-2.0.2-universal.zip',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v2.0.2/QuickCast-2.0.2-universal.zip',
      size: 215_000_000
    },
    {
      name: 'QuickCast-Setup-2.0.2.exe',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v2.0.2/QuickCast-Setup-2.0.2.exe',
      size: 105_000_000
    },
    {
      name: 'QuickCast-Portable-2.0.2.exe',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v2.0.2/QuickCast-Portable-2.0.2.exe',
      size: 98_000_000
    },
    {
      name: 'SHA256SUMS.txt',
      browser_download_url: 'https://github.com/smedikon/QuickCast/releases/download/v2.0.2/SHA256SUMS.txt',
      size: 400
    }
  ];

  const makeReleaseFetch = (tagName, assets = allAssets) => async () => ({
    ok: true,
    json: async () => ({
      tag_name: tagName,
      html_url: `https://github.com/smedikon/QuickCast/releases/tag/${tagName}`,
      name: `QuickCast ${tagName}`,
      assets
    })
  });

  // (a) Newer release with correct platform asset
  const macNew = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'darwin',
    fetchImpl: makeReleaseFetch('v2.0.2')
  });
  assert.equal(macNew.ok, true);
  assert.equal(macNew.updateAvailable, true);
  assert.equal(macNew.latestVersion, '2.0.2');
  assert.equal(macNew.canDirectInstall, true);
  assert.equal(macNew.missingPlatformAsset, false);
  assert.equal(macNew.asset.kind, 'mac-zip');

  const winNsisNew = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'win32',
    isPortable: false,
    fetchImpl: makeReleaseFetch('v2.0.2')
  });
  assert.equal(winNsisNew.ok, true);
  assert.equal(winNsisNew.updateAvailable, true);
  assert.equal(winNsisNew.canDirectInstall, true);
  assert.equal(winNsisNew.asset.kind, 'win-nsis');

  const winPortNew = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'win32',
    isPortable: true,
    fetchImpl: makeReleaseFetch('v2.0.2')
  });
  assert.equal(winPortNew.ok, true);
  assert.equal(winPortNew.updateAvailable, true);
  assert.equal(winPortNew.canDirectInstall, true);
  assert.equal(winPortNew.asset.kind, 'win-portable');

  // (b) Same version -> no update
  const sameVer = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'darwin',
    fetchImpl: makeReleaseFetch('v2.0.1')
  });
  assert.equal(sameVer.ok, true);
  assert.equal(sameVer.updateAvailable, false);
  assert.equal(sameVer.canDirectInstall, false);
  assert.equal(sameVer.missingPlatformAsset, false);

  // (c) Installed newer than latest -> no update
  const newerInstalled = await backendHelpers.checkForUpdates({
    currentVersion: '2.1.0',
    platform: 'darwin',
    fetchImpl: makeReleaseFetch('v2.0.1')
  });
  assert.equal(newerInstalled.ok, true);
  assert.equal(newerInstalled.updateAvailable, false);
  assert.equal(newerInstalled.canDirectInstall, false);

  // (d) API 403 / 500 / network / timeout -> ok: false, NOT up to date
  const rateLimited = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'darwin',
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      headers: new Map([['x-ratelimit-remaining', '0']])
    })
  });
  assert.equal(rateLimited.ok, false);
  assert.equal(rateLimited.updateAvailable, false);
  assert.match(rateLimited.error, /rate limit/i);
  assert.match(rateLimited.error, /403/);
  assert.equal(rateLimited.releasesUrl, 'https://github.com/smedikon/QuickCast/releases');

  const forbidden = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'darwin',
    fetchImpl: async () => ({ ok: false, status: 403 })
  });
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.updateAvailable, false);
  assert.match(forbidden.error, /403/);
  assert.equal(forbidden.releasesUrl, 'https://github.com/smedikon/QuickCast/releases');

  const serverErr = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'darwin',
    fetchImpl: async () => ({ ok: false, status: 500 })
  });
  assert.equal(serverErr.ok, false);
  assert.equal(serverErr.updateAvailable, false);
  assert.match(serverErr.error, /500/);
  assert.equal(serverErr.releasesUrl, 'https://github.com/smedikon/QuickCast/releases');

  const timedOut = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'darwin',
    fetchImpl: async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }
  });
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.updateAvailable, false);
  assert.match(timedOut.error, /timed out/i);
  assert.equal(timedOut.releasesUrl, 'https://github.com/smedikon/QuickCast/releases');

  // (e) Malformed / missing tag_name & malformed JSON -> handled, no crash, no false update
  const badPayloads = [
    {},
    { tag_name: '' },
    { tag_name: 'latest' },
    { tag_name: 'not-a-semver' },
    { tag_name: null },
    null
  ];
  for (const payload of badPayloads) {
    const res = await backendHelpers.checkForUpdates({
      currentVersion: '2.0.1',
      platform: 'darwin',
      fetchImpl: async () => ({ ok: true, json: async () => payload })
    });
    assert.equal(res.ok, false);
    assert.equal(res.updateAvailable, false);
    assert.ok(typeof res.error === 'string' && res.error.length > 0);
    assert.equal(res.releasesUrl, 'https://github.com/smedikon/QuickCast/releases');
  }

  const badJson = await backendHelpers.checkForUpdates({
    currentVersion: '2.0.1',
    platform: 'darwin',
    fetchImpl: async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token < in JSON');
      }
    })
  });
  assert.equal(badJson.ok, false);
  assert.equal(badJson.updateAvailable, false);
  assert.match(badJson.error, /Unexpected token/i);
  assert.equal(badJson.releasesUrl, 'https://github.com/smedikon/QuickCast/releases');

  // (f) Release missing the platform asset -> reported honestly as not directly installable, never "up to date"
  const winOnlyAssets = allAssets.filter((a) => a.name.endsWith('.exe'));
  for (const missingAssets of [winOnlyAssets, []]) {
    const missingRes = await backendHelpers.checkForUpdates({
      currentVersion: '2.0.1',
      platform: 'darwin',
      fetchImpl: makeReleaseFetch('v2.0.2', missingAssets)
    });
    assert.equal(missingRes.ok, true);
    assert.equal(missingRes.updateAvailable, true);
    assert.equal(missingRes.latestVersion, '2.0.2');
    assert.equal(missingRes.asset, null);
    assert.equal(missingRes.canDirectInstall, false);
    assert.equal(missingRes.missingPlatformAsset, true);
  }
});

test('updater: downloadFileWithProgress streams chunks, rejects untrusted redirects, and cleans up on cancel', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-upd-dl-'));
  try {
    const part1 = Buffer.from('hello ');
    const part2 = Buffer.from('quickcast-update');
    const full = Buffer.concat([part1, part2]);
    const dest = path.join(tmpDir, 'payload.bin');
    const pcts = [];

    const dl = await updater.downloadFileWithProgress({
      url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/payload.bin',
      destPath: dest,
      expectedBytes: full.length,
      fetchImpl: async () => ({
        ok: true,
        url: 'https://objects.githubusercontent.com/payload.bin',
        headers: new Map([['content-length', String(full.length)]]),
        body: makeWebStream([part1, part2])
      }),
      onProgress: (p) => pcts.push(p.pct)
    });

    assert.equal(dl.bytesWritten, full.length);
    assert.equal(dl.sha256, sha256Buf(full));
    assert.equal(fs.readFileSync(dest, 'utf8'), 'hello quickcast-update');
    assert.ok(pcts.includes(0) && pcts.includes(100));

    // Reject redirect to untrusted host
    await assert.rejects(
      () =>
        updater.downloadFileWithProgress({
          url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/payload.bin',
          destPath: path.join(tmpDir, 'bad.bin'),
          fetchImpl: async () => ({
            ok: true,
            url: 'https://malicious.example.org/payload.bin',
            body: makeWebStream([part1])
          })
        }),
      /untrusted host/i
    );

    // Abort mid-download cleans up partial file
    const abortCtrl = new AbortController();
    const cancelDest = path.join(tmpDir, 'cancel.bin');
    let chunkReads = 0;
    await assert.rejects(
      () =>
        updater.downloadFileWithProgress({
          url: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/cancel.bin',
          destPath: cancelDest,
          signal: abortCtrl.signal,
          fetchImpl: async () => ({
            ok: true,
            url: 'https://objects.githubusercontent.com/cancel.bin',
            body: {
              getReader() {
                return {
                  async read() {
                    chunkReads += 1;
                    if (chunkReads === 1) {
                      abortCtrl.abort();
                      return { done: false, value: part1 };
                    }
                    return { done: true };
                  },
                  releaseLock() {}
                };
              }
            }
          })
        }),
      (err) => err && err.name === 'AbortError'
    );
    assert.equal(fs.existsSync(cancelDest), false, 'Cancelled download must remove partial file');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('updater: resolveMacTargetAppPath handles /Applications, custom paths, /Volumes DMG mounts, and AppTranslocation', () => {
  assert.equal(
    updater.resolveMacTargetAppPath('/Applications/QuickCast.app/Contents/MacOS/QuickCast'),
    '/Applications/QuickCast.app'
  );
  assert.equal(
    updater.resolveMacTargetAppPath('/Users/alice/Applications/QuickCast.app/Contents/MacOS/QuickCast'),
    '/Users/alice/Applications/QuickCast.app'
  );
  assert.equal(
    updater.resolveMacTargetAppPath('/Volumes/QuickCast/QuickCast.app/Contents/MacOS/QuickCast'),
    '/Applications/QuickCast.app'
  );
  assert.equal(
    updater.resolveMacTargetAppPath(
      '/private/var/folders/ab/cd/T/AppTranslocation/1111-2222/d/QuickCast.app/Contents/MacOS/QuickCast'
    ),
    '/Applications/QuickCast.app'
  );
  assert.equal(updater.resolveMacTargetAppPath('/usr/local/bin/electron'), '/Applications/QuickCast.app');
});

test('updater: downloadAndInstallUpdate blocks unpackaged dev app, SHA-256 mismatch, missing checksum, and cancel during checksum fetch', async () => {
  const unpackagedRes = await updater.downloadAndInstallUpdate({
    isPackaged: false,
    updateInfo: {
      latestVersion: '1.2.3',
      asset: {
        name: 'QuickCast-1.2.3-universal.zip',
        downloadUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/QuickCast-1.2.3-universal.zip',
        kind: 'mac-zip'
      }
    }
  });
  assert.equal(unpackagedRes.ok, false);
  assert.match(unpackagedRes.error, /packaged/i);

  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-upd-badsha-'));
  try {
    const badRes = await updater.downloadAndInstallUpdate({
      isPackaged: true,
      platform: 'darwin',
      tmpBaseDir: tmpBase,
      updateInfo: {
        latestVersion: '1.2.3',
        asset: {
          name: 'QuickCast-1.2.3-universal.zip',
          downloadUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/QuickCast-1.2.3-universal.zip',
          kind: 'mac-zip',
          expectedSha256: '0'.repeat(64)
        }
      },
      fetchImpl: async () => ({
        ok: true,
        url: 'https://objects.githubusercontent.com/QuickCast-1.2.3-universal.zip',
        arrayBuffer: async () => Buffer.from('corrupted-payload')
      })
    });
    assert.equal(badRes.ok, false);
    assert.match(badRes.error, /SHA-256/i);
    assert.equal(fs.readdirSync(tmpBase).length, 0, 'Temp update directory must be cleaned up after SHA mismatch');

    // Missing checksum must fail closed instead of installing unverified binary
    let spawnedOnMissingSha = false;
    const noShaRes = await updater.downloadAndInstallUpdate({
      isPackaged: true,
      platform: 'win32',
      tmpBaseDir: tmpBase,
      updateInfo: {
        latestVersion: '1.2.3',
        asset: {
          name: 'QuickCast-Setup-1.2.3.exe',
          downloadUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/QuickCast-Setup-1.2.3.exe',
          kind: 'win-nsis',
          checksumsUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/SHA256SUMS.txt'
        }
      },
      fetchImpl: async (url) => {
        if (url.endsWith('SHA256SUMS.txt')) {
          return { ok: false, status: 503, url };
        }
        return {
          ok: true,
          url: 'https://objects.githubusercontent.com/QuickCast-Setup-1.2.3.exe',
          arrayBuffer: async () => Buffer.from('payload')
        };
      },
      spawnImpl: () => {
        spawnedOnMissingSha = true;
        return { unref() {} };
      }
    });
    assert.equal(noShaRes.ok, false);
    assert.match(noShaRes.error, /checksum/i);
    assert.equal(spawnedOnMissingSha, false, 'Must not install when checksum cannot be fetched');
    assert.equal(fs.readdirSync(tmpBase).length, 0, 'Temp update directory must be cleaned up on missing checksum');

    // Cancel during SHA256SUMS.txt fetch must abort cleanly and not install
    const cancelCtrl = new AbortController();
    let spawnedOnCancel = false;
    const cancelRes = await updater.downloadAndInstallUpdate({
      isPackaged: true,
      platform: 'win32',
      tmpBaseDir: tmpBase,
      signal: cancelCtrl.signal,
      updateInfo: {
        latestVersion: '1.2.3',
        asset: {
          name: 'QuickCast-Setup-1.2.3.exe',
          downloadUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/QuickCast-Setup-1.2.3.exe',
          kind: 'win-nsis',
          checksumsUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/SHA256SUMS.txt'
        }
      },
      fetchImpl: async (url) => {
        if (url.endsWith('SHA256SUMS.txt')) {
          cancelCtrl.abort();
          const abortErr = new Error('aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        return {
          ok: true,
          url: 'https://objects.githubusercontent.com/QuickCast-Setup-1.2.3.exe',
          arrayBuffer: async () => Buffer.from('payload')
        };
      },
      spawnImpl: () => {
        spawnedOnCancel = true;
        return { unref() {} };
      }
    });
    assert.equal(cancelRes.ok, false);
    assert.equal(cancelRes.cancelled, true);
    assert.equal(spawnedOnCancel, false, 'Cancelled update during checksum fetch must not spawn installer');
    assert.equal(fs.readdirSync(tmpBase).length, 0, 'Temp update directory must be cleaned up on checksum cancel');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('updater: Windows NSIS and Portable direct updates verify SHA-256 and launch safe PowerShell updater', async () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-upd-win-'));
  try {
    const fakeExe = Buffer.from('MZ-fake-windows-installer-binary-content');
    const exeSha = sha256Buf(fakeExe);

    for (const isPortable of [false, true]) {
      const spawns = [];
      let quitTriggered = false;
      const stages = [];
      const assetName = isPortable ? 'QuickCast-Portable-1.2.3.exe' : 'QuickCast-Setup-1.2.3.exe';

      const res = await updater.downloadAndInstallUpdate({
        isPackaged: true,
        platform: 'win32',
        pid: 4242,
        execPath: 'C:\\Users\\Alice\\AppData\\Local\\Programs\\QuickCast\\QuickCast.exe',
        portableExecutableFile: isPortable ? 'D:\\Tools\\QuickCast-Portable.exe' : '',
        tmpBaseDir: tmpBase,
        updateInfo: {
          latestVersion: '1.2.3',
          asset: {
            name: assetName,
            downloadUrl: `https://github.com/smedikon/QuickCast/releases/download/v1.2.3/${assetName}`,
            size: fakeExe.length,
            kind: isPortable ? 'win-portable' : 'win-nsis',
            checksumsUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/SHA256SUMS.txt'
          }
        },
        fetchImpl: async (url) => {
          if (url.endsWith('SHA256SUMS.txt')) {
            return {
              ok: true,
              url,
              text: async () => `${exeSha}  ${assetName}\n`
            };
          }
          return {
            ok: true,
            url: 'https://objects.githubusercontent.com/' + assetName,
            headers: new Map([['content-length', String(fakeExe.length)]]),
            body: makeWebStream([fakeExe])
          };
        },
        spawnImpl: (cmd, args, opts) => {
          spawns.push({ cmd, args, opts });
          return { unref() {} };
        },
        onProgress: (p) => stages.push(p.stage),
        onReadyToQuit: () => {
          quitTriggered = true;
        }
      });

      assert.equal(res.ok, true);
      assert.equal(res.relaunching, true);
      assert.equal(res.verified, true);
      assert.equal(quitTriggered, true);
      assert.ok(stages.includes('downloading'));
      assert.ok(stages.includes('verifying'));
      assert.ok(stages.includes('installing'));
      assert.equal(spawns.length, 1);
      assert.match(spawns[0].cmd, /powershell\.exe$/i);
      assert.equal(spawns[0].opts.detached, true);
      assert.equal(spawns[0].opts.windowsHide, true);
      assert.equal(spawns[0].opts.cwd, os.tmpdir(), 'Detached PowerShell must use temp cwd so $INSTDIR is never locked');
      assert.equal(spawns[0].opts.env.QC_PID, '4242');
      assert.ok(spawns[0].opts.env.QC_INSTALLER.endsWith(assetName));
      if (isPortable) {
        assert.equal(spawns[0].opts.env.QC_TARGET_EXE, 'D:\\Tools\\QuickCast-Portable.exe');
      } else {
        assert.equal(spawns[0].opts.env.QC_TARGET_EXE, 'C:\\Users\\Alice\\AppData\\Local\\Programs\\QuickCast\\QuickCast.exe');
      }

      const scriptPath = spawns[0].args[spawns[0].args.indexOf('-File') + 1];
      const psScript = fs.readFileSync(scriptPath, 'utf8');
      if (isPortable) {
        assert.match(psScript, /\$backedUp/);
        assert.match(psScript, /Copy-Item/);
        assert.match(psScript, /\$backupExe/);
      } else {
        assert.match(psScript, /ArgumentList '\/S'/);
        assert.match(psScript, /ExitCode -ne 0/);
        assert.match(psScript, /Get-Process -Name 'QuickCast'/);
      }
    }
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('updater: macOS zip extraction, SHA-256 verification, and swap script generation work end-to-end', async (t) => {
  if (process.platform !== 'darwin') {
    t.skip('macOS ditto extraction test runs on darwin');
    return;
  }

  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-upd-mac-'));
  try {
    // Build a real zip archive containing a mock QuickCast.app bundle using macOS ditto
    const srcDir = path.join(tmpBase, 'src');
    const mockAppExe = path.join(srcDir, 'QuickCast.app', 'Contents', 'MacOS', 'QuickCast');
    fs.mkdirSync(path.dirname(mockAppExe), { recursive: true });
    fs.writeFileSync(mockAppExe, '#!/bin/sh\necho v1.2.3\n', { mode: 0o755 });
    const zipPath = path.join(tmpBase, 'QuickCast-1.2.3-universal.zip');
    execFileSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', path.join(srcDir, 'QuickCast.app'), zipPath]);
    const zipBuf = fs.readFileSync(zipPath);
    const zipSha = sha256Buf(zipBuf);

    const targetDir = path.join(tmpBase, 'apps');
    const targetApp = path.join(targetDir, 'QuickCast.app');
    fs.mkdirSync(path.join(targetApp, 'Contents', 'MacOS'), { recursive: true });
    fs.writeFileSync(path.join(targetApp, 'Contents', 'MacOS', 'QuickCast'), '#!/bin/sh\necho v1.2.2\n', { mode: 0o755 });

    const spawns = [];
    let quitCalled = false;
    const res = await updater.downloadAndInstallUpdate({
      isPackaged: true,
      platform: 'darwin',
      pid: 999999,
      execPath: path.join(targetApp, 'Contents', 'MacOS', 'QuickCast'),
      tmpBaseDir: tmpBase,
      updateInfo: {
        latestVersion: '1.2.3',
        asset: {
          name: 'QuickCast-1.2.3-universal.zip',
          downloadUrl: 'https://github.com/smedikon/QuickCast/releases/download/v1.2.3/QuickCast-1.2.3-universal.zip',
          size: zipBuf.length,
          kind: 'mac-zip',
          expectedSha256: zipSha
        }
      },
      fetchImpl: async () => ({
        ok: true,
        url: 'https://objects.githubusercontent.com/QuickCast-1.2.3-universal.zip',
        headers: new Map([['content-length', String(zipBuf.length)]]),
        body: makeWebStream([zipBuf])
      }),
      spawnImpl: (cmd, args, opts) => {
        spawns.push({ cmd, args, opts });
        return { unref() {} };
      },
      onReadyToQuit: () => {
        quitCalled = true;
      }
    });

    assert.equal(res.ok, true);
    assert.equal(res.relaunching, true);
    assert.equal(res.verified, true);
    assert.equal(quitCalled, true);
    assert.equal(spawns.length, 1);
    assert.equal(spawns[0].cmd, '/bin/bash');
    assert.equal(spawns[0].opts.detached, true);
    assert.equal(spawns[0].opts.cwd, os.tmpdir(), 'Detached bash updater must use temp cwd');

    const [scriptPath, pidArg, stagedAppArg, targetAppArg, workDirArg] = spawns[0].args;
    assert.equal(pidArg, '999999');
    assert.equal(targetAppArg, targetApp);
    assert.equal(fs.existsSync(path.join(stagedAppArg, 'Contents', 'MacOS', 'QuickCast')), true);

    // Syntax-check both writable and elevated macOS bash scripts with `bash -n`
    execFileSync('/bin/bash', ['-n', scriptPath]);
    const elevScript = path.join(tmpBase, 'elevated-check.sh');
    fs.writeFileSync(elevScript, updater.buildMacSwapScript({ elevated: true }));
    execFileSync('/bin/bash', ['-n', elevScript]);
    const elevHelper = path.join(tmpBase, 'elevated-helper-check.sh');
    fs.writeFileSync(elevHelper, updater.buildMacElevatedHelperScript());
    execFileSync('/bin/bash', ['-n', elevHelper]);

    // Execute the real generated macOS swap script (with QC_SKIP_OPEN=1 and QC_SKIP_TCC_RESET=1) against our mock target bundle
    execFileSync('/bin/bash', spawns[0].args, {
      env: { ...process.env, QC_SKIP_OPEN: '1', QC_SKIP_TCC_RESET: '1' }
    });
    const updatedExeContent = fs.readFileSync(path.join(targetApp, 'Contents', 'MacOS', 'QuickCast'), 'utf8');
    assert.match(updatedExeContent, /v1\.2\.3/, 'Target QuickCast.app must be atomically replaced with v1.2.3');
    assert.equal(fs.existsSync(workDirArg), false, 'Temporary update workDir must be cleaned up after swap');

    // Read-only targetApp inside writable parentDir must trigger elevated mode
    const roTargetApp = path.join(targetDir, 'ReadOnlyQuickCast.app');
    fs.mkdirSync(roTargetApp, { recursive: true });
    fs.chmodSync(roTargetApp, 0o555);
    const elevWorkDir = fs.mkdtempSync(path.join(tmpBase, 'elev-'));
    try {
      const elevSpawns = [];
      const elevRes = updater.launchMacSwapAndRelaunch({
        pid: 999999,
        stagedAppPath: path.join(srcDir, 'QuickCast.app'),
        targetAppPath: roTargetApp,
        workDir: elevWorkDir,
        spawnImpl: (cmd, args, opts) => {
          elevSpawns.push({ cmd, args, opts });
          return { unref() {} };
        }
      });
      assert.equal(elevRes.elevated, true, 'Non-writable target .app bundle must trigger elevated swap');
      assert.equal(elevSpawns[0].args.length, 6, 'Elevated swap must pass helper script path');
      assert.equal(fs.existsSync(elevSpawns[0].args[5]), true);
    } finally {
      fs.chmodSync(roTargetApp, 0o755);
    }

    // Rollback test: if ditto fails because staged app is missing, original targetApp is restored intact
    const rbWorkDir = fs.mkdtempSync(path.join(tmpBase, 'rb-'));
    const rbScript = path.join(rbWorkDir, 'apply-update.sh');
    fs.writeFileSync(rbScript, updater.buildMacSwapScript({ elevated: false }), { mode: 0o700 });
    assert.throws(() => {
      execFileSync(
        '/bin/bash',
        [rbScript, '999999', path.join(rbWorkDir, 'nonexistent.app'), targetApp, rbWorkDir],
        { env: { ...process.env, QC_SKIP_OPEN: '1', QC_SKIP_TCC_RESET: '1' }, stdio: 'pipe' }
      );
    });
    const restoredExe = fs.readFileSync(path.join(targetApp, 'Contents', 'MacOS', 'QuickCast'), 'utf8');
    assert.match(restoredExe, /v1\.2\.3/, 'Rollback must restore original QuickCast.app when ditto fails');
    assert.equal(fs.existsSync(rbWorkDir), false, 'Work dir must be cleaned up after rollback');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('updater: macOS swap scripts conditionally reset stale ad-hoc TCC ScreenCapture only when Signature=adhoc', () => {
  const nonElev = updater.buildMacSwapScript({ elevated: false });
  const elev = updater.buildMacSwapScript({ elevated: true });
  const elevHelper = updater.buildMacElevatedHelperScript();

  assert.match(nonElev, /codesign -dv "\$TARGET_APP"/);
  assert.match(nonElev, /Signature=adhoc/);
  assert.match(nonElev, /\/usr\/bin\/tccutil reset ScreenCapture com\.quickcast\.mac/);

  assert.match(elev, /codesign -dv "\$TARGET_APP"/);
  assert.match(elev, /Signature=adhoc/);
  assert.match(elev, /\/usr\/bin\/tccutil reset ScreenCapture com\.quickcast\.mac/);

  // Elevated helper runs as root; TCC reset must run as user in outer script, NOT inside root helper
  assert.doesNotMatch(elevHelper, /tccutil/);
});
