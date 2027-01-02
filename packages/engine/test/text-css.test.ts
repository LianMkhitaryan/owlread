import { describe, expect, it } from 'vitest';
import { defaultSettings, resolveSettings, shadowTextCss, TEXT_CSS, TEXT_FEATURES, TEXT_VARIABLES, textStyle, type SettingsPatch } from '../src';

const styleFor = (patch: SettingsPatch) => textStyle(resolveSettings({ site: patch }).settings);

describe('textStyle', () => {
  it('changes nothing with the defaults (6.6)', () => {
    expect(textStyle(defaultSettings())).toEqual({ features: [], variables: {} });
  });

  it('changes nothing when Owlread is off for the site (6.5)', () => {
    expect(styleFor({ enabled: false, text: { sizePercent: 200, noJustify: true } })).toEqual({ features: [], variables: {} });
  });

  it('turns text size into a zoom factor', () => {
    expect(styleFor({ text: { sizePercent: 150 } })).toEqual({ features: ['size'], variables: { '--owlread-zoom': '1.5' } });
    expect(styleFor({ text: { sizePercent: 75 } }).variables['--owlread-zoom']).toBe('0.75');
  });

  it('ignores per-site browser zoom, which is not CSS (6.1)', () => {
    expect(styleFor({ text: { siteZoomPercent: 200 } }).features).toEqual([]);
  });

  it('thickens letters with an outline above normal weight, never below', () => {
    expect(styleFor({ text: { weight: 600 } })).toEqual({ features: ['weight'], variables: { '--owlread-stroke': '0.03em' } });
    expect(styleFor({ text: { weight: 900 } }).variables['--owlread-stroke']).toBe('0.075em');
    expect(styleFor({ text: { weight: 400 } }).features).toEqual([]);
    // Thinner than normal is clamped to normal (6.2).
    expect(styleFor({ text: { weight: 300 } }).features).toEqual([]);
  });

  it('sets a font stack with fallbacks', () => {
    expect(styleFor({ text: { font: 'atkinson' } }).variables['--owlread-font']).toBe('"Atkinson Hyperlegible", "Atkinson Hyperlegible Fallback", Verdana, sans-serif');
    expect(styleFor({ text: { font: 'verdana' } }).variables['--owlread-font']).toBe('Verdana, sans-serif');
    expect(styleFor({ text: { font: 'system' } }).variables['--owlread-font']).toBe('system-ui, sans-serif');
  });

  it('scales letter and word spacing together when linked', () => {
    expect(styleFor({ text: { spacing: 0.3 } }).features).toEqual(['letter-spacing', 'word-spacing']);
    expect(styleFor({ text: { spacing: 0.3 } }).variables).toEqual({
      '--owlread-letter-spacing': '0.15em',
      '--owlread-word-spacing': '0.3em',
    });
    expect(styleFor({ text: { spacing: 1 } }).variables).toMatchObject({ '--owlread-letter-spacing': '0.5em', '--owlread-word-spacing': '1em' });
  });

  it('uses separate letter and word spacing when not linked, leaving an unset one to the site', () => {
    const style = styleFor({ text: { spacing: 0.5, spacingLinked: false, letterSpacingEm: 0.1 } });
    expect(style).toEqual({ features: ['letter-spacing'], variables: { '--owlread-letter-spacing': '0.1em' } });
    expect(styleFor({ text: { spacingLinked: false, wordSpacingEm: 0.2 } }).features).toEqual(['word-spacing']);
    expect(styleFor({ text: { spacing: 0.5, spacingLinked: false } }).features).toEqual([]);
  });

  it('sets line height and line width only when they are on', () => {
    const style = styleFor({ text: { lineHeight: 1.8, maxLineWidthCh: 60 } });
    expect(style.features).toEqual(['line-height', 'width']);
    expect(style.variables).toEqual({ '--owlread-line-height': '1.8', '--owlread-max-width': '60ch' });
  });

  it('turns off justification without a variable', () => {
    expect(styleFor({ text: { noJustify: true } })).toEqual({ features: ['no-justify'], variables: {} });
  });

  it('writes short numbers', () => {
    expect(styleFor({ text: { spacing: 0.1 + 0.2 } }).variables['--owlread-letter-spacing']).toBe('0.15em');
  });
});

describe('TEXT_CSS', () => {
  it('has a rule for every feature and uses every variable', () => {
    for (const feature of TEXT_FEATURES) expect(TEXT_CSS).toContain(`[data-owlread~="${feature}"]`);
    for (const variable of TEXT_VARIABLES) expect(TEXT_CSS).toContain(`var(${variable})`);
  });

  it('uses only known variables', () => {
    const used = new Set([...TEXT_CSS.matchAll(/var\((--[a-z-]+)\)/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual([...TEXT_VARIABLES].sort());
  });

  it('zooms only the outermost text containers, so nested ones do not compound', () => {
    expect(TEXT_CSS).toMatch(/\[data-owlread~="size"\] :is\([^)]*\):not\(:is\([^)]*\) \*\) \{ zoom:/);
  });

  it('keeps icon fonts and code in their own font and spacing (6.2)', () => {
    const rule = (start: string) => TEXT_CSS.split('\n').find((line) => line.includes(start)) ?? '';
    expect(rule('font-family')).toMatch(/:not\([^)]*\.fa,[^)]*pre,code/);
    for (const property of ['letter-spacing', 'word-spacing']) {
      expect(rule(`{ ${property}: var`)).toContain(':not(');
      expect(rule(`{ ${property}: normal`)).toContain('[class*="material-symbols"]');
    }
  });

  it('sets spacing on everything inside containers, so em values follow each element\'s size', () => {
    expect(TEXT_CSS).toMatch(/\[data-owlread~="letter-spacing"\] :is\([^)]*\) :not\(/);
  });
});

describe('shadowTextCss', () => {
  it('has only the given features, with no root attribute to match (7)', () => {
    const css = shadowTextCss(['size', 'line-height']);
    expect(css).toContain('zoom: var(--owlread-zoom)');
    expect(css).toContain('line-height: var(--owlread-line-height)');
    expect(css).not.toContain('letter-spacing');
    expect(css).not.toContain('data-owlread');
  });

  it('keeps slotted page text from being zoomed twice, only when size is on', () => {
    expect(shadowTextCss(['size'])).toMatch(/slot::slotted\(:is\([^)]*\)\) \{ zoom: 1 !important; \}/);
    expect(shadowTextCss(['font'])).not.toContain('slotted');
  });

  it('lets icons and code at the top of a shadow root keep their own outline and spacing', () => {
    expect(shadowTextCss(['weight', 'letter-spacing'])).toMatch(/\{ -webkit-text-stroke: 0 !important; letter-spacing: normal !important; \}$/);
    expect(shadowTextCss(['size'])).not.toContain('-webkit-text-stroke');
  });

  it('is empty without features', () => {
    expect(shadowTextCss([])).toBe('');
  });

  it('has the same rules as the page stylesheet, without the root token', () => {
    const page = TEXT_CSS.split('\n').map((rule) => rule.replace(/:root\[data-owlread~="[a-z-]+"\] /g, ''));
    expect(shadowTextCss(TEXT_FEATURES).split('\n').slice(0, page.length)).toEqual(page);
  });
});
