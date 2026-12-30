// Copies validated patches onto settings. Shared by parseSettings and the layer resolver.
import { SETTINGS_GROUPS, type SettingPath, type Settings, type SettingsPatch } from './types';

/**
 * Copies a valid patch onto settings. Object values (custom colours) are copied, so the result
 * never shares objects with the patch. `skip` leaves fields out; `onSet` reports each field set.
 */
export function applyPatch(
  settings: Settings,
  patch: SettingsPatch,
  options: { skip?: (path: SettingPath) => boolean; onSet?: (path: SettingPath) => void } = {},
): void {
  if (patch.enabled !== undefined && !options.skip?.('enabled')) {
    settings.enabled = patch.enabled;
    options.onSet?.('enabled');
  }
  for (const group of SETTINGS_GROUPS) {
    // Values come from parsePatch, so each key and value fits this group.
    const target = settings[group] as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(patch[group] ?? {})) {
      const path = `${group}.${key}` as SettingPath;
      if (options.skip?.(path)) continue;
      target[key] = typeof value === 'object' && value !== null ? { ...value } : value;
      options.onSet?.(path);
    }
  }
}

/**
 * A custom theme without valid colours falls back to the site's own colours, whatever lower
 * layers set: a half-made custom theme must never leave unreadable colours. Returns true if it changed.
 */
export function fixCustomTheme(settings: Settings): boolean {
  if (settings.colour.theme !== 'custom' || settings.colour.custom) return false;
  settings.colour.theme = 'site';
  return true;
}

/** Merges validated patches, later ones winning field by field. */
export function mergePatches(patches: readonly SettingsPatch[]): SettingsPatch {
  const merged: Record<string, unknown> = {};
  for (const patch of patches) {
    for (const [key, value] of Object.entries(patch)) {
      merged[key] = typeof value === 'object' ? { ...(merged[key] as object | undefined), ...value } : value;
    }
  }
  return merged as SettingsPatch;
}
