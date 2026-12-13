// Turns untrusted input (storage, imported files) into valid settings (architecture 10.1).
// Unknown fields are dropped, invalid values are left out (so the default or a lower layer
// applies, never a range end), and numbers are clamped.
import { applyPatch, fixCustomTheme } from './apply';
import { defaultSettings, RANGES } from './defaults';
import {
  FONTS,
  SETTINGS_GROUPS,
  THEMES,
  type CustomTheme,
  type NumberRange,
  type SettingPath,
  type Settings,
  type SettingsGroup,
  type SettingsPatch,
} from './types';

type PlainObject = Record<string, unknown>;
/** Returns the valid value, or undefined to leave the field out. */
type Reader = (value: unknown) => unknown;

export const isPlainObject = (value: unknown): value is PlainObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const asObject = (value: unknown): PlainObject => (isPlainObject(value) ? value : {});
export const ownValue = (source: PlainObject, key: string): unknown => (Object.hasOwn(source, key) ? source[key] : undefined);

const clampToRange = (value: number, range: NumberRange): number => Math.min(range.max, Math.max(range.min, value));

const readNumber =
  (range: NumberRange): Reader =>
  (value) =>
    typeof value === 'number' && Number.isFinite(value) ? clampToRange(value, range) : undefined;

/** null means "off" and is kept. */
const readNullableNumber = (range: NumberRange): Reader => {
  const readInRange = readNumber(range);
  return (value) => (value === null ? null : readInRange(value));
};

const readBoolean: Reader = (value) => (typeof value === 'boolean' ? value : undefined);

const readOneOf =
  (options: readonly string[]): Reader =>
  (value) =>
    typeof value === 'string' && options.includes(value) ? value : undefined;

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const isHexColour = (value: unknown): value is string => typeof value === 'string' && HEX_COLOUR.test(value);

const readCustomTheme: Reader = (value): CustomTheme | undefined => {
  if (!isPlainObject(value)) return undefined;
  const { background, text, link } = value;
  return isHexColour(background) && isHexColour(text) && isHexColour(link) ? { background, text, link } : undefined;
};

// One reader per field. The type check makes a new settings field fail to compile until it has a reader.
const FIELDS = {
  text: {
    font: readOneOf(FONTS),
    sizePercent: readNumber(RANGES.sizePercent),
    siteZoomPercent: readNumber(RANGES.siteZoomPercent),
    weight: readNumber(RANGES.weight),
    spacing: readNumber(RANGES.spacing),
    spacingLinked: readBoolean,
    letterSpacingEm: readNumber(RANGES.letterSpacingEm),
    wordSpacingEm: readNumber(RANGES.wordSpacingEm),
    lineHeight: readNullableNumber(RANGES.lineHeight),
    maxLineWidthCh: readNullableNumber(RANGES.maxLineWidthCh),
    noJustify: readBoolean,
  },
  colour: {
    theme: readOneOf(THEMES),
    custom: readCustomTheme,
    brightness: readNumber(RANGES.brightness),
    contrast: readNumber(RANGES.contrast),
    underlineLinks: readBoolean,
  },
  cleanup: { removeTextShadow: readBoolean, stopAnimations: readBoolean },
  aids: { readingRuler: readBoolean },
} satisfies { [G in SettingsGroup]: { [K in keyof Required<Settings[G]>]: Reader } };

/** Every setting path, for code that lists all settings (such as each value's layer). */
export const SETTING_PATHS: readonly SettingPath[] = [
  'enabled',
  ...SETTINGS_GROUPS.flatMap((group) => Object.keys(FIELDS[group]).map((key) => `${group}.${key}` as SettingPath)),
];

/** Validates a partial settings object: keeps only valid, known fields. */
export function parsePatch(input: unknown): SettingsPatch {
  const raw = asObject(input);
  const patch: PlainObject = {};
  const enabled = readBoolean(ownValue(raw, 'enabled'));
  if (enabled !== undefined) patch.enabled = enabled;
  for (const group of SETTINGS_GROUPS) {
    const source = asObject(ownValue(raw, group));
    const values: PlainObject = {};
    for (const [key, read] of Object.entries(FIELDS[group])) {
      const value = read(ownValue(source, key));
      if (value !== undefined) values[key] = value;
    }
    if (Object.keys(values).length > 0) patch[group] = values;
  }
  return patch as SettingsPatch;
}

export function parseSettings(input: unknown): Settings {
  const settings = defaultSettings();
  applyPatch(settings, parsePatch(input));
  fixCustomTheme(settings);
  return settings;
}
