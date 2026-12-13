// Turns untrusted input (storage, imported files) into valid settings (architecture 10.1).
// Unknown fields are dropped; wrong types fall back to the default; numbers are clamped.
import { defaultSettings, RANGES } from './defaults';
import { FONTS, THEMES, type CustomTheme, type NumberRange, type Settings } from './types';

type PlainObject = Record<string, unknown>;

const isPlainObject = (value: unknown): value is PlainObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const asObject = (value: unknown): PlainObject => (isPlainObject(value) ? value : {});

const limit = (value: number, range: NumberRange): number => Math.min(range.max, Math.max(range.min, value));

/**
 * Clamps to the range. A non-finite value (NaN, Infinity) gives the fallback, normally the
 * setting's default, never a range end: a broken value must not shrink text to the minimum.
 */
export function clamp(value: number, range: NumberRange, fallback: number): number {
  return Number.isFinite(value) ? limit(value, range) : fallback;
}

function readOptionalNumber(value: unknown, range: NumberRange): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? limit(value, range) : undefined;
}

function readNumber(value: unknown, range: NumberRange, fallback: number): number {
  return readOptionalNumber(value, range) ?? fallback;
}

/** null means "off" and is kept; anything else invalid falls back. */
function readNullableNumber(value: unknown, range: NumberRange, fallback: number | null): number | null {
  if (value === null) return null;
  return readOptionalNumber(value, range) ?? fallback;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function readOneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const isHexColour = (value: unknown): value is string => typeof value === 'string' && HEX_COLOUR.test(value);

function readCustomTheme(value: unknown): CustomTheme | undefined {
  if (!isPlainObject(value)) return undefined;
  const { background, text, link } = value;
  if (isHexColour(background) && isHexColour(text) && isHexColour(link)) {
    return { background, text, link };
  }
  return undefined;
}

export function parseSettings(input: unknown): Settings {
  const defaults = defaultSettings();
  const raw = asObject(input);
  const text = asObject(raw.text);
  const colour = asObject(raw.colour);
  const cleanup = asObject(raw.cleanup);
  const aids = asObject(raw.aids);

  const settings: Settings = {
    enabled: readBoolean(raw.enabled, defaults.enabled),
    text: {
      font: readOneOf(text.font, FONTS, defaults.text.font),
      sizePercent: readNumber(text.sizePercent, RANGES.sizePercent, defaults.text.sizePercent),
      weight: readNumber(text.weight, RANGES.weight, defaults.text.weight),
      spacing: readNumber(text.spacing, RANGES.spacing, defaults.text.spacing),
      spacingLinked: readBoolean(text.spacingLinked, defaults.text.spacingLinked),
      lineHeight: readNullableNumber(text.lineHeight, RANGES.lineHeight, defaults.text.lineHeight),
      maxLineWidthCh: readNullableNumber(text.maxLineWidthCh, RANGES.maxLineWidthCh, defaults.text.maxLineWidthCh),
      noJustify: readBoolean(text.noJustify, defaults.text.noJustify),
    },
    colour: {
      theme: readOneOf(colour.theme, THEMES, defaults.colour.theme),
      brightness: readNumber(colour.brightness, RANGES.brightness, defaults.colour.brightness),
      contrast: readNumber(colour.contrast, RANGES.contrast, defaults.colour.contrast),
      underlineLinks: readBoolean(colour.underlineLinks, defaults.colour.underlineLinks),
    },
    cleanup: {
      removeTextShadow: readBoolean(cleanup.removeTextShadow, defaults.cleanup.removeTextShadow),
      stopAnimations: readBoolean(cleanup.stopAnimations, defaults.cleanup.stopAnimations),
    },
    aids: { readingRuler: readBoolean(aids.readingRuler, defaults.aids.readingRuler) },
  };

  // Optional fields are left out when missing or invalid (exactOptionalPropertyTypes).
  const zoom = readOptionalNumber(text.siteZoomPercent, RANGES.siteZoomPercent);
  if (zoom !== undefined) settings.text.siteZoomPercent = zoom;
  const letter = readOptionalNumber(text.letterSpacingEm, RANGES.letterSpacingEm);
  if (letter !== undefined) settings.text.letterSpacingEm = letter;
  const word = readOptionalNumber(text.wordSpacingEm, RANGES.wordSpacingEm);
  if (word !== undefined) settings.text.wordSpacingEm = word;
  const custom = readCustomTheme(colour.custom);
  if (custom) settings.colour.custom = custom;
  // A custom theme without valid colours falls back to the site's own colours.
  if (settings.colour.theme === 'custom' && !custom) settings.colour.theme = 'site';

  return settings;
}
