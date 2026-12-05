# Design: QuickCast

Locked design system derived from Hallmark **Console (`graphite` colourway)**, tuned for **Operate** mode (desktop capture utility & non-destructive media editor) with **Host Grotesk** and **Atkinson Hyperlegible Mono** self-hosted in `src/renderer/fonts/`.

## System
- **Genre**: `modern-minimal` (Operate mode)
- **Theme**: `Console` (`graphite` colourway, dealt `1/3`)
- **Authored Moment**: **Optical Tally and Timecode Gate** on the Recording Deck paired with a precision **Viewfinder Slate** empty state in the Recordings ledger.
- **Voice**: An engineering test bench kept by careful people — stepped graphite surfaces divided by `1px` seams, sentence-case UI labels, tabular figures for every measured readout, amber for the operator's action, cool instrument blue for hardware state, and tally red reserved strictly for active recording and Stop.

## Color Tokens

| Token | Value | Role | Contrast Notes |
| :--- | :--- | :--- | :--- |
| `--color-paper` | `#0F1115` | App canvas ground | Base surface |
| `--color-paper-2` | `#171A20` | Raised instrument panels & bays | +1 lightness step |
| `--color-paper-hover` | `#1E222A` | Interactive hover surface | +1.5 lightness step |
| `--color-paper-3` | `#090B0E` | Recessed wells, inputs, timecode gate, media stage | Deepest step |
| `--color-ink` | `#EFF1F5` | Primary headings, labels, active values | 15.4:1 on `--color-paper-2` |
| `--color-ink-2` | `#C8CDD6` | Secondary copy, descriptions, settings hints | 10.4:1 on `--color-paper-2` |
| `--color-muted` | `#969CA8` | Helper text, timestamps, field labels | 6.0:1 on `--color-paper-2` (WCAG AA pass) |
| `--color-rule` | `#2D3139` | `1px` structural seam & panel border | Hairline separator |
| `--color-rule-2` | `#4B505B` | Active border, secondary button border, divider | Strong interactive edge |
| `--color-accent` | `#F2B233` | Operator primary CTA (`Record`, `Export`) | 10.4:1 with `--color-accent-ink` |
| `--color-accent-hover` | `#F6C155` | Primary CTA hover | 11.8:1 with `--color-accent-ink` |
| `--color-accent-ink` | `#1D1405` | Text & icon on `--color-accent` | WCAG AAA |
| `--color-accent-soft` | `#2D2311` | Paused / amber status badge well | 9.0:1 with `--color-accent` text |
| `--color-focus` | `#F2B233` | Instant `2px` `:focus-visible` outline | 10.3:1 on `--color-paper` |
| `--color-cool` | `#68B5FA` | Instrument state, active toggles, camera ring, trim range | 8.3:1 on `--color-paper-2` |
| `--color-cool-ink` | `#09131E` | Text on filled `--color-cool` | 9.0:1 |
| `--color-cool-soft` | `#152233` | Active preset / selected chip / case badge fill | 7.5:1 with `--color-cool` text |
| `--color-tally` | `#C62828` | Active recording Stop button fill | 5.35:1 with `--color-ink` (WCAG AA pass) |
| `--color-tally-hover` | `#AD1F1F` | Stop button hover fill | 6.72:1 with `--color-ink` (WCAG AA pass) |
| `--color-tally-dot` | `#EF4444` | Optical tally indicator dot (recording only) | High-visibility signal |
| `--color-tally-soft` | `#2E1416` | Active recording badge well | 6.8:1 with `--color-ink` |

## Type Scale (`Host Grotesk` + `Atkinson Hyperlegible Mono`)

- **UI / Reading Face**: `'Host Grotesk', 'Segoe UI', system-ui, sans-serif` — sentence case, untracked on labels and body; `-0.02em` max tracking on display titles.
- **Measured Face**: `'Atkinson Hyperlegible Mono', Consolas, monospace` with `font-variant-numeric: tabular-nums slashed-zero` — used **only** for timers, timecodes, durations, file sizes, dimensions, Case IDs, and `<kbd>` hotkeys so digits never shift layout as they tick.

| Token | Size | Weight | Usage |
| :--- | :--- | :--- | :--- |
| `--text-countdown` | `40px` | `500` | Fullscreen 3-2-1 countdown numerals |
| `--text-timecode` | `28px` | `500` | Live timecode gate (`00:00`) |
| `--text-h1` | `20px` | `600` | View & modal titles |
| `--text-h2` | `16px` | `600` | Section titles (Presets, Recordings, Settings) |
| `--text-body` | `14px` | `400/500` | Controls, descriptions, list items |
| `--text-sm` | `13px` | `500` | Secondary buttons, field labels, metadata |
| `--text-xs` | `12px` | `500` | Badges, helper hints, `<kbd>` keys (minimum floor) |

## Spacing Rhythm (Strict 4px Scale)

- `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 20px`, `--space-6: 24px`, `--space-8: 32px`, `--space-10: 40px`, `--space-12: 48px`.
- Tight internal control gaps (`4px`–`8px`), bay cell padding (`16px`), section separation (`24px`).

## Radii & Elevation

- `--radius-panel: 10px` (unified workbench bays, editor stage, modals)
- `--radius-control: 6px` (buttons, inputs, selects, segmented switches, preset cards)
- `--radius-chip: 4px` (status tags, case badges, `<kbd>` chips, timeline blocks)
- `--radius-round: 9999px` (floating control bar pill, toggle switches, camera bubble)
- **Elevation**: Zero drop shadows on resting panels (contrast comes from `1px` `--color-rule` seams on stepped `--color-paper-2` / `--color-paper-3` surfaces). `--shadow-overlay: 0 16px 40px rgba(0, 0, 0, 0.55)` is reserved strictly for floating modals and overlays.

## Interactive States & Iconography

- Every interactive button, toggle, handle, and row implements `default`, `:hover`, `:focus-visible` (`2px solid var(--color-focus)` with `2px` offset, instant), `:active` (`translateY(1px)`), and `:disabled` (`opacity: 0.45`).
- All icons are inline `16x16` (or `14x14` in control bar) geometric SVGs with `stroke="currentColor"`, `stroke-width="1.5"`, `stroke-linecap="round"`, `stroke-linejoin="round"`. Zero emoji or raw Unicode glyph icons.
