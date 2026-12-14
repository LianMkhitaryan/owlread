import { describe, expect, it } from 'vitest';
import { emptyStoredData, layersFor, overridesFor, resolveSettings, type SiteOverride, type StoredData } from '../src';

const meta = { updatedAt: 1000, deviceId: 'device-a1' };
const site = (id: string, host: string, wholeDomain = false, settings = {}): SiteOverride => ({ ...meta, id, host, wholeDomain, settings });

describe('overridesFor', () => {
  const sites = [
    site('site-0001', 'example.org', true, { text: { sizePercent: 120 } }),
    site('site-0002', 'news.example.org', false),
    site('site-0003', 'deep.blog.example.org', false),
    site('site-0004', 'blog.example.org', true),
    site('site-0005', 'other.com', false),
  ];
  const ids = (host: string) => {
    const found = overridesFor(sites, host);
    return { domains: found.domains.map((d) => d.id), site: found.site?.id };
  };

  it('finds the exact override and the closest whole-domain override above it', () => {
    expect(ids('news.example.org')).toEqual({ domains: ['site-0001'], site: 'site-0002' });
    expect(ids('deep.blog.example.org')).toEqual({ domains: ['site-0001', 'site-0004'], site: 'site-0003' });
    expect(ids('shop.example.org')).toEqual({ domains: ['site-0001'], site: undefined });
  });

  it('uses a whole-domain override as the exact one on its own host', () => {
    expect(ids('example.org')).toEqual({ domains: [], site: 'site-0001' });
  });

  it('never matches a subdomain without wholeDomain, or a lookalike host', () => {
    expect(ids('www.other.com')).toEqual({ domains: [], site: undefined });
    expect(ids('badexample.org')).toEqual({ domains: [], site: undefined });
  });

  it('normalises the host first, and ignores an invalid one', () => {
    expect(ids('News.Example.org.')).toEqual({ domains: ['site-0001'], site: 'site-0002' });
    expect(overridesFor(sites, 'not a host')).toEqual({ domains: [] });
  });
});

describe('layersFor', () => {
  const data: StoredData = {
    ...emptyStoredData(1),
    activeProfileId: 'profile-1',
    profiles: [{ ...meta, id: 'profile-1', name: 'Evening', preset: null, settings: { text: { sizePercent: 150 } } }],
    sites: [site('site-0001', 'example.org', false, { enabled: false })],
  };
  // Owlread off for the whole domain, then a text size changed on one subdomain.
  const stacked: StoredData = {
    ...data,
    sites: [site('site-0001', 'example.org', true, { enabled: false }), site('site-0002', 'news.example.org', false, { text: { sizePercent: 200 } })],
  };

  it('gives the active profile and the matching site override', () => {
    expect(layersFor(data, 'example.org')).toEqual({ profile: { text: { sizePercent: 150 } }, site: { enabled: false } });
  });

  it('gives only the profile on other sites, and nothing without a profile', () => {
    expect(layersFor(data, 'other.com')).toEqual({ profile: { text: { sizePercent: 150 } } });
    expect(layersFor({ ...data, activeProfileId: null }, 'other.com')).toEqual({});
  });

  it('keeps a domain-wide off switch when a subdomain has its own override (5)', () => {
    const { settings, sources } = resolveSettings(layersFor(stacked, 'news.example.org'));
    expect(settings).toMatchObject({ enabled: false, text: { sizePercent: 200 } });
    expect(sources).toMatchObject({ enabled: 'domain', 'text.sizePercent': 'site' });
  });

  it('lets the subdomain turn Owlread back on for itself', () => {
    const on: StoredData = { ...stacked, sites: [stacked.sites[0]!, { ...stacked.sites[1]!, settings: { enabled: true } }] };
    expect(resolveSettings(layersFor(on, 'news.example.org')).settings.enabled).toBe(true);
    expect(resolveSettings(layersFor(on, 'shop.example.org')).settings.enabled).toBe(false);
  });

  it('stacks nested whole-domain overrides, so an outer off stays off below them', () => {
    const nested: StoredData = {
      ...data,
      sites: [
        site('site-0002', 'news.example.org', true, { text: { sizePercent: 200 } }),
        site('site-0001', 'example.org', true, { enabled: false, text: { sizePercent: 120, lineHeight: 1.5 } }),
      ],
    };
    const { settings, sources } = resolveSettings(layersFor(nested, 'a.news.example.org'));
    expect(settings).toMatchObject({ enabled: false, text: { sizePercent: 200, lineHeight: 1.5 } });
    expect(sources).toMatchObject({ enabled: 'domain', 'text.sizePercent': 'domain' });
  });

  it('never takes per-site browser zoom from a whole-domain override (6.1)', () => {
    const zoomed: StoredData = { ...data, sites: [site('site-0001', 'example.org', true, { text: { siteZoomPercent: 150 } })] };
    expect(resolveSettings(layersFor(zoomed, 'news.example.org')).settings.text.siteZoomPercent).toBeUndefined();
    expect(resolveSettings(layersFor(zoomed, 'example.org')).settings.text.siteZoomPercent).toBe(150);
  });

  it('feeds resolveSettings', () => {
    const { settings, sources } = resolveSettings(layersFor(data, 'example.org'));
    expect(settings).toMatchObject({ enabled: false, text: { sizePercent: 150 } });
    expect(sources).toMatchObject({ enabled: 'site', 'text.sizePercent': 'profile' });
  });
});
