'use strict';

const https = require('https');

/**
 * Compare two semver strings (with optional leading "v").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
function compareVersions(a, b) {
  const parse = (v) =>
    String(v || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);

  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Explicit user-triggered GitHub Releases check (zero automatic background calls).
 */
function checkLatestGitHubRelease(currentVersion, repo = 'smedikon/QuickCast') {
  return new Promise((resolve, reject) => {
    const req = https.get(
      `https://api.github.com/repos/${repo}/releases/latest`,
      {
        headers: {
          'User-Agent': `QuickCast/${currentVersion}`,
          Accept: 'application/vnd.github+json',
        },
        timeout: 8000,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk.toString('utf8');
        });
        res.on('end', () => {
          if (res.statusCode !== 200) {
            reject(new Error(`Update check returned HTTP ${res.statusCode}`));
            return;
          }
          try {
            const json = JSON.parse(raw);
            const latestTag = String(json.tag_name || '').trim();
            const latestVersion = latestTag.replace(/^v/i, '');
            const releaseUrl =
              typeof json.html_url === 'string' && json.html_url.startsWith(`https://github.com/${repo}`)
                ? json.html_url
                : `https://github.com/${repo}/releases/latest`;
            resolve({
              currentVersion: String(currentVersion || '1.0.0').replace(/^v/i, ''),
              latestVersion: latestVersion || String(currentVersion),
              updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
              releaseUrl,
            });
          } catch (err) {
            reject(err);
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Update check timed out.'));
    });
    req.on('error', reject);
  });
}

module.exports = {
  compareVersions,
  checkLatestGitHubRelease,
};
