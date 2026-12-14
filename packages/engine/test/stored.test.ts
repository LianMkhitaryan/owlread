import { describe, expect, it } from 'vitest';
import { emptyStoredData, isId, MAX_NAME_LENGTH, newItemMeta, normaliseHost, parseStoredData, touchItem } from '../src';

const meta = (id: string, updatedAt = 1000, deviceId = 'device-a1') => ({ id, updatedAt, deviceId });
const profile = (id: string, extra: object = {}) => ({ ...meta(id), name: 'Evening', settings: {}, ...extra });
const site = (id: string, extra: object = {}) => ({ ...meta(id), host: 'example.org', settings: {}, ...extra });

describe('parseStoredData', () => {
  it('gives empty data, all consents off, for non-object input (rule 3)', () => {
    for (const input of [undefined, null, 42, 'x', []]) {
      expect(parseStoredData(input, 1)).toEqual(emptyStoredData(1));
    }
    expect(emptyStoredData(1).consents).toEqual({ sync: false });
  });

  it('keeps valid profiles and validates their settings', () => {
    const data = parseStoredData(
      {
        activeProfileId: 'profile-1',
        profiles: [profile('profile-1', { preset: 'night', settings: { text: { sizePercent: 9999, bogus: 1 } } })],
      },
      1,
    );
    expect(data.activeProfileId).toBe('profile-1');
    expect(data.profiles).toEqual([
      { ...meta('profile-1'), name: 'Evening', preset: 'night', settings: { text: { sizePercent: 400 } } },
    ]);
  });

  it('drops items without a valid id, updatedAt or device id', () => {
    const bad = [
      profile('short'),
      profile('bad id!!'),
      { ...profile('profile-1'), updatedAt: -1 },
      { ...profile('profile-2'), updatedAt: 1.5 },
      { ...profile('profile-3'), updatedAt: '1000' },
      { ...profile('profile-4'), deviceId: undefined },
      'profile-5',
    ];
    expect(parseStoredData({ profiles: bad }, 1).profiles).toEqual([]);
  });

  it('trims and shortens names, and drops profiles without one', () => {
    const data = parseStoredData(
      {
        profiles: [
          profile('profile-1', { name: `  ${'x'.repeat(100)}  ` }),
          profile('profile-2', { name: '   ' }),
          profile('profile-3', { name: 42 }),
        ],
      },
      1,
    );
    expect(data.profiles.map((p) => p.name)).toEqual(['x'.repeat(MAX_NAME_LENGTH)]);
  });

  it('never cuts an emoji in half when shortening a name', () => {
    const name = `${'x'.repeat(MAX_NAME_LENGTH - 1)}🦉🦉`;
    const [parsed] = parseStoredData({ profiles: [profile('profile-1', { name })] }, 1).profiles;
    expect(parsed?.name).toBe(`${'x'.repeat(MAX_NAME_LENGTH - 1)}🦉`);
  });

  it('turns an unknown preset into none', () => {
    expect(parseStoredData({ profiles: [profile('profile-1', { preset: 'keratoconus' })] }, 1).profiles[0]?.preset).toBeNull();
  });

  it('has no active profile when the id is unknown or missing', () => {
    expect(parseStoredData({ activeProfileId: 'profile-9', profiles: [profile('profile-1')] }, 1).activeProfileId).toBeNull();
    expect(parseStoredData({ profiles: [profile('profile-1')] }, 1).activeProfileId).toBeNull();
  });

  it('keeps the newest copy of an item; the larger device id breaks ties (5)', () => {
    const data = parseStoredData(
      {
        profiles: [
          profile('profile-1', { name: 'Old', updatedAt: 1000 }),
          profile('profile-1', { name: 'New', updatedAt: 2000 }),
          profile('profile-1', { name: 'Older', updatedAt: 500 }),
          profile('profile-2', { name: 'Device A', deviceId: 'device-a1' }),
          profile('profile-2', { name: 'Device B', deviceId: 'device-b1' }),
        ],
      },
      1,
    );
    expect(data.profiles.map((p) => p.name)).toEqual(['New', 'Device B']);
  });

  it('keeps site overrides for every hostname a browser gives, in one form', () => {
    const hosts = ['news.example.org', 'localhost', '192.168.0.1', 'xn--bcher-kva.example', 'my_host.example', '[::1]', 'Example.COM.', 'a..b', '-a.org', 'a b.org', 'a.org/path', '[x]', ''];
    const data = parseStoredData({ sites: [...hosts.map((host, i) => site(`site-000${i}`, { host })), site('site-0099', { host: 42 }), 'junk'] }, 1);
    expect(data.sites.map((s) => s.host)).toEqual([
      'news.example.org',
      'localhost',
      '192.168.0.1',
      'xn--bcher-kva.example',
      'my_host.example',
      '[::1]',
      'example.com',
    ]);
  });

  it('normalises a host the same way for saving and loading', () => {
    expect(normaliseHost('News.Example.org.')).toBe('news.example.org');
    expect(normaliseHost('a b')).toBeUndefined();
  });

  it('reads wholeDomain as true only when it is true', () => {
    const data = parseStoredData(
      { sites: [site('site-0001', { host: 'a.org', wholeDomain: true }), site('site-0002', { host: 'b.org', wholeDomain: 'yes' })] },
      1,
    );
    expect(data.sites.map((s) => s.wholeDomain)).toEqual([true, false]);
  });

  it('keeps one override per host, the newest', () => {
    const data = parseStoredData(
      { sites: [site('site-0001', { updatedAt: 1000 }), site('site-0002', { updatedAt: 3000, settings: { enabled: false } })] },
      1,
    );
    expect(data.sites).toHaveLength(1);
    expect(data.sites[0]).toMatchObject({ id: 'site-0002', settings: { enabled: false } });
  });

  it('turns a consent on only for exactly true', () => {
    expect(parseStoredData({ consents: { sync: true } }, 1).consents.sync).toBe(true);
    for (const consents of [{ sync: 'true' }, { sync: 1 }, 'all', null]) {
      expect(parseStoredData({ consents }, 1).consents.sync).toBe(false);
    }
  });

  it('keeps consents off for an imported file (rule 3)', () => {
    expect(parseStoredData({ consents: { sync: true } }, 1, true).consents.sync).toBe(false);
  });

  it('ignores inherited and prototype keys', () => {
    const input = JSON.parse(
      '{"__proto__": {"consents": {"sync": true}}, "profiles": [{"__proto__": {"id": "profile-1", "updatedAt": 1, "deviceId": "device-a1", "name": "x"}}]}',
    );
    const data = parseStoredData(input, 1);
    expect(data.consents.sync).toBe(false);
    expect(data.profiles).toEqual([]);
    expect(parseStoredData(Object.create({ consents: { sync: true } }), 1).consents.sync).toBe(false);
  });
});

describe('sync fields', () => {
  it('creates item fields from an id, a time and a device id', () => {
    expect(newItemMeta('profile-1', 1000, 'device-a1')).toEqual({ id: 'profile-1', updatedAt: 1000, deviceId: 'device-a1' });
  });

  it('touches an item with the current time and device', () => {
    const item = { ...newItemMeta('profile-1', 1000, 'device-a1'), name: 'Evening' };
    expect(touchItem(item, 5000, 'device-b1')).toEqual({ id: 'profile-1', updatedAt: 5000, deviceId: 'device-b1', name: 'Evening' });
  });

  it('never goes back in time when the clock is behind (5)', () => {
    expect(touchItem(newItemMeta('profile-1', 9000, 'device-a1'), 5000, 'device-a1').updatedAt).toBe(9001);
  });

  it('never goes past the largest time a load accepts', () => {
    const touched = touchItem(newItemMeta('profile-1', Number.MAX_SAFE_INTEGER, 'device-a1'), 5000, 'device-a1');
    expect(touched.updatedAt).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseStoredData({ profiles: [{ ...touched, name: 'x', settings: {} }] }, 1).profiles).toHaveLength(1);
  });

  it('checks ids', () => {
    expect(isId('0b8f3c2e-5d1a-4c3b-9e7f-2a6d8c4b1e90')).toBe(true); // a randomUUID() value
    for (const id of ['abc', 'abc def12', 42, undefined, 'x'.repeat(65)]) expect(isId(id)).toBe(false);
  });
});
