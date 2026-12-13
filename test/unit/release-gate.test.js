'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  runLiveReleaseCheck,
  parseArgs,
  getHomebrewCaskUrl,
  parseHomebrewCaskVersion,
  checkHomebrewCask
} = require('../../scripts/check-release-live');

const rootDir = path.resolve(__dirname, '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;
const expectedTag = `v${version}`;

function makeAssets(ver) {
  return [
    { name: `QuickCast-${ver}-universal.dmg`, size: 200_000_000 },
    { name: `QuickCast-${ver}-universal.zip`, size: 195_000_000 },
    { name: `QuickCast-Setup-${ver}.exe`, size: 105_000_000 },
    { name: `QuickCast-Portable-${ver}.exe`, size: 98_000_000 },
    { name: 'SHA256SUMS.txt', size: 420 }
  ];
}

test('release-gate: parseArgs parses --expected-tag, --retry-seconds, and --interval-seconds', () => {
  const parsed = parseArgs(['--expected-tag', 'v2.0.2', '--retry-seconds', '120', '--interval-seconds', '10']);
  assert.equal(parsed.expectedTag, 'v2.0.2');
  assert.equal(parsed.retrySeconds, 120);
  assert.equal(parsed.intervalSeconds, 10);
});

test('release-gate: retries during API propagation and passes once expected tag, 5 assets, and 200 links resolve', async () => {
  let apiCalls = 0;
  const sleepCalls = [];
  const fetchImpl = async (url) => {
    if (url.includes('/releases/latest/download/')) {
      return { status: apiCalls >= 2 ? 200 : 404 };
    }
    if (url.endsWith('/releases/latest')) {
      apiCalls += 1;
      if (apiCalls === 1) {
        return {
          status: 200,
          json: async () => ({
            tag_name: 'v1.2.5',
            html_url: 'https://github.com/smedikon/QuickCast/releases/tag/v1.2.5',
            draft: false,
            prerelease: false,
            assets: []
          })
        };
      }
      return {
        status: 200,
        json: async () => ({
          tag_name: expectedTag,
          html_url: `https://github.com/smedikon/QuickCast/releases/tag/${expectedTag}`,
          draft: false,
          prerelease: false,
          assets: makeAssets(version)
        })
      };
    }
    return { status: 404 };
  };

  const res = await runLiveReleaseCheck({
    expectedTag,
    retrySeconds: 30,
    intervalSeconds: 5,
    fetchImpl,
    sleepImpl: async (ms) => {
      sleepCalls.push(ms);
    },
    log: () => {},
    errorLog: () => {}
  });

  assert.equal(res.ok, true);
  assert.equal(res.attempts, 2);
  assert.equal(res.failures, 0);
  assert.deepEqual(sleepCalls, [5000]);
});

test('release-gate: fails with rollback hint when retry window expires without propagation', async () => {
  const errors = [];
  const res = await runLiveReleaseCheck({
    expectedTag,
    retrySeconds: 0,
    intervalSeconds: 5,
    fetchImpl: async () => ({ status: 404 }),
    sleepImpl: async () => {},
    log: () => {},
    errorLog: (msg) => errors.push(msg)
  });

  assert.equal(res.ok, false);
  assert.equal(res.attempts, 1);
  assert.ok(res.failures > 0);
  assert.ok(errors.some((line) => line.includes(`gh release delete ${expectedTag}`)));
});

test('release-gate: fails immediately if --expected-tag does not match package.json version', async () => {
  let fetchCalled = false;
  const res = await runLiveReleaseCheck({
    expectedTag: 'v9.9.9',
    retrySeconds: 60,
    fetchImpl: async () => {
      fetchCalled = true;
      return { status: 200 };
    },
    sleepImpl: async () => {},
    log: () => {},
    errorLog: () => {}
  });

  assert.equal(res.ok, false);
  assert.equal(res.attempts, 0);
  assert.equal(fetchCalled, false);
});

test('release-gate: parseHomebrewCaskVersion extracts version from Casks/quickcast.rb and handles edge cases', () => {
  assert.equal(
    parseHomebrewCaskVersion('cask "quickcast" do\n  version "2.0.2"\n  sha256 "abc"\nend\n'),
    '2.0.2'
  );
  assert.equal(
    parseHomebrewCaskVersion("cask 'quickcast' do\n  # version '0.0.1'\n  version '1.2.5'\nend\n"),
    '1.2.5'
  );
  assert.equal(parseHomebrewCaskVersion('cask "quickcast" do\n  version "   "\nend\n'), null);
  assert.equal(parseHomebrewCaskVersion('cask "quickcast" do\n  version "2.0.2\'\nend\n'), null);
  assert.equal(parseHomebrewCaskVersion('cask "quickcast" do\n  sha256 "abc"\nend\n'), null);
  assert.equal(parseHomebrewCaskVersion(''), null);
  assert.equal(parseHomebrewCaskVersion(null), null);
});

test('release-gate: getHomebrewCaskUrl derives tap URL and normalizes whitespace/slashes', () => {
  assert.equal(
    getHomebrewCaskUrl('smedikon/QuickCast', ''),
    'https://raw.githubusercontent.com/smedikon/homebrew-tap/main/Casks/quickcast.rb'
  );
  assert.equal(
    getHomebrewCaskUrl('smedikon/QuickCast', '   '),
    'https://raw.githubusercontent.com/smedikon/homebrew-tap/main/Casks/quickcast.rb'
  );
  assert.equal(
    getHomebrewCaskUrl('smedikon/QuickCast', 'custom-org/homebrew-tap/'),
    'https://raw.githubusercontent.com/custom-org/homebrew-tap/main/Casks/quickcast.rb'
  );
  assert.equal(
    getHomebrewCaskUrl('otherorg/QuickCast', ''),
    'https://raw.githubusercontent.com/otherorg/homebrew-tap/main/Casks/quickcast.rb'
  );
});

test('release-gate: passes Homebrew cask check when Casks/quickcast.rb matches latest GitHub Release', async () => {
  const logs = [];
  const errors = [];
  const fetchImpl = async (url) => {
    if (url.includes('/releases/latest/download/')) {
      return { status: 200 };
    }
    if (url.endsWith('/releases/latest')) {
      return {
        status: 200,
        json: async () => ({
          tag_name: expectedTag,
          html_url: `https://github.com/smedikon/QuickCast/releases/tag/${expectedTag}`,
          draft: false,
          prerelease: false,
          assets: makeAssets(version)
        })
      };
    }
    if (url.endsWith('/smedikon/homebrew-tap/main/Casks/quickcast.rb')) {
      return {
        status: 200,
        text: async () => `cask "quickcast" do\n  version "${version}"\n  sha256 "abc"\nend\n`
      };
    }
    return { status: 404 };
  };

  const res = await runLiveReleaseCheck({
    expectedTag,
    retrySeconds: 0,
    fetchImpl,
    sleepImpl: async () => {},
    log: (msg) => logs.push(msg),
    errorLog: (msg) => errors.push(msg)
  });

  assert.equal(res.ok, true);
  assert.equal(res.failures, 0);
  assert.equal(res.homebrewCask.status, 'current');
  assert.equal(res.homebrewCask.stale, false);
  assert.equal(res.homebrewCask.caskVersion, version);
  assert.equal(res.homebrewCask.releaseVersion, version);
  assert.equal(errors.length, 0);
  assert.ok(logs.some((line) => line.includes('[PASS]') && line.includes('Homebrew cask') && line.includes(version)));
});

test('release-gate: reports HOMEBREW CASK STALE naming both versions without triggering rollback', async () => {
  const logs = [];
  const errors = [];
  const fetchImpl = async (url) => {
    if (url.includes('/releases/latest/download/')) {
      return { status: 200 };
    }
    if (url.endsWith('/releases/latest')) {
      return {
        status: 200,
        json: async () => ({
          tag_name: expectedTag,
          html_url: `https://github.com/smedikon/QuickCast/releases/tag/${expectedTag}`,
          draft: false,
          prerelease: false,
          assets: makeAssets(version)
        })
      };
    }
    if (url.endsWith('/smedikon/homebrew-tap/main/Casks/quickcast.rb')) {
      return {
        status: 200,
        text: async () => 'cask "quickcast" do\n  version "1.2.5"\n  sha256 "old"\nend\n'
      };
    }
    return { status: 404 };
  };

  const res = await runLiveReleaseCheck({
    expectedTag,
    retrySeconds: 0,
    fetchImpl,
    sleepImpl: async () => {},
    log: (msg) => logs.push(msg),
    errorLog: (msg) => errors.push(msg)
  });

  assert.equal(res.ok, true);
  assert.equal(res.failures, 0);
  assert.equal(res.homebrewCask.status, 'stale');
  assert.equal(res.homebrewCask.stale, true);
  assert.equal(res.homebrewCask.caskVersion, '1.2.5');
  assert.equal(res.homebrewCask.releaseVersion, version);
  assert.ok(
    errors.some(
      (line) => line.includes('HOMEBREW CASK STALE') && line.includes('1.2.5') && line.includes(version)
    )
  );
  assert.ok(!errors.some((line) => line.includes('gh release delete')));
  assert.ok(!logs.some((line) => line.includes('gh release delete')));
});

test('release-gate: checkHomebrewCask handles HTTP errors, network errors, and unparseable cask files cleanly', async () => {
  const httpErrors = [];
  const httpRes = await checkHomebrewCask({
    latestReleaseVersion: 'v2.0.2',
    repo: 'smedikon/QuickCast',
    fetchImpl: async () => ({ status: 503 }),
    log: () => {},
    errorLog: (msg) => httpErrors.push(msg)
  });
  assert.equal(httpRes.status, 'error');
  assert.equal(httpRes.stale, false);
  assert.ok(httpErrors.some((line) => line.includes('HTTP 503')));

  const netErrors = [];
  const netRes = await checkHomebrewCask({
    latestReleaseVersion: 'v2.0.2',
    repo: 'smedikon/QuickCast',
    fetchImpl: async () => {
      throw new Error('ECONNRESET');
    },
    log: () => {},
    errorLog: (msg) => netErrors.push(msg)
  });
  assert.equal(netRes.status, 'error');
  assert.equal(netRes.stale, false);
  assert.ok(netErrors.some((line) => line.includes('ECONNRESET')));

  const parseErrors = [];
  const parseRes = await checkHomebrewCask({
    latestReleaseVersion: 'v2.0.2',
    repo: 'smedikon/QuickCast',
    fetchImpl: async () => ({ status: 200, text: async () => 'cask "quickcast" do\nend\n' }),
    log: () => {},
    errorLog: (msg) => parseErrors.push(msg)
  });
  assert.equal(parseRes.status, 'error');
  assert.equal(parseRes.stale, false);
  assert.ok(parseErrors.some((line) => line.includes('parse version')));

  const skipErrors = [];
  const skipRes = await checkHomebrewCask({
    latestReleaseVersion: '',
    repo: 'smedikon/QuickCast',
    fetchImpl: async () => {
      throw new Error('should not fetch when latest release is unavailable');
    },
    log: () => {},
    errorLog: (msg) => skipErrors.push(msg)
  });
  assert.equal(skipRes.status, 'skipped');
  assert.equal(skipRes.stale, false);
  assert.ok(skipErrors.some((line) => line.includes('SKIPPED')));

  const customTagLogs = [];
  const customTagRes = await checkHomebrewCask({
    latestReleaseVersion: 'v2.0.1',
    repo: 'smedikon/QuickCast',
    fetchImpl: async () => ({
      status: 200,
      text: async () => 'cask "quickcast" do\n  version "2.0.1"\nend\n'
    }),
    log: (msg) => customTagLogs.push(msg),
    errorLog: () => {}
  });
  assert.equal(customTagRes.status, 'current');
  assert.equal(customTagRes.releaseVersion, '2.0.1');
  assert.ok(customTagLogs.some((line) => line.includes('2.0.1')));
});

test('release-gate: surfaces Homebrew cask check errors in summary without rollback and still reports staleness on release failure', async () => {
  const errSummaryLogs = [];
  const errSummaryErrors = [];
  const caskErrorRes = await runLiveReleaseCheck({
    expectedTag,
    retrySeconds: 0,
    fetchImpl: async (url) => {
      if (url.includes('/releases/latest/download/')) return { status: 200 };
      if (url.endsWith('/releases/latest')) {
        return {
          status: 200,
          json: async () => ({
            tag_name: expectedTag,
            html_url: `https://github.com/smedikon/QuickCast/releases/tag/${expectedTag}`,
            draft: false,
            prerelease: false,
            assets: makeAssets(version)
          })
        };
      }
      if (url.endsWith('/smedikon/homebrew-tap/main/Casks/quickcast.rb')) {
        return { status: 503 };
      }
      return { status: 404 };
    },
    sleepImpl: async () => {},
    log: (msg) => errSummaryLogs.push(msg),
    errorLog: (msg) => errSummaryErrors.push(msg)
  });

  assert.equal(caskErrorRes.ok, true);
  assert.equal(caskErrorRes.homebrewCask.status, 'error');
  assert.ok(
    errSummaryLogs.some((line) => line.includes('HOMEBREW CASK CHECK WARNING') && line.includes('HTTP 503')),
    'Summary line should clearly surface Homebrew cask fetch/parse warnings'
  );
  assert.ok(!errSummaryErrors.some((line) => line.includes('gh release delete')));

  const failPathErrors = [];
  const failPathRes = await runLiveReleaseCheck({
    expectedTag,
    retrySeconds: 0,
    fetchImpl: async (url) => {
      if (url.endsWith('/releases/latest')) {
        return {
          status: 200,
          json: async () => ({
            tag_name: expectedTag,
            html_url: `https://github.com/smedikon/QuickCast/releases/tag/${expectedTag}`,
            draft: false,
            prerelease: false,
            assets: []
          })
        };
      }
      if (url.endsWith('/smedikon/homebrew-tap/main/Casks/quickcast.rb')) {
        return {
          status: 200,
          text: async () => 'cask "quickcast" do\n  version "1.2.5"\nend\n'
        };
      }
      return { status: 404 };
    },
    sleepImpl: async () => {},
    log: () => {},
    errorLog: (msg) => failPathErrors.push(msg)
  });

  assert.equal(failPathRes.ok, false);
  assert.equal(failPathRes.homebrewCask.status, 'stale');
  assert.equal(failPathRes.homebrewCask.stale, true);
  assert.ok(
    failPathErrors.some((line) => line.includes('HOMEBREW CASK STALE') && line.includes('1.2.5') && line.includes(version))
  );
});

test('release-gate: release.yml writes a visible GITHUB_STEP_SUMMARY warning when HOMEBREW_TAP_TOKEN is missing', () => {
  const workflowPath = path.join(rootDir, '.github/workflows/release.yml');
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  const stepMatch = workflow.match(
    /- name: Update Homebrew Tap cask\r?\n([\s\S]*?)(?=\r?\n\s+- name:|\r?\n\S|$)/
  );
  assert.ok(stepMatch, 'Missing Update Homebrew Tap cask step in release.yml');
  const stepBody = stepMatch[1];

  const runMatch = stepBody.match(/run:\s*\|\r?\n([\s\S]*)$/);
  assert.ok(runMatch, 'Missing run block in Update Homebrew Tap cask step');
  const runScript = runMatch[1]
    .split(/\r?\n/)
    .map((line) => line.replace(/^ {10}/, ''))
    .join('\n');

  const guardMatch = runScript.match(/if \[ -z "\$\{HOMEBREW_TAP_TOKEN:-\}" \]; then[\s\S]*?\nfi/);
  assert.ok(guardMatch, 'Missing empty HOMEBREW_TAP_TOKEN guard in Update Homebrew Tap cask step');
  const guardBlock = guardMatch[0];

  const summaryWriteIdx = guardBlock.indexOf('>> "$GITHUB_STEP_SUMMARY"');
  const exitIdx = guardBlock.indexOf('exit 0');
  assert.ok(
    summaryWriteIdx !== -1 && exitIdx !== -1 && summaryWriteIdx < exitIdx,
    'Missing-token guard must append a warning to "$GITHUB_STEP_SUMMARY" before exit 0'
  );
  assert.ok(
    guardBlock.includes('::warning'),
    'Missing-token guard must emit a GitHub Actions ::warning annotation'
  );
  assert.ok(
    guardBlock.includes('HOMEBREW_TAP_TOKEN secret not configured'),
    'Update Homebrew Tap cask step must keep the missing-token log line'
  );

  if (process.platform !== 'win32') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickcast-summary-test-'));
    const summaryFile = path.join(tmpDir, 'summary.md');
    try {
      const result = spawnSync('/bin/bash', ['-e', '-c', runScript], {
        env: {
          PATH: process.env.PATH,
          HOMEBREW_TAP_TOKEN: '',
          VERSION: expectedTag,
          GITHUB_REPOSITORY_OWNER: 'smedikon',
          GITHUB_STEP_SUMMARY: summaryFile
        },
        encoding: 'utf8'
      });
      assert.equal(result.status, 0, `Expected exit 0, got ${result.status}: ${result.stderr}`);
      assert.ok(result.stdout.includes('::warning'), 'Expected ::warning annotation on stdout');
      assert.ok(
        result.stdout.includes('HOMEBREW_TAP_TOKEN secret not configured'),
        'Expected missing-token log line on stdout'
      );
      const summary = fs.readFileSync(summaryFile, 'utf8');
      assert.ok(summary.includes('[!WARNING]'), 'Expected [!WARNING] alert in GITHUB_STEP_SUMMARY');
      assert.ok(summary.includes('HOMEBREW_TAP_TOKEN'), 'Expected secret name in GITHUB_STEP_SUMMARY');
      assert.ok(summary.includes('smedikon/homebrew-tap'), 'Expected tap repo in GITHUB_STEP_SUMMARY');
      assert.ok(summary.includes(expectedTag), 'Expected version in GITHUB_STEP_SUMMARY');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
});
