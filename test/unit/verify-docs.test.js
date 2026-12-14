'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  validateLightboxCss,
  validateLightboxHtmlOverrides
} = require('../../scripts/verify-docs-version');

const rootDir = path.resolve(__dirname, '../..');

const VALID_CSS = `
.img-enlarge-btn {
  display: inline-flex;
  opacity: 1;
}
.lightbox-body {
  padding: 12px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: 1 1 auto;
  min-height: 0;
}
.lightbox-img {
  max-width: 100%;
  max-height: 100%;
  min-width: 0;
  min-height: 0;
  width: auto;
  height: auto;
  object-fit: contain;
  display: block;
}
`;

test('verify-docs lightbox guard: live docs/site.css and Pages HTML files pass cleanly', () => {
  const siteCss = fs.readFileSync(path.join(rootDir, 'docs', 'site.css'), 'utf8');
  assert.deepEqual(validateLightboxCss(siteCss), []);

  for (const rel of ['docs/index.html', 'docs/guide-mode.html']) {
    const html = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.deepEqual(validateLightboxHtmlOverrides(html, rel), []);
  }
});

test('verify-docs lightbox guard: ignores CSS comments containing old rules', () => {
  const css = `/* previously .lightbox-img { max-width: none; } and overflow: auto */\n${VALID_CSS}`;
  assert.deepEqual(validateLightboxCss(css), []);
});

test('verify-docs lightbox guard: rejects max-width: none, max-height: none, and missing 100% constraints', () => {
  assert.ok(validateLightboxCss(VALID_CSS.replace('max-width: 100%;', 'max-width: none;')).length > 0);
  assert.ok(validateLightboxCss(VALID_CSS.replace('max-height: 100%;', 'max-height: none;')).length > 0);
  assert.ok(validateLightboxCss(VALID_CSS.replace('max-width: 100%;', '')).length > 0);
  assert.ok(validateLightboxCss(VALID_CSS.replace('object-fit: contain;', '')).length > 0);
});

test('verify-docs lightbox guard: catches comma-grouped, compound SVG, @media, and shorthand bypasses', () => {
  const bypassCases = [
    `${VALID_CSS}\n.lightbox-img, .other { max-width: none; }`,
    `${VALID_CSS}\n.lightbox-img.lightbox-img-svg { min-width: 1260px; }`,
    `${VALID_CSS}\n.lightbox-img.lightbox-img-svg { width: 1260px; }`,
    `${VALID_CSS}\n.lightbox-img.lightbox-img-svg { max-width: none; }`,
    `${VALID_CSS}\n#lightboxImg { max-width: none; }`,
    `${VALID_CSS}\n.lightbox-body img { max-width: none; }`,
    `${VALID_CSS}\n.lightbox-img { max-width: 2000px; }`,
    `${VALID_CSS}\n.lightbox-img { min-width: 1260px; }`,
    `${VALID_CSS}\n.lightbox-img { flex-shrink: 0; }`,
    `${VALID_CSS}\n.lightbox-img { flex: none; }`,
    `${VALID_CSS}\n.lightbox-img { flex: 0 0 auto; }`,
    `${VALID_CSS}\n@media (max-width: 640px) { .lightbox-img { max-width: none; } }`
  ];

  for (const css of bypassCases) {
    const errs = validateLightboxCss(css);
    assert.ok(errs.length > 0, `Expected guard to fail for CSS:\n${css}`);
  }
});

test('verify-docs lightbox guard: rejects .lightbox-body scrollbars, off-center alignment, or missing column flex', () => {
  assert.ok(validateLightboxCss(VALID_CSS.replace('overflow: hidden;', 'overflow: auto;')).length > 0);
  assert.ok(validateLightboxCss(`${VALID_CSS}\n.lightbox-body { overflow-y: visible; }`).length > 0);
  assert.ok(validateLightboxCss(VALID_CSS.replace('align-items: center;', 'align-items: flex-start;')).length > 0);
  assert.ok(validateLightboxCss(VALID_CSS.replace('justify-content: center;', 'justify-content: flex-start;')).length > 0);
  assert.ok(validateLightboxCss(VALID_CSS.replace('flex-direction: column;', '')).length > 0);
  assert.ok(validateLightboxCss(VALID_CSS.replace('min-height: 0;', '')).length > 0);
});

test('verify-docs lightbox guard: rejects inline <style> or style= lightbox overrides in docs HTML', () => {
  const withStyleTag = '<style>.lightbox-img { max-width: none; }</style><div class="lightbox-body"><img id="lightboxImg"></div>';
  assert.ok(validateLightboxHtmlOverrides(withStyleTag, 'docs/test.html').length > 0);

  const withInlineImg = '<div class="lightbox-body"><img id="lightboxImg" style="max-width: none;"></div>';
  assert.ok(validateLightboxHtmlOverrides(withInlineImg, 'docs/test.html').length > 0);

  const withInlineBody = '<div class="lightbox-body" style="overflow: auto;"><img id="lightboxImg"></div>';
  assert.ok(validateLightboxHtmlOverrides(withInlineBody, 'docs/test.html').length > 0);

  const clean = '<!-- <style>.lightbox-img { max-width: none; }</style> --><div class="lightbox-body"><img id="lightboxImg" class="lightbox-img"></div>';
  assert.deepEqual(validateLightboxHtmlOverrides(clean, 'docs/test.html'), []);
});
