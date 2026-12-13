# QuickCast Agent Rules

Every change in this repository is governed by [`CONTRIBUTING.md` -> Definition of Done — every change, every release](CONTRIBUTING.md#definition-of-done--every-change-every-release).

This rule is **binding on every change and every release**: all 9 items are mandatory, none are optional, and none need to be requested per task.

## Required Verification Gates

- `npm run lint`
- `npm test`
- `npm run test:acceptance`
- `npm run verify:docs`
- `ELECTRON_SMOKE_TEST=1 npx electron .`
- `npm run dist` (and `node scripts/check-release-live.js` after any tagged release)
