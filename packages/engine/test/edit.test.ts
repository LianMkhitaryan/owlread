import { describe, expect, it } from 'vitest';
import { emptyStoredData, FIRST_PROFILE_NAME, updateProfile, updateSite, type EditContext, type StoredData } from '../src';

const context: EditContext = { now: 5000, deviceId: 'device-b2', newId: () => 'new-item-1' };
const old = { updatedAt: 1000, deviceId: 'device-a1' };

const withItems = (): StoredData => ({
  ...emptyStoredData(1),
  activeProfileId: 'profile-1',
  profiles: [
    { ...old, id: 'profile-1', name: 'Evening', preset: null, settings: { text: { lineHeight: 1.5 } } },
    { ...old, id: 'profile-2', name: 'Day', preset: null, settings: {} },
  ],
  sites: [
    { ...old, id: 'site-0001', host: 'example.org', wholeDomain: true, settings: { text: { sizePercent: 120 } } },
    { ...old, id: 'site-0002', host: 'other.com', wholeDomain: false, settings: {} },
  ],
});

describe('updateProfile', () => {
  it('merges the patch into the active profile and marks it changed on this device', () => {
    const data = withItems();
    const result = updateProfile(data, { text: { sizePercent: 150 } }, context);
    expect(result.profiles[0]).toEqual({
      id: 'profile-1',
      name: 'Evening',
      preset: null,
      updatedAt: 5000,
      deviceId: 'device-b2',
      settings: { text: { lineHeight: 1.5, sizePercent: 150 } },
    });
    expect(result.profiles[1]).toBe(data.profiles[1]);
    expect(data.profiles[0]?.settings).toEqual({ text: { lineHeight: 1.5 } });
  });

  it('creates and activates a first profile when none is active', () => {
    const result = updateProfile(emptyStoredData(1), { text: { sizePercent: 130 } }, context);
    expect(result.activeProfileId).toBe('new-item-1');
    expect(result.profiles).toEqual([
      { id: 'new-item-1', updatedAt: 5000, deviceId: 'device-b2', name: FIRST_PROFILE_NAME, preset: null, settings: { text: { sizePercent: 130 } } },
    ]);
  });

  it('clamps and drops invalid values', () => {
    const result = updateProfile(withItems(), { text: { sizePercent: 9000, bogus: 1 } } as never, context);
    expect(result.profiles[0]?.settings).toEqual({ text: { lineHeight: 1.5, sizePercent: 400 } });
  });
});

describe('updateSite', () => {
  it('changes an existing override and keeps its other settings and wholeDomain', () => {
    const data = withItems();
    const result = updateSite(data, 'Example.org.', { enabled: false }, context);
    expect(result.sites[0]).toEqual({
      id: 'site-0001',
      host: 'example.org',
      wholeDomain: true,
      updatedAt: 5000,
      deviceId: 'device-b2',
      settings: { enabled: false, text: { sizePercent: 120 } },
    });
    expect(result.sites[1]).toBe(data.sites[1]);
  });

  it('creates an override for exactly this host, not its whole domain', () => {
    const result = updateSite(withItems(), 'news.example.org', { enabled: false }, context);
    expect(result.sites[2]).toEqual({
      id: 'new-item-1',
      host: 'news.example.org',
      wholeDomain: false,
      updatedAt: 5000,
      deviceId: 'device-b2',
      settings: { enabled: false },
    });
  });

  it('returns the data unchanged for an invalid host', () => {
    const data = withItems();
    expect(updateSite(data, '', { enabled: false }, context)).toBe(data);
    expect(updateSite(data, 'not a host', { enabled: false }, context)).toBe(data);
  });
});
