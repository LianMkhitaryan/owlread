import { describe, expect, it } from 'vitest';
import { defaultSettings, parsePatch, parseSettings, RANGES, type Settings } from '../src';

const VALID: Settings = {
  enabled: false,
  text: {
    font: 'atkinson',
    sizePercent: 250,
    siteZoomPercent: 150,
    weight: 600,
    spacing: 0.5,
    spacingLinked: false,
    letterSpacingEm: 0.1,
    wordSpacingEm: 0.3,
    lineHeight: 1.8,
    maxLineWidthCh: 60,
    noJustify: true,
  },
  colour: { theme: 'dark-soft', brightness: 90, contrast: 110, underlineLinks: true },
  cleanup: { removeTextShadow: true, stopAnimations: true },
  aids: { readingRuler: true },
};

describe('defaultSettings', () => {
  it('leaves the page as it is, apart from avoiding thin text (6.6)', () => {
    expect(defaultSettings()).toEqual({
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
    });
  });

  it('returns a fresh object each time', () => {
    const a = defaultSettings();
    a.text.sizePercent = 200;
    expect(defaultSettings().text.sizePercent).toBe(100);
  });

  it('is within its own ranges', () => {
    expect(parseSettings(defaultSettings())).toEqual(defaultSettings());
  });
});

describe('parseSettings', () => {
  it('returns defaults for non-object input', () => {
    for (const input of [undefined, null, 42, 'x', [], true]) {
      expect(parseSettings(input)).toEqual(defaultSettings());
    }
  });

  it('keeps valid values', () => {
    expect(parseSettings(VALID)).toEqual(VALID);
  });

  it('clamps numbers to the bottom of each range', () => {
    const s = parseSettings({
      text: {
        sizePercent: 1,
        siteZoomPercent: 1,
        weight: 0,
        spacing: -1,
        letterSpacingEm: -1,
        wordSpacingEm: -1,
        lineHeight: 0,
        maxLineWidthCh: 5,
      },
      colour: { brightness: 0, contrast: 0 },
    });
    expect(s.text).toMatchObject({
      sizePercent: 50,
      siteZoomPercent: 30,
      weight: 100,
      spacing: 0,
      letterSpacingEm: 0,
      wordSpacingEm: 0,
      lineHeight: 1,
      maxLineWidthCh: 13,
    });
    expect(s.colour).toMatchObject({ brightness: 50, contrast: 50 });
  });

  it('clamps numbers to the top of each range', () => {
    const s = parseSettings({
      text: {
        sizePercent: 9999,
        siteZoomPercent: 9999,
        weight: 2000,
        spacing: 5,
        letterSpacingEm: 9,
        wordSpacingEm: 9,
        lineHeight: 10,
        maxLineWidthCh: 999,
      },
      colour: { brightness: 999, contrast: 999 },
    });
    expect(s.text).toMatchObject({
      sizePercent: 400,
      siteZoomPercent: 500,
      weight: 900,
      spacing: 1,
      letterSpacingEm: 0.5,
      wordSpacingEm: 1,
      lineHeight: 3,
      maxLineWidthCh: 200,
    });
    expect(s.colour).toMatchObject({ brightness: 150, contrast: 150 });
  });

  it('keeps the strongest text size and line height (never clamps "unusual" values)', () => {
    const s = parseSettings({ text: { sizePercent: RANGES.sizePercent.max, lineHeight: RANGES.lineHeight.max } });
    expect(s.text.sizePercent).toBe(400);
    expect(s.text.lineHeight).toBe(3);
  });

  it('falls back to defaults for wrong types, NaN and Infinity', () => {
    const s = parseSettings({
      enabled: 'yes',
      text: {
        font: 'comic-sans',
        sizePercent: '200',
        siteZoomPercent: '150',
        weight: NaN,
        spacing: Infinity,
        lineHeight: 'tall',
        maxLineWidthCh: {},
        noJustify: 1,
      },
      colour: { theme: 'neon', brightness: null, underlineLinks: 'true' },
      cleanup: 'all',
    });
    expect(s).toEqual(defaultSettings());
  });

  it('keeps the default text size for a broken number, never the minimum', () => {
    for (const sizePercent of [NaN, Infinity, -Infinity]) {
      expect(parseSettings({ text: { sizePercent } }).text.sizePercent).toBe(100);
    }
  });

  it('accepts null to turn line height and line width off', () => {
    const s = parseSettings({ text: { lineHeight: null, maxLineWidthCh: null } });
    expect(s.text.lineHeight).toBeNull();
    expect(s.text.maxLineWidthCh).toBeNull();
  });

  it('drops unknown fields', () => {
    const s = parseSettings({ extra: 1, text: { extra: 2 }, colour: { extra: 3 } }) as unknown as Record<string, unknown>;
    expect(s).not.toHaveProperty('extra');
    expect(s.text).not.toHaveProperty('extra');
    expect(s.colour).not.toHaveProperty('extra');
  });

  it('does not copy prototype-polluting keys', () => {
    const input = JSON.parse('{"__proto__": {"polluted": true}, "text": {"__proto__": {"polluted": true}}}');
    const s = parseSettings(input) as unknown as Record<string, unknown>;
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(s.polluted).toBeUndefined();
    expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
  });

  describe('custom theme', () => {
    const custom = { background: '#1e1e1e', text: '#e0e0e0', link: '#8ab4f8' };

    it('keeps valid #rrggbb colours', () => {
      const s = parseSettings({ colour: { theme: 'custom', custom } });
      expect(s.colour.theme).toBe('custom');
      expect(s.colour.custom).toEqual(custom);
    });

    it('rejects non-hex colours, so no CSS can be injected', () => {
      const s = parseSettings({ colour: { theme: 'custom', custom: { ...custom, text: 'red; } body { display: none' } } });
      expect(s.colour.custom).toBeUndefined();
      expect(s.colour.theme).toBe('site');
    });

    it('falls back to the site theme when custom colours are missing', () => {
      expect(parseSettings({ colour: { theme: 'custom' } }).colour.theme).toBe('site');
      expect(parseSettings({ colour: { theme: 'custom', custom: 'x' } }).colour.theme).toBe('site');
    });

    it('drops extra fields inside custom colours', () => {
      const s = parseSettings({ colour: { theme: 'custom', custom: { ...custom, extra: '#000000' } } });
      expect(s.colour.custom).toEqual(custom);
    });
  });
});

describe('parsePatch', () => {
  it('keeps only valid, known fields', () => {
    const patch = parsePatch({
      enabled: false,
      text: { sizePercent: 180, font: 'comic-sans', extra: 1 },
      colour: { brightness: 'dim' },
      unknown: { a: 1 },
    });
    expect(patch).toEqual({ enabled: false, text: { sizePercent: 180 } });
  });

  it('returns an empty patch for non-object input', () => {
    for (const input of [undefined, null, 42, 'x', []]) expect(parsePatch(input)).toEqual({});
  });

  it('clamps numbers and leaves out NaN, so a lower layer applies', () => {
    expect(parsePatch({ text: { sizePercent: 9999, lineHeight: NaN } })).toEqual({ text: { sizePercent: 400 } });
  });

  it('keeps null as "off"', () => {
    expect(parsePatch({ text: { lineHeight: null } })).toEqual({ text: { lineHeight: null } });
  });

  it('ignores inherited and prototype keys', () => {
    const input = JSON.parse('{"__proto__": {"enabled": false}, "text": {"__proto__": {"sizePercent": 300}}}');
    expect(parsePatch(input)).toEqual({});
    expect(parsePatch(Object.create({ enabled: false }))).toEqual({});
  });
});
