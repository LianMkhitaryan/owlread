// Changes to stored data made from the popup (architecture 5, 9). Pure: the caller passes the time,
// the device id and a source of new ids. Patches are merged into the item's settings and validated.
import { mergePatches } from './apply';
import { parsePatch } from './parse';
import { newItemMeta, normaliseHost, touchItem, type ItemMeta, type Profile, type StoredData } from './stored';
import type { SettingsPatch } from './types';

export interface EditContext {
  /** Milliseconds since 1970 (Date.now()). */
  now: number;
  deviceId: string;
  /** A new random id, for an item created by the edit. */
  newId: () => string;
}

/** Name of the profile created when a setting is changed while no profile is active. */
export const FIRST_PROFILE_NAME = 'My settings';

/** Merges a patch into an item's settings, validates them and marks the item changed on this device. */
function patchItem<T extends ItemMeta & { settings: SettingsPatch }>(item: T, patch: SettingsPatch, context: EditContext): T {
  return touchItem({ ...item, settings: parsePatch(mergePatches([item.settings, patch])) }, context.now, context.deviceId);
}

/**
 * Applies a patch to the active profile. With no active profile, creates one and makes it active,
 * so a change in the popup always lands in a profile (5).
 */
export function updateProfile(data: StoredData, patch: SettingsPatch, context: EditContext): StoredData {
  const active = data.profiles.find((profile) => profile.id === data.activeProfileId);
  if (active) {
    const changed = patchItem(active, patch, context);
    return { ...data, profiles: data.profiles.map((profile) => (profile === active ? changed : profile)) };
  }
  const created: Profile = {
    ...newItemMeta(context.newId(), context.now, context.deviceId),
    name: FIRST_PROFILE_NAME,
    preset: null,
    settings: parsePatch(patch),
  };
  return { ...data, activeProfileId: created.id, profiles: [...data.profiles, created] };
}

/**
 * Applies a patch to the override for exactly this host, creating one if there is none. An existing
 * override keeps its other settings and its wholeDomain flag. Returns data unchanged for an invalid host.
 */
export function updateSite(data: StoredData, host: string, patch: SettingsPatch, context: EditContext): StoredData {
  const normal = normaliseHost(host);
  if (normal === undefined) return data;
  const existing = data.sites.find((site) => site.host === normal);
  if (existing) {
    const changed = patchItem(existing, patch, context);
    return { ...data, sites: data.sites.map((site) => (site === existing ? changed : site)) };
  }
  const created = { ...newItemMeta(context.newId(), context.now, context.deviceId), host: normal, wholeDomain: false, settings: parsePatch(patch) };
  return { ...data, sites: [...data.sites, created] };
}
