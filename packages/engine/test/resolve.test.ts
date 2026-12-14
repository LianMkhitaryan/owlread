import { describe, expect, it } from 'vitest';
import { defaultSettings, resolveSettings, SETTING_PATHS } from '../src';

describe('resolveSettings', () => {
  it('gives the defaults, all from the default layer, when there are no layers', () => {
    const { settings, sources } = resolveSettings({});
    expect(settings).toEqual(defaultSettings());
    expect(sources['text.sizePercent']).toBe('default');
    expect(sources.enabled).toBe('default');
    expect(new Set(Object.values(sources))).toEqual(new Set(['default']));
  });

  it('lists a layer for every setting, optional ones included', () => {
    const { sources } = resolveSettings({});
    expect(Object.keys(sources).sort()).toEqual([...SETTING_PATHS].sort());
    expect(sources['text.siteZoomPercent']).toBe('default');
    expect(sources['colour.custom']).toBe('default');
  });

  it('takes per-site zoom only from the site layer (6.1)', () => {
    const fromOtherLayers = resolveSettings({
      preset: { text: { siteZoomPercent: 120 } },
      domain: { text: { siteZoomPercent: 150 } },
      profile: { text: { siteZoomPercent: 200, sizePercent: 150 } },
    });
    expect(fromOtherLayers.settings.text.siteZoomPercent).toBeUndefined();
    expect(fromOtherLayers.settings.text.sizePercent).toBe(150);
    expect(fromOtherLayers.sources['text.siteZoomPercent']).toBe('default');
  });

  it('validates raw layer data, such as values read from storage (10.1)', () => {
    const stored = JSON.parse('{"text": {"sizePercent": "huge", "font": "x;}body{display:none", "bogus": 1, "__proto__": {"polluted": true}}}');
    const { settings, sources } = resolveSettings({ site: stored });
    expect(settings).toEqual(defaultSettings());
    expect(Object.getPrototypeOf(settings.text)).toBe(Object.prototype);
    expect(sources).not.toHaveProperty('text.bogus');
  });

  it('applies preset, then profile, then whole domain, then site: last wins', () => {
    const { settings, sources } = resolveSettings({
      site: { text: { sizePercent: 300 } },
      domain: { text: { sizePercent: 250, maxLineWidthCh: 60 }, colour: { theme: 'light-soft' } },
      preset: { text: { sizePercent: 150, lineHeight: 1.6 }, colour: { theme: 'warm' } },
      profile: { text: { sizePercent: 200, maxLineWidthCh: 40 }, colour: { theme: 'dark-soft' } },
    });
    expect(settings.text).toMatchObject({ sizePercent: 300, lineHeight: 1.6, maxLineWidthCh: 60 });
    expect(settings.colour.theme).toBe('light-soft');
    expect(sources).toMatchObject({
      'text.sizePercent': 'site',
      'text.lineHeight': 'preset',
      'text.maxLineWidthCh': 'domain',
      'colour.theme': 'domain',
      'text.font': 'default',
    });
  });

  it('turns Owlread off for one site (per-site off switch, 6.5)', () => {
    const { settings, sources } = resolveSettings({ profile: { text: { sizePercent: 200 } }, site: { enabled: false } });
    expect(settings.enabled).toBe(false);
    expect(settings.text.sizePercent).toBe(200);
    expect(sources.enabled).toBe('site');
  });

  it('records optional fields set by a layer', () => {
    const { settings, sources } = resolveSettings({ site: { text: { siteZoomPercent: 150 } } });
    expect(settings.text.siteZoomPercent).toBe(150);
    expect(sources['text.siteZoomPercent']).toBe('site');
  });

  it('uses custom colours from a lower layer with a custom theme from a higher one', () => {
    const custom = { background: '#1e1e1e', text: '#e0e0e0', link: '#8ab4f8' };
    const { settings } = resolveSettings({ profile: { colour: { custom } }, site: { colour: { theme: 'custom' } } });
    expect(settings.colour).toMatchObject({ theme: 'custom', custom });
  });

  it('falls back to the site theme when no layer gives custom colours', () => {
    const { settings, sources } = resolveSettings({ site: { colour: { theme: 'custom' } } });
    expect(settings.colour.theme).toBe('site');
    expect(sources['colour.theme']).toBe('default');
  });

  it('does not change the layers it was given', () => {
    const profile = { text: { sizePercent: 200 } };
    resolveSettings({ profile, site: { text: { sizePercent: 300 } } });
    expect(profile).toEqual({ text: { sizePercent: 200 } });
  });

  it('never shares custom colours with a layer, so editing the result leaves the profile as it was', () => {
    const custom = { background: '#1e1e1e', text: '#e0e0e0', link: '#8ab4f8' };
    const { settings } = resolveSettings({ profile: { colour: { theme: 'custom', custom } } });
    const resolved = settings.colour.custom;
    expect(resolved).toEqual(custom);
    if (resolved) resolved.background = '#000000';
    expect(custom.background).toBe('#1e1e1e');
  });
});
