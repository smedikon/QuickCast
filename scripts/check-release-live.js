'use strict';

const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;
const repo = process.env.QUICKCAST_REPO || 'smedikon/QuickCast';

if (!version) {
  console.error('[FAIL] package.json is missing a "version" field.');
  process.exit(1);
}

const expectedAssets = [
  `QuickCast-${version}-universal.dmg`,
  `QuickCast-${version}-universal.zip`,
  `QuickCast-Setup-${version}.exe`,
  `QuickCast-Portable-${version}.exe`,
  'SHA256SUMS.txt'
];

const docFiles = [
  'README.md',
  'docs/DOCUMENTATION.md',
  'docs/index.html',
  'docs/guide-mode.html',
  'GUIDE_MODE.md'
];

function collectInstallerLinks() {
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

  for (const relPath of docFiles) {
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

async function checkUrlStatus(url) {
  let res = await fetch(url, {
    method: 'HEAD',
    redirect: 'follow',
    headers: { 'User-Agent': `QuickCast-Release-Check/${version}` }
  });
  if (res.status === 405 || res.status === 403) {
    const controller = new AbortController();
    res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': `QuickCast-Release-Check/${version}` },
      signal: controller.signal
    });
    controller.abort();
  }
  return res.status;
}

async function main() {
  let failures = 0;
  const ghToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  const apiHeaders = {
    Accept: 'application/vnd.github+json',
    'User-Agent': `QuickCast-Release-Check/${version}`
  };
  if (ghToken) {
    apiHeaders.Authorization = `Bearer ${ghToken}`;
  }

  console.log(`=== QuickCast Live Release Check (expected v${version}) ===`);

  // 1. Check releases/latest tag, state, and attached assets
  const latestApiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
  let latestData = null;
  try {
    const resp = await fetch(latestApiUrl, { headers: apiHeaders });
    if (resp.status !== 200) {
      console.error(`[FAIL] releases/latest HTTP ${resp.status} (${latestApiUrl})`);
      failures += 1;
    } else {
      latestData = await resp.json();
      const expectedTag = `v${version}`;
      if (latestData.tag_name !== expectedTag) {
        console.error(`[FAIL] releases/latest tag_name is "${latestData.tag_name}", expected "${expectedTag}"`);
        failures += 1;
      } else if (latestData.draft || latestData.prerelease) {
        console.error(
          `[FAIL] releases/latest ${expectedTag} has draft=${latestData.draft}, prerelease=${latestData.prerelease}`
        );
        failures += 1;
      } else {
        console.log(`[PASS] releases/latest is ${latestData.tag_name} (${latestData.html_url})`);
      }

      const assetMap = new Map((latestData.assets || []).map((a) => [a.name, a]));
      for (const name of expectedAssets) {
        const asset = assetMap.get(name);
        if (!asset) {
          console.error(`[FAIL] Missing asset on ${latestData.tag_name}: ${name}`);
          failures += 1;
        } else if (!Number(asset.size)) {
          console.error(`[FAIL] Asset ${name} has size ${asset.size}`);
          failures += 1;
        } else {
          console.log(`[PASS] Asset attached: ${name} (${asset.size} bytes)`);
        }
      }
    }
  } catch (err) {
    console.error(`[FAIL] Error querying ${latestApiUrl}: ${err.message}`);
    failures += 1;
  }

  // 2. Check every installer download link in README.md and docs pages returns HTTP 200
  const links = collectInstallerLinks();
  if (links.size === 0) {
    console.error('[FAIL] No installer download links found in README.md or docs pages.');
    failures += 1;
  } else {
    for (const [url, sources] of links.entries()) {
      try {
        const status = await checkUrlStatus(url);
        const srcList = Array.from(sources).join(', ');
        if (status === 200) {
          console.log(`[PASS] HTTP 200: ${url} (${srcList})`);
        } else {
          console.error(`[FAIL] HTTP ${status}: ${url} (${srcList})`);
          failures += 1;
        }
      } catch (err) {
        console.error(`[FAIL] Request error for ${url}: ${err.message}`);
        failures += 1;
      }
    }
  }

  if (failures > 0) {
    console.error(`=== Live release check FAILED (${failures} failure(s)) ===`);
    process.exit(1);
  }
  console.log(`=== Live release check PASSED for v${version} ===`);
}

main().catch((err) => {
  console.error('[FAIL] Unexpected error:', err);
  process.exit(1);
});
