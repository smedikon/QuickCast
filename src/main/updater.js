'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const TRUSTED_CDN_HOSTS = new Set([
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com'
]);

const TRUSTED_RELEASE_HOSTS = new Set(['github.com', 'api.github.com', ...TRUSTED_CDN_HOSTS]);

function isTrustedReleaseUrl(rawUrl, { repo = 'smedikon/QuickCast', allowRedirectCdn = true } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    const normRepo = String(repo || 'smedikon/QuickCast').toLowerCase();
    const normPath = parsed.pathname.toLowerCase();
    if (host === 'github.com') {
      return normPath.startsWith(`/${normRepo}/releases/download/`);
    }
    if (host === 'api.github.com') {
      return normPath.startsWith(`/repos/${normRepo}/releases/`);
    }
    return allowRedirectCdn && TRUSTED_CDN_HOSTS.has(host);
  } catch {
    return false;
  }
}

function isTrustedRepoPageUrl(rawUrl, repo = 'smedikon/QuickCast') {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.hostname.toLowerCase() !== 'github.com') return false;
    const prefix = `/${repo.toLowerCase()}/`;
    return parsed.pathname.toLowerCase() === `/${repo.toLowerCase()}` || parsed.pathname.toLowerCase().startsWith(prefix);
  } catch {
    return false;
  }
}

function parseAssetDigest(digest) {
  const m = String(digest || '').trim().match(/^sha256:([a-f0-9]{64})$/i);
  return m ? m[1].toLowerCase() : '';
}

function parseSha256Sums(text, fileName) {
  if (!text || !fileName) return '';
  const target = String(fileName).trim();
  const lines = String(text).split(/\r?\n/);
  for (const line of lines) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+?)\s*$/i);
    if (!match) continue;
    const listedName = match[2].trim();
    if (listedName === target || path.posix.basename(listedName) === target) {
      return match[1].toLowerCase();
    }
  }
  return '';
}

function selectUpdateAsset(
  assets,
  { platform = process.platform, isPortable = false, repo = 'smedikon/QuickCast' } = {}
) {
  if (!Array.isArray(assets) || assets.length === 0) return null;

  const validAssets = assets.filter(
    (a) => a && typeof a.name === 'string' && isTrustedReleaseUrl(a.browser_download_url, { repo })
  );
  if (validAssets.length === 0) return null;

  const sumsAsset = validAssets.find((a) => a.name === 'SHA256SUMS.txt') || null;
  const checksumsUrl = sumsAsset ? sumsAsset.browser_download_url : '';

  let chosen = null;
  let kind = '';

  if (platform === 'darwin') {
    chosen =
      validAssets.find((a) => /^QuickCast-.*-universal\.zip$/i.test(a.name)) ||
      validAssets.find((a) => a.name.toLowerCase().endsWith('.zip')) ||
      null;
    if (chosen) {
      kind = 'mac-zip';
    } else {
      chosen =
        validAssets.find((a) => /^QuickCast-.*-universal\.dmg$/i.test(a.name)) ||
        validAssets.find((a) => a.name.toLowerCase().endsWith('.dmg')) ||
        null;
      if (chosen) kind = 'mac-dmg';
    }
  } else if (platform === 'win32') {
    if (isPortable) {
      chosen =
        validAssets.find((a) => /^QuickCast-Portable-.*\.exe$/i.test(a.name)) ||
        validAssets.find((a) => /^QuickCast-Setup-.*\.exe$/i.test(a.name)) ||
        null;
    } else {
      chosen =
        validAssets.find((a) => /^QuickCast-Setup-.*\.exe$/i.test(a.name)) ||
        validAssets.find((a) => /^QuickCast-Portable-.*\.exe$/i.test(a.name)) ||
        null;
    }
    if (chosen) {
      kind = /portable/i.test(chosen.name) ? 'win-portable' : 'win-nsis';
    }
  }

  if (!chosen) return null;

  return {
    name: chosen.name,
    downloadUrl: chosen.browser_download_url,
    size: Number(chosen.size) || 0,
    kind,
    expectedSha256: parseAssetDigest(chosen.digest),
    checksumsUrl
  };
}

async function fetchExpectedSha256({
  asset,
  fetchImpl = globalThis.fetch,
  userAgent = 'QuickCast',
  repo = 'smedikon/QuickCast',
  signal
}) {
  if (signal && signal.aborted) {
    const abortErr = new Error('Update download cancelled.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }
  if (!asset) return '';
  if (asset.expectedSha256 && /^[a-f0-9]{64}$/i.test(asset.expectedSha256)) {
    return asset.expectedSha256.toLowerCase();
  }
  if (!asset.checksumsUrl) {
    return '';
  }
  if (!isTrustedReleaseUrl(asset.checksumsUrl, { repo })) {
    throw new Error('Refusing to fetch checksums from untrusted URL.');
  }
  const resp = await fetchImpl(asset.checksumsUrl, {
    headers: { 'User-Agent': userAgent },
    redirect: 'follow',
    signal
  });
  if (signal && signal.aborted) {
    const abortErr = new Error('Update download cancelled.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }
  if (resp.url && !isTrustedReleaseUrl(resp.url, { repo })) {
    throw new Error('Checksum download redirected to an untrusted host.');
  }
  if (!resp.ok) {
    throw new Error(`Could not fetch SHA-256 checksums (HTTP ${resp.status}).`);
  }
  const text = await resp.text();
  return parseSha256Sums(text, asset.name);
}

async function downloadFileWithProgress({
  url,
  destPath,
  fetchImpl = globalThis.fetch,
  userAgent = 'QuickCast',
  repo = 'smedikon/QuickCast',
  signal,
  expectedBytes = 0,
  onProgress = null
}) {
  if (!isTrustedReleaseUrl(url, { repo })) {
    throw new Error('Refusing to download update from untrusted URL.');
  }

  const resp = await fetchImpl(url, {
    headers: { 'User-Agent': userAgent },
    redirect: 'follow',
    signal
  });
  if (resp.url && !isTrustedReleaseUrl(resp.url, { repo })) {
    throw new Error('Update download redirected to an untrusted host.');
  }
  if (!resp.ok) {
    throw new Error(`Update download failed (HTTP ${resp.status}).`);
  }

  const headerLen =
    resp.headers && typeof resp.headers.get === 'function'
      ? Number(resp.headers.get('content-length')) || 0
      : 0;
  const totalBytes = headerLen || Number(expectedBytes) || 0;

  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(destPath);
  let streamErr = null;
  let cleaningUp = false;
  out.on('error', (err) => {
    if (!cleaningUp) {
      streamErr = err;
    }
  });
  let bytesWritten = 0;
  let lastEmitPct = -1;
  let lastEmitAt = 0;

  const emitProgress = (force = false) => {
    if (typeof onProgress !== 'function') return;
    const pct = totalBytes > 0 ? Math.min(100, Math.round((bytesWritten / totalBytes) * 100)) : 0;
    const now = Date.now();
    if (!force && pct === lastEmitPct && now - lastEmitAt < 150) return;
    lastEmitPct = pct;
    lastEmitAt = now;
    onProgress({
      stage: 'downloading',
      downloadedBytes: bytesWritten,
      totalBytes,
      pct
    });
  };

  const writeChunk = (chunk) =>
    new Promise((resolve, reject) => {
      if (streamErr) return reject(streamErr);
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      hash.update(buf);
      bytesWritten += buf.length;
      emitProgress(false);
      if (!out.write(buf)) {
        out.once('drain', resolve);
      } else {
        resolve();
      }
    });

  emitProgress(true);
  try {
    if (resp.body && typeof resp.body.getReader === 'function') {
      const reader = resp.body.getReader();
      try {
        while (true) {
          if (signal && signal.aborted) {
            const abortErr = new Error('Update download cancelled.');
            abortErr.name = 'AbortError';
            throw abortErr;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            await writeChunk(value);
          }
        }
      } finally {
        try { reader.releaseLock(); } catch {}
      }
    } else if (resp.body && typeof resp.body[Symbol.asyncIterator] === 'function') {
      for await (const chunk of resp.body) {
        if (signal && signal.aborted) {
          const abortErr = new Error('Update download cancelled.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (chunk && chunk.length > 0) {
          await writeChunk(chunk);
        }
      }
    } else if (typeof resp.arrayBuffer === 'function') {
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length > 0) {
        await writeChunk(buf);
      }
    } else {
      throw new Error('Unsupported response stream while downloading update.');
    }

    if (streamErr) throw streamErr;
    await new Promise((resolve, reject) => {
      out.once('error', reject);
      out.end(resolve);
    });
    emitProgress(true);
    return {
      filePath: destPath,
      sha256: hash.digest('hex'),
      bytesWritten
    };
  } catch (err) {
    cleaningUp = true;
    await new Promise((resolve) => {
      if (out.closed || out.destroyed) {
        resolve();
        return;
      }
      out.once('close', resolve);
      out.once('error', resolve);
      out.destroy();
    });
    try {
      if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    } catch {}
    throw err;
  }
}

function execFileAsync(cmd, args, opts = {}, execFileImpl = execFile) {
  return new Promise((resolve, reject) => {
    execFileImpl(cmd, args, opts, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr && String(stderr).trim()) || err.message || `${cmd} failed`;
        return reject(new Error(msg));
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function resolveMacTargetAppPath(execPath) {
  if (typeof execPath === 'string' && execPath.trim()) {
    const resolved = path.posix.resolve(execPath);
    const match = resolved.match(/^(.*?\.app)(?:\/|$)/);
    if (
      match &&
      match[1] &&
      !match[1].startsWith('/Volumes/') &&
      !match[1].includes('/AppTranslocation/')
    ) {
      return match[1];
    }
  }
  return '/Applications/QuickCast.app';
}

function findExtractedAppBundle(dir) {
  const direct = path.join(dir, 'QuickCast.app');
  if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) {
    return direct;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.endsWith('.app')) {
      return path.join(dir, entry.name);
    }
  }
  return null;
}

async function prepareMacUpdate({ downloadedPath, kind, workDir, execFileImpl = execFile }) {
  const extractDir = path.join(workDir, 'staged');
  fs.mkdirSync(extractDir, { recursive: true });

  if (kind === 'mac-zip') {
    await execFileAsync('/usr/bin/ditto', ['-xk', downloadedPath, extractDir], { timeout: 180000 }, execFileImpl);
  } else if (kind === 'mac-dmg') {
    const mountDir = path.join(workDir, 'mnt');
    fs.mkdirSync(mountDir, { recursive: true });
    await execFileAsync(
      '/usr/bin/hdiutil',
      ['attach', downloadedPath, '-nobrowse', '-readonly', '-mountpoint', mountDir, '-quiet'],
      { timeout: 120000 },
      execFileImpl
    );
    try {
      const mountedApp = findExtractedAppBundle(mountDir);
      if (!mountedApp) {
        throw new Error('QuickCast.app was not found inside the downloaded disk image.');
      }
      await execFileAsync(
        '/usr/bin/ditto',
        [mountedApp, path.join(extractDir, 'QuickCast.app')],
        { timeout: 180000 },
        execFileImpl
      );
    } finally {
      await execFileAsync('/usr/bin/hdiutil', ['detach', mountDir, '-quiet'], { timeout: 30000 }, execFileImpl).catch(
        () => {}
      );
    }
  } else {
    throw new Error(`Unsupported macOS update archive type: ${kind}`);
  }

  const stagedAppPath = findExtractedAppBundle(extractDir);
  if (!stagedAppPath) {
    throw new Error('QuickCast.app was not found in the downloaded update archive.');
  }
  const innerExe = path.join(stagedAppPath, 'Contents', 'MacOS', 'QuickCast');
  if (!fs.existsSync(innerExe)) {
    throw new Error('Extracted QuickCast.app bundle is incomplete.');
  }

  await execFileAsync(
    '/usr/bin/xattr',
    ['-dr', 'com.apple.quarantine', stagedAppPath],
    { timeout: 15000 },
    execFileImpl
  ).catch(() => {});

  return { stagedAppPath };
}

function buildMacSwapScript({ elevated = false } = {}) {
  if (!elevated) {
    return `#!/bin/bash
set -u
PID="$1"
STAGED_APP="$2"
TARGET_APP="$3"
WORK_DIR="$4"
BACKUP_APP="\${TARGET_APP}.backup.$$"

for _ in $(seq 1 150); do
  kill -0 "$PID" 2>/dev/null || break
  sleep 0.2
done

if kill -0 "$PID" 2>/dev/null; then
  rm -rf "$WORK_DIR" 2>/dev/null || true
  exit 1
fi

if [ -d "$TARGET_APP" ]; then
  mv "$TARGET_APP" "$BACKUP_APP" || exit 1
fi

if /usr/bin/ditto "$STAGED_APP" "$TARGET_APP"; then
  /usr/bin/xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true
  if [ "\${QC_SKIP_TCC_RESET:-0}" != "1" ] && /usr/bin/codesign -dv "$TARGET_APP" 2>&1 | /usr/bin/grep -q "Signature=adhoc"; then
    /usr/bin/tccutil reset ScreenCapture com.quickcast.mac >/dev/null 2>&1 || true
  fi
  rm -rf "$BACKUP_APP" 2>/dev/null || true
else
  if [ -d "$BACKUP_APP" ]; then
    rm -rf "$TARGET_APP" 2>/dev/null || true
    mv "$BACKUP_APP" "$TARGET_APP" 2>/dev/null || true
  fi
  rm -rf "$WORK_DIR" 2>/dev/null || true
  exit 1
fi

rm -rf "$WORK_DIR" 2>/dev/null || true
if [ "\${QC_SKIP_OPEN:-0}" != "1" ]; then
  /usr/bin/open -n "$TARGET_APP"
fi
`;
  }

  return `#!/bin/bash
set -u
PID="$1"
STAGED_APP="$2"
TARGET_APP="$3"
WORK_DIR="$4"
HELPER_SH="$5"

for _ in $(seq 1 150); do
  kill -0 "$PID" 2>/dev/null || break
  sleep 0.2
done

if kill -0 "$PID" 2>/dev/null; then
  rm -rf "$WORK_DIR" 2>/dev/null || true
  exit 1
fi

/usr/bin/osascript - "$HELPER_SH" "$STAGED_APP" "$TARGET_APP" <<'APPLESCRIPT'
on run argv
  set helperSh to item 1 of argv
  set stagedApp to item 2 of argv
  set targetApp to item 3 of argv
  do shell script "/bin/bash " & quoted form of helperSh & " " & quoted form of stagedApp & " " & quoted form of targetApp with administrator privileges
end run
APPLESCRIPT

STATUS=$?
if [ "$STATUS" -eq 0 ] && [ -d "$TARGET_APP" ] && [ "\${QC_SKIP_TCC_RESET:-0}" != "1" ]; then
  if /usr/bin/codesign -dv "$TARGET_APP" 2>&1 | /usr/bin/grep -q "Signature=adhoc"; then
    /usr/bin/tccutil reset ScreenCapture com.quickcast.mac >/dev/null 2>&1 || true
  fi
fi
rm -rf "$WORK_DIR" 2>/dev/null || true
if [ "\${QC_SKIP_OPEN:-0}" != "1" ] && [ -d "$TARGET_APP" ]; then
  /usr/bin/open -n "$TARGET_APP"
fi
exit "$STATUS"
`;
}

function buildMacElevatedHelperScript() {
  return `#!/bin/bash
set -u
STAGED_APP="$1"
TARGET_APP="$2"
BACKUP_APP="\${TARGET_APP}.backup.$$"

if [ -d "$TARGET_APP" ]; then
  mv "$TARGET_APP" "$BACKUP_APP" || exit 1
fi

if /usr/bin/ditto "$STAGED_APP" "$TARGET_APP"; then
  /usr/bin/xattr -dr com.apple.quarantine "$TARGET_APP" 2>/dev/null || true
  rm -rf "$BACKUP_APP" 2>/dev/null || true
  exit 0
else
  if [ -d "$BACKUP_APP" ]; then
    rm -rf "$TARGET_APP" 2>/dev/null || true
    mv "$BACKUP_APP" "$TARGET_APP" 2>/dev/null || true
  fi
  exit 1
fi
`;
}

function isDirWritable(dirPath) {
  try {
    fs.accessSync(dirPath, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function launchMacSwapAndRelaunch({
  pid,
  stagedAppPath,
  targetAppPath,
  workDir,
  spawnImpl = spawn,
  writableOverride = null
}) {
  const parentDir = path.dirname(targetAppPath);
  const writable =
    typeof writableOverride === 'boolean'
      ? writableOverride
      : isDirWritable(parentDir) && (!fs.existsSync(targetAppPath) || isDirWritable(targetAppPath));
  const scriptPath = path.join(workDir, 'apply-update.sh');
  fs.writeFileSync(scriptPath, buildMacSwapScript({ elevated: !writable }), { mode: 0o700 });

  const args = [scriptPath, String(pid), stagedAppPath, targetAppPath, workDir];
  if (!writable) {
    const helperPath = path.join(workDir, 'elevated-swap.sh');
    fs.writeFileSync(helperPath, buildMacElevatedHelperScript(), { mode: 0o700 });
    args.push(helperPath);
  }

  const child = spawnImpl('/bin/bash', args, {
    detached: true,
    stdio: 'ignore',
    cwd: os.tmpdir()
  });
  if (child && typeof child.unref === 'function') {
    child.unref();
  }
  return { scriptPath, elevated: !writable };
}

function resolveWindowsPowerShellPath() {
  if (process.env.SystemRoot) {
    return path.win32.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  }
  return 'powershell.exe';
}

function buildWindowsUpdateScript({ isPortable = false } = {}) {
  if (isPortable) {
    return `$ErrorActionPreference = 'Stop'
$targetPid = [int]$env:QC_PID
$installer = $env:QC_INSTALLER
$targetExe = $env:QC_TARGET_EXE
$workDir = $env:QC_WORK_DIR
$backupExe = "$targetExe.old"

for ($i = 0; $i -lt 150; $i++) {
  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 200
}

$backedUp = $false
$swapped = $false
for ($try = 0; $try -lt 25; $try++) {
  try {
    if (-not $backedUp -and (Test-Path -LiteralPath $targetExe)) {
      if (Test-Path -LiteralPath $backupExe) { Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue }
      Move-Item -LiteralPath $targetExe -Destination $backupExe -Force
      $backedUp = $true
    }
    Copy-Item -LiteralPath $installer -Destination $targetExe -Force
    $swapped = $true
    break
  } catch {
    Start-Sleep -Milliseconds 400
  }
}

if (-not $swapped) {
  if ($backedUp -and (Test-Path -LiteralPath $backupExe) -and -not (Test-Path -LiteralPath $targetExe)) {
    Move-Item -LiteralPath $backupExe -Destination $targetExe -Force -ErrorAction SilentlyContinue
  }
  Remove-Item -LiteralPath $workDir -Recurse -Force -ErrorAction SilentlyContinue
  if ($targetExe -and (Test-Path -LiteralPath $targetExe)) {
    Start-Process -FilePath $targetExe
  }
  exit 1
}

Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue
Start-Process -FilePath $targetExe
Remove-Item -LiteralPath $workDir -Recurse -Force -ErrorAction SilentlyContinue
`;
  }

  return `$ErrorActionPreference = 'SilentlyContinue'
$targetPid = [int]$env:QC_PID
$installer = $env:QC_INSTALLER
$targetExe = $env:QC_TARGET_EXE
$workDir = $env:QC_WORK_DIR

for ($i = 0; $i -lt 150; $i++) {
  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 200
}

$proc = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
if (-not $proc -or $proc.ExitCode -ne 0) {
  Start-Process -FilePath $installer -Wait
}

if ($targetExe -and (Test-Path -LiteralPath $targetExe) -and -not (Get-Process -Name 'QuickCast' -ErrorAction SilentlyContinue)) {
  Start-Process -FilePath $targetExe
}

Remove-Item -LiteralPath $workDir -Recurse -Force -ErrorAction SilentlyContinue
`;
}

function launchWindowsUpdateAndRelaunch({
  pid,
  installerPath,
  currentExePath,
  workDir,
  isPortable = false,
  spawnImpl = spawn
}) {
  const scriptPath = path.join(workDir, 'apply-update.ps1');
  fs.writeFileSync(scriptPath, buildWindowsUpdateScript({ isPortable }), 'utf8');

  const child = spawnImpl(
    resolveWindowsPowerShellPath(),
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      cwd: os.tmpdir(),
      env: {
        ...process.env,
        QC_PID: String(pid),
        QC_INSTALLER: installerPath,
        QC_TARGET_EXE: currentExePath,
        QC_WORK_DIR: workDir
      }
    }
  );
  if (child && typeof child.unref === 'function') {
    child.unref();
  }
  return { scriptPath, isPortable };
}

async function downloadAndInstallUpdate({
  updateInfo,
  currentVersion = '1.2.5',
  repo = 'smedikon/QuickCast',
  requireChecksum = true,
  platform = process.platform,
  isPackaged = true,
  allowUnpackaged = false,
  execPath = process.execPath,
  portableExecutableFile = process.env.PORTABLE_EXECUTABLE_FILE || '',
  pid = process.pid,
  tmpBaseDir = os.tmpdir(),
  fetchImpl = globalThis.fetch,
  execFileImpl = execFile,
  spawnImpl = spawn,
  writableOverride = null,
  signal,
  onProgress = null,
  onReadyToQuit = null
} = {}) {
  const emit = (payload) => {
    if (typeof onProgress === 'function') {
      onProgress(payload);
    }
  };

  if (!isPackaged && !allowUnpackaged) {
    return {
      ok: false,
      error: 'Direct install requires a packaged QuickCast app. Use Release notes to download manually.'
    };
  }

  const asset = updateInfo && updateInfo.asset;
  if (!asset || !asset.downloadUrl || !isTrustedReleaseUrl(asset.downloadUrl, { repo })) {
    return {
      ok: false,
      error: 'No trusted installer asset found for this platform.'
    };
  }

  const safeName = path.basename(String(asset.name || 'quickcast-update'));
  const workDir = fs.mkdtempSync(path.join(tmpBaseDir, 'quickcast-update-'));
  const downloadPath = path.join(workDir, safeName);
  const userAgent = `QuickCast/${currentVersion}`;

  try {
    const versionLabel = updateInfo.latestVersion ? `v${updateInfo.latestVersion}` : 'update';
    emit({
      stage: 'downloading',
      pct: 0,
      downloadedBytes: 0,
      totalBytes: Number(asset.size) || 0,
      message: `Downloading ${versionLabel}...`
    });

    const dl = await downloadFileWithProgress({
      url: asset.downloadUrl,
      destPath: downloadPath,
      fetchImpl,
      userAgent,
      repo,
      signal,
      expectedBytes: asset.size,
      onProgress: (p) => {
        emit({
          ...p,
          message:
            p.totalBytes > 0
              ? `Downloading ${versionLabel} (${p.pct}%)...`
              : `Downloading ${versionLabel}...`
        });
      }
    });

    if (signal && signal.aborted) {
      const abortErr = new Error('Update cancelled.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }

    emit({ stage: 'verifying', pct: 100, message: 'Verifying SHA-256 checksum...' });
    const expectedSha = await fetchExpectedSha256({ asset, fetchImpl, userAgent, repo, signal });
    if (signal && signal.aborted) {
      const abortErr = new Error('Update cancelled.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (requireChecksum && !expectedSha) {
      throw new Error('Could not verify SHA-256 checksum for this release.');
    }
    if (expectedSha && dl.sha256 !== expectedSha) {
      throw new Error('Downloaded update failed SHA-256 integrity verification.');
    }

    if (platform === 'darwin') {
      emit({ stage: 'extracting', pct: 100, message: `Extracting ${versionLabel}...` });
      const { stagedAppPath } = await prepareMacUpdate({
        downloadedPath: downloadPath,
        kind: asset.kind,
        workDir,
        execFileImpl
      });
      const targetAppPath = resolveMacTargetAppPath(execPath);
      emit({ stage: 'installing', pct: 100, message: `Installing ${versionLabel} and relaunching...` });
      launchMacSwapAndRelaunch({
        pid,
        stagedAppPath,
        targetAppPath,
        workDir,
        spawnImpl,
        writableOverride
      });
    } else if (platform === 'win32') {
      const isPortable = asset.kind === 'win-portable' || Boolean(portableExecutableFile);
      const currentExePath = isPortable && portableExecutableFile ? portableExecutableFile : execPath;
      emit({ stage: 'installing', pct: 100, message: `Launching ${versionLabel} installer...` });
      launchWindowsUpdateAndRelaunch({
        pid,
        installerPath: downloadPath,
        currentExePath,
        workDir,
        isPortable,
        spawnImpl
      });
    } else {
      throw new Error(`Direct installation is not supported on ${platform}.`);
    }

    if (typeof onReadyToQuit === 'function') {
      onReadyToQuit();
    }

    return {
      ok: true,
      relaunching: true,
      version: updateInfo.latestVersion || '',
      sha256: dl.sha256,
      verified: Boolean(expectedSha)
    };
  } catch (err) {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {}
    if (err && err.name === 'AbortError') {
      return { ok: false, cancelled: true, error: 'Update download cancelled.' };
    }
    return { ok: false, error: (err && err.message) || 'Update failed.' };
  }
}

module.exports = {
  TRUSTED_CDN_HOSTS,
  TRUSTED_RELEASE_HOSTS,
  isTrustedReleaseUrl,
  isTrustedRepoPageUrl,
  parseAssetDigest,
  parseSha256Sums,
  selectUpdateAsset,
  fetchExpectedSha256,
  downloadFileWithProgress,
  resolveMacTargetAppPath,
  prepareMacUpdate,
  buildMacSwapScript,
  buildMacElevatedHelperScript,
  launchMacSwapAndRelaunch,
  resolveWindowsPowerShellPath,
  buildWindowsUpdateScript,
  launchWindowsUpdateAndRelaunch,
  downloadAndInstallUpdate
};
