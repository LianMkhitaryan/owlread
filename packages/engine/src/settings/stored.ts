// What Owlread stores: profiles, per-site overrides and consents (architecture 5).
// Stored data and imported files are untrusted, so everything is validated here (10.1).
import { isPlainObject, ownValue, parsePatch } from './parse';
import type { SettingsPatch } from './types';

/** Preset ids, named by effect (5). Their values come with the presets themselves. */
export const PRESETS = ['comfort', 'sharper-text', 'extra-clear', 'large-print', 'night'] as const;
export type PresetId = (typeof PRESETS)[number];

/** Sync-ready item fields (5): a stable random id, when it last changed, and which device changed it. */
export interface ItemMeta {
  id: string;
  /** Milliseconds since 1970 (Date.now()). */
  updatedAt: number;
  deviceId: string;
}

export interface Profile extends ItemMeta {
  name: string;
  preset: PresetId | null;
  settings: SettingsPatch;
}

export interface SiteOverride extends ItemMeta {
  /** Lower-case hostname, such as "news.example.org". */
  host: string;
  /** Also applies to every subdomain of host. */
  wholeDomain: boolean;
  settings: SettingsPatch;
}

/** Everything that would leave the device checks its consent first; all off by default (rule 3). */
export interface Consents {
  sync: boolean;
}

export interface StoredData {
  schemaVersion: number;
  /** null: no profile, so only defaults and per-site overrides apply. */
  activeProfileId: string | null;
  profiles: Profile[];
  sites: SiteOverride[];
  consents: Consents;
}

export const MAX_NAME_LENGTH = 60;

const ID = /^[A-Za-z0-9_-]{8,64}$/;
// What URL.hostname gives: dot-separated labels of letters, digits, hyphens and underscores
// (punycode for other scripts), or an IPv6 address in brackets.
const HOST = /^(?=.{1,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)*|\[[0-9a-f:.]+\])$/;

/** A valid item or device id: 8 to 64 letters, digits, hyphens or underscores. */
export const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/**
 * The form a site override is stored under: lower case, without a trailing dot.
 * Use it when saving too, so the same site always gets the same key. Returns undefined for an invalid host.
 */
export function normaliseHost(host: string): string | undefined {
  const normal = host.toLowerCase().replace(/\.$/, '');
  return HOST.test(normal) ? normal : undefined;
}

/** Sync fields for a new profile or site override (5). The caller supplies a random id and the time. */
export function newItemMeta(id: string, now: number, deviceId: string): ItemMeta {
  return { id, updatedAt: now, deviceId };
}

/**
 * Marks an item as changed on this device (5). Never goes back in time, even if the clock does,
 * and never past the largest time readMeta accepts.
 */
export function touchItem<T extends ItemMeta>(item: T, now: number, deviceId: string): T {
  const updatedAt = Math.min(Number.MAX_SAFE_INTEGER, Math.max(now, item.updatedAt + 1));
  return { ...item, updatedAt, deviceId };
}

export function emptyStoredData(schemaVersion: number): StoredData {
  return { schemaVersion, activeProfileId: null, profiles: [], sites: [], consents: { sync: false } };
}

function readMeta(raw: Record<string, unknown>): ItemMeta | undefined {
  const id = ownValue(raw, 'id');
  const updatedAt = ownValue(raw, 'updatedAt');
  const deviceId = ownValue(raw, 'deviceId');
  return isId(id) && isTime(updatedAt) && isId(deviceId) ? { id, updatedAt, deviceId } : undefined;
}

function readProfile(value: unknown): Profile | undefined {
  if (!isPlainObject(value)) return undefined;
  const meta = readMeta(value);
  const rawName = ownValue(value, 'name');
  // Shortened by characters, not UTF-16 units, so an emoji is never cut in half.
  const name = typeof rawName === 'string' ? Array.from(rawName.trim()).slice(0, MAX_NAME_LENGTH).join('').trimEnd() : '';
  if (!meta || name === '') return undefined;
  const rawPreset = ownValue(value, 'preset');
  const preset = PRESETS.find((id) => id === rawPreset) ?? null;
  return { ...meta, name, preset, settings: parsePatch(ownValue(value, 'settings')) };
}

function readSite(value: unknown): SiteOverride | undefined {
  if (!isPlainObject(value)) return undefined;
  const meta = readMeta(value);
  const rawHost = ownValue(value, 'host');
  const host = typeof rawHost === 'string' ? normaliseHost(rawHost) : undefined;
  if (!meta || !host) return undefined;
  const wholeDomain = ownValue(value, 'wholeDomain') === true;
  return { ...meta, host, wholeDomain, settings: parsePatch(ownValue(value, 'settings')) };
}

/** The sync rule (5): newest updatedAt wins, then the larger device id. */
const isNewer = (a: ItemMeta, b: ItemMeta): boolean =>
  a.updatedAt !== b.updatedAt ? a.updatedAt > b.updatedAt : a.deviceId > b.deviceId;

/** Reads a list, dropping invalid items. */
const readItems = <T>(value: unknown, read: (item: unknown) => T | undefined): T[] =>
  (Array.isArray(value) ? value : []).map(read).filter((item): item is T => item !== undefined);

/** Keeps only the newest item for each key. */
function keepNewest<T extends ItemMeta>(items: T[], key: (item: T) => string): T[] {
  const kept = new Map<string, T>();
  for (const item of items) {
    const existing = kept.get(key(item));
    if (!existing || isNewer(item, existing)) kept.set(key(item), item);
  }
  return [...kept.values()];
}

const byId = (item: ItemMeta): string => item.id;

/**
 * Validates stored data already at schemaVersion.
 * fromFile: the data comes from an imported file, so its consents are ignored and stay off (rule 3).
 */
export function parseStoredData(input: unknown, schemaVersion: number, fromFile = false): StoredData {
  const raw = isPlainObject(input) ? input : {};
  const profiles = keepNewest(readItems(ownValue(raw, 'profiles'), readProfile), byId);
  // One override per host: two devices may each create one for the same site.
  const sites = keepNewest(keepNewest(readItems(ownValue(raw, 'sites'), readSite), byId), (site) => site.host);
  const activeId = ownValue(raw, 'activeProfileId');
  const consents = ownValue(raw, 'consents');
  return {
    schemaVersion,
    activeProfileId: profiles.find((profile) => profile.id === activeId)?.id ?? null,
    profiles,
    sites,
    consents: { sync: !fromFile && isPlainObject(consents) && ownValue(consents, 'sync') === true },
  };
}
