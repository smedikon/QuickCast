'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { runLiveReleaseCheck, parseArgs } = require('../../scripts/check-release-live');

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
