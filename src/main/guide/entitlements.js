'use strict';

/**
 * Single entitlements seam where a future plan, license, or paywall plugs in.
 * Today Guide Mode is completely free and unlimited on all platforms.
 */
function canUseGuideMode() {
  return true;
}

/**
 * Returns active Guide Mode limits for the current environment.
 * Today all limits are unlimited.
 */
function limits() {
  return {
    maxGuides: Infinity,
    maxStepsPerGuide: Infinity,
    exportsEnabled: true,
    aiRoutesEnabled: true
  };
}

module.exports = {
  canUseGuideMode,
  limits
};
