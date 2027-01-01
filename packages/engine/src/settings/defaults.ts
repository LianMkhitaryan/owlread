import type { NumberRange, Settings } from './types';

// Wide ranges for strong needs; clamping only stops technically broken values (architecture 5).
export const RANGES = {
  sizePercent: { min: 50, max: 400 },
  // Browser zoom limits (Chrome 25 to 500, Firefox 30 to 500).
  siteZoomPercent: { min: 30, max: 500 },
  // Letter thickness on the CSS font-weight scale, from normal (400): thinner is never set (6.2).
  weight: { min: 400, max: 900 },
  spacing: { min: 0, max: 1 },
  letterSpacingEm: { min: 0, max: 0.5 },
  wordSpacingEm: { min: 0, max: 1 },
  lineHeight: { min: 1, max: 3 },
  // Never below 13 characters per line (6.2).
  maxLineWidthCh: { min: 13, max: 200 },
  // Proposed range, tuned when brightness and contrast are built; Dark Reader's typings allow 0 to 100+.
  brightness: { min: 50, max: 150 },
  contrast: { min: 50, max: 150 },
} as const satisfies Record<string, NumberRange>;

// Defaults stay light (6.6): no change to the page beyond avoiding thin text.
export function defaultSettings(): Settings {
  return {
    enabled: true,
    text: {
      font: 'site',
      sizePercent: 100,
      weight: 400,
      spacing: 0,
      spacingLinked: true,
      lineHeight: null,
      maxLineWidthCh: null,
      noJustify: false,
    },
    colour: { theme: 'site', brightness: 100, contrast: 100, underlineLinks: false },
    cleanup: { removeTextShadow: false, stopAnimations: false },
    aids: { readingRuler: false },
  };
}
