'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');
const DOC_FILES = [
  'README.md',
  'docs/DOCUMENTATION.md',
  'docs/index.html',
  'docs/guide-mode.html',
  'GUIDE_MODE.md'
];

function collectInstallerLinks(rootDir, repo) {
  const urlToSources = new Map();
  const add = (url, relPath) => {
    if (!urlToSources.has(url)) urlToSources.set(url, new Set());
    urlToSources.get(url).add(relPath);
  };

  const directRegex = new RegExp(
    `https://github\\.com/${repo.replace('/', '\\/')}/releases/latest/download/QuickCast-[A-Za-z0-9._-]+\\.(?:dmg|zip|exe)`,
    'g'
  );
  const jsAssetRegex = /RELEASES_BASE\s*\+\s*'(QuickCast-[A-Za-z0-9._-]+\.(?:dmg|zip|exe))'/g;

  for (const relPath of DOC_FILES) {
    const fullPath = path.join(rootDir, relPath);
    if (!fs.existsSync(fullPath)) continue;
    const content = fs.readFileSync(fullPath, 'utf8');
    for (const match of content.matchAll(directRegex)) {
      add(match[0], relPath);
    }
    if (relPath === 'docs/index.html') {
      for (const match of content.matchAll(jsAssetRegex)) {
        add(`https://github.com/${repo}/releases/latest/download/${match[1]}`, relPath);
      }
    }
  }
  return urlToSources;
}

async function checkUrlStatus(url, version, fetchImpl = globalThis.fetch) {
  let res = await fetchImpl(url, {
    method: 'HEAD',
    redirect: 'follow',
    headers: { 'User-Agent': `QuickCast-Release-Check/${version}` }
  });
  if (res.status === 405 || res.status === 403) {
    const controller = new AbortController();
    res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': `QuickCast-Release-Check/${version}` },
      signal: controller.signal
    });
    controller.abort();
  }
  return res.status;
}

async function runSingleCheck({
  version,
  expectedTag,
  repo,
  rootDir,
  ghToken,
  fetchImpl,
  log,
  errorLog
}) {
  let failures = 0;
  const expectedAssets = [
    `QuickCast-${version}-universal.dmg`,
    `QuickCast-${version}-universal.zip`,
    `QuickCast-Setup-${version}.exe`,
    `QuickCast-Portable-${version}.exe`,
    'SHA256SUMS.txt'
  ];

  const apiHeaders = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `QuickCast-Release-Check/${version}`
  };
  if (ghToken) {
    apiHeaders.Authorization = `Bearer ${ghToken}`;
  }

  // 1. Check releases/latest tag, state, and attached assets
  const latestApiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
  try {
    const resp = await fetchImpl(latestApiUrl, { headers: apiHeaders });
    if (resp.status !== 200) {
      errorLog(`[FAIL] releases/latest HTTP ${resp.status} (${latestApiUrl})`);
      failures += 1;
    } else {
      const latestData = await resp.json();
      if (latestData.tag_name !== expectedTag) {
        errorLog(`[FAIL] releases/latest tag_name is "${latestData.tag_name}", expected "${expectedTag}"`);
        failures += 1;
      } else if (latestData.draft || latestData.prerelease) {
        errorLog(
          `[FAIL] releases/latest ${expectedTag} has draft=${latestData.draft}, prerelease=${latestData.prerelease}`
        );
        failures += 1;
      } else {
        log(`[PASS] releases/latest is ${latestData.tag_name} (${latestData.html_url})`);
      }

      const assetMap = new Map((latestData.assets || []).map((a) => [a.name, a]));
      for (const name of expectedAssets) {
        const asset = assetMap.get(name);
        if (!asset) {
          errorLog(`[FAIL] Missing asset on ${latestData.tag_name}: ${name}`);
          failures += 1;
        } else if (!Number(asset.size)) {
          errorLog(`[FAIL] Asset ${name} has size ${asset.size}`);
          failures += 1;
        } else {
          log(`[PASS] Asset attached: ${name} (${asset.size} bytes)`);
        }
      }
    }
  } catch (err) {
    errorLog(`[FAIL] Error querying ${latestApiUrl}: ${err.message}`);
    failures += 1;
  }

  // 2. Check every expected asset /releases/latest/download/<name> AND every doc installer link returns HTTP 200
  const links = collectInstallerLinks(rootDir, repo);
  for (const name of expectedAssets) {
    const assetUrl = `https://github.com/${repo}/releases/latest/download/${name}`;
    if (!links.has(assetUrl)) links.set(assetUrl, new Set());
    links.get(assetUrl).add('release-asset');
  }

  for (const [url, sources] of links.entries()) {
    try {
      const status = await checkUrlStatus(url, version, fetchImpl);
      const srcList = Array.from(sources).join(', ');
      if (status === 200) {
        log(`[PASS] HTTP 200: ${url} (${srcList})`);
      } else {
        errorLog(`[FAIL] HTTP ${status}: ${url} (${srcList})`);
        failures += 1;
      }
    } catch (err) {
      errorLog(`[FAIL] Request error for ${url}: ${err.message}`);
      failures += 1;
    }
  }

  return failures;
}

async function runLiveReleaseCheck({
  expectedTag = '',
  retrySeconds = 0,
  intervalSeconds = 10,
  fetchImpl = globalThis.fetch,
  sleepImpl = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = console.log,
  errorLog = console.error,
  repo = process.env.QUICKCAST_REPO || 'smedikon/QuickCast',
  ghToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '',
  rootDir = DEFAULT_ROOT_DIR
} = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const version = pkg.version;

  if (!version) {
    errorLog('[FAIL] package.json is missing a "version" field.');
    return { ok: false, attempts: 0, failures: 1, version: '' };
  }

  const resolvedTag = expectedTag || `v${version}`;
  if (resolvedTag !== `v${version}`) {
    errorLog(`[FAIL] Expected tag "${resolvedTag}" does not match package.json version "v${version}".`);
    return { ok: false, attempts: 0, failures: 1, version };
  }

  const retryMs = Math.max(0, Number(retrySeconds) || 0) * 1000;
  const intervalMs = Math.max(0, Number(intervalSeconds) || 10) * 1000;
  const deadline = Date.now() + retryMs;
  let attempts = 0;
  let lastFailures = 0;

  while (true) {
    attempts += 1;
    log(`=== QuickCast Live Release Check (expected ${resolvedTag}, attempt ${attempts}) ===`);
    lastFailures = await runSingleCheck({
      version,
      expectedTag: resolvedTag,
      repo,
      rootDir,
      ghToken,
      fetchImpl,
      log,
      errorLog
    });

    if (lastFailures === 0) {
      log(`=== Live release check PASSED for ${resolvedTag} ===`);
      return { ok: true, attempts, failures: 0, version };
    }

    if (Date.now() >= deadline) {
      errorLog(`=== Live release check FAILED (${lastFailures} failure(s)) ===`);
      errorLog(
        `Rollback command: gh release delete ${resolvedTag} --yes && git push --delete origin ${resolvedTag}`
      );
      return { ok: false, attempts, failures: lastFailures, version };
    }

    log(`Retrying in ${Math.round(intervalMs / 1000)}s for GitHub API propagation...`);
    await sleepImpl(intervalMs);
  }
}

function parseArgs(argv) {
  const out = { expectedTag: '', retrySeconds: 0, intervalSeconds: 10 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--expected-tag' && argv[i + 1]) {
      out.expectedTag = argv[i + 1];
      i += 1;
    } else if (a === '--retry-seconds' && argv[i + 1]) {
      out.retrySeconds = Number(argv[i + 1]) || 0;
      i += 1;
    } else if (a === '--interval-seconds' && argv[i + 1]) {
      out.intervalSeconds = Number(argv[i + 1]) || 10;
      i += 1;
    }
  }
  return out;
}

if (require.main === module) {
  const opts = parseArgs(process.argv.slice(2));
  runLiveReleaseCheck(opts)
    .then((res) => {
      if (!res.ok) process.exit(1);
    })
    .catch((err) => {
      console.error('[FAIL] Unexpected error:', err);
      process.exit(1);
    });
}

module.exports = {
  collectInstallerLinks,
  checkUrlStatus,
  runLiveReleaseCheck,
  parseArgs
};
