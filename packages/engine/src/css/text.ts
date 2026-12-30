// Text stage CSS (architecture 6.2): one static stylesheet, switched on per feature by a token in the
// root's data-owlread attribute, with values in CSS variables on the root. Removing the attribute and the
// variables removes every change. Text size uses CSS zoom on the outermost text containers
// (docs/spikes/02-text-size.md).
import { RANGES } from '../settings/defaults';
import type { Font, Settings } from '../settings/types';

/** Root attribute that holds the active feature tokens. */
export const ROOT_ATTRIBUTE = 'data-owlread';

export const TEXT_FEATURES = ['size', 'font', 'letter-spacing', 'word-spacing', 'line-height', 'width', 'no-justify'] as const;
export type TextFeature = (typeof TEXT_FEATURES)[number];

export const TEXT_VARIABLES = [
  '--owlread-zoom',
  '--owlread-font',
  '--owlread-letter-spacing',
  '--owlread-word-spacing',
  '--owlread-line-height',
  '--owlread-max-width',
] as const;
export type TextVariable = (typeof TEXT_VARIABLES)[number];

export interface TextStyle {
  features: TextFeature[];
  variables: Partial<Record<TextVariable, string>>;
}

// Block-level elements that hold running text.
const CONTAINER_TAGS = ['p', 'li', 'dd', 'dt', 'td', 'th', 'blockquote', 'figcaption', 'caption'];
const CONTAINERS = [...CONTAINER_TAGS, 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'label', 'pre', 'summary', 'legend'].join(',');
// Paragraph-like text, where a line-width limit helps.
const PROSE = 'p,li,dd,dt,blockquote,figcaption';
// Icon fonts and code keep their own font and spacing (6.2). Letter spacing also turns off the
// ligatures that some icon fonts need. Common icon class names; site fixes (6.5) can add more.
const KEEP = [
  '[class*="icon"]',
  '.fa',
  '[class^="fa-"]',
  '[class*=" fa-"]',
  '[class*="material-symbols"]',
  'pre',
  'code',
  'kbd',
  'samp',
  'tt',
  '[class*="code"]',
].join(',');

const root = (feature: TextFeature): string => `:root[${ROOT_ATTRIBUTE}~="${feature}"]`;
const on = (feature: TextFeature, selector: string): string => `${root(feature)} :is(${selector})`;
// Containers and everything inside them, so em values resolve at each element's own size.
const inside = (feature: TextFeature): string =>
  `${root(feature)} :is(${CONTAINERS}):not(${KEEP}), ${root(feature)} :is(${CONTAINERS}) :not(${KEEP})`;
const kept = (feature: TextFeature): string => `${root(feature)} :is(${CONTAINERS}) :is(${KEEP}), ${on(feature, CONTAINERS)}:is(${KEEP})`;

// Pure, so bundles that only use textStyle (the content script) leave the string out.
export const TEXT_CSS = /* @__PURE__ */ [
  // Outermost containers only, so nested ones don't compound.
  `${on('size', CONTAINERS)}:not(:is(${CONTAINERS}) *) { zoom: var(--owlread-zoom) !important; }`,
  // Set on containers and inherited; elements that set their own font-family (icons, code) keep it.
  `${on('font', CONTAINERS)}:not(${KEEP}) { font-family: var(--owlread-font) !important; }`,
  `${inside('letter-spacing')} { letter-spacing: var(--owlread-letter-spacing) !important; }`,
  `${kept('letter-spacing')} { letter-spacing: normal !important; }`,
  `${inside('word-spacing')} { word-spacing: var(--owlread-word-spacing) !important; }`,
  `${kept('word-spacing')} { word-spacing: normal !important; }`,
  `${on('line-height', CONTAINERS)} { line-height: var(--owlread-line-height) !important; }`,
  `${on('width', PROSE)} { max-width: var(--owlread-max-width) !important; }`,
  // Turns justified text into start-aligned text; centred and right-aligned text stay as they are.
  `${on('no-justify', CONTAINERS)} { text-justify: none !important; }`,
].join('\n');

const FONT_STACKS: Record<Exclude<Font, 'site'>, string> = {
  atkinson: '"Atkinson Hyperlegible", Verdana, sans-serif',
  verdana: 'Verdana, sans-serif',
  system: 'system-ui, sans-serif',
};

/** Rounds to avoid long float strings such as 0.30000000000000004. */
const cssNumber = (value: number): string => String(Math.round(value * 1000) / 1000);

/**
 * Feature tokens and variable values for resolved, validated settings.
 * Values that leave the page as it is turn their feature off. Per-site browser zoom is not CSS (6.1);
 * weight is not handled yet.
 */
export function textStyle(settings: Settings): TextStyle {
  const style: TextStyle = { features: [], variables: {} };
  if (!settings.enabled) return style;
  const text = settings.text;
  const add = (feature: TextFeature, values: TextStyle['variables']): void => {
    style.features.push(feature);
    Object.assign(style.variables, values);
  };

  if (text.sizePercent !== 100) add('size', { '--owlread-zoom': cssNumber(text.sizePercent / 100) });
  if (text.font !== 'site') add('font', { '--owlread-font': FONT_STACKS[text.font] });

  // Linked: one level scales both up to their range maximums, so word spacing grows with letter spacing (6.2).
  const letter = text.spacingLinked ? text.spacing * RANGES.letterSpacingEm.max : (text.letterSpacingEm ?? 0);
  const word = text.spacingLinked ? text.spacing * RANGES.wordSpacingEm.max : (text.wordSpacingEm ?? 0);
  // Each only when above 0, so the site's own spacing stays where the user set nothing.
  if (letter > 0) add('letter-spacing', { '--owlread-letter-spacing': `${cssNumber(letter)}em` });
  if (word > 0) add('word-spacing', { '--owlread-word-spacing': `${cssNumber(word)}em` });

  if (text.lineHeight !== null) add('line-height', { '--owlread-line-height': cssNumber(text.lineHeight) });
  if (text.maxLineWidthCh !== null) add('width', { '--owlread-max-width': `${cssNumber(text.maxLineWidthCh)}ch` });
  if (text.noJustify) add('no-justify', {});
  return style;
}
