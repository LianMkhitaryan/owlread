// Settings layers, last wins: defaults, preset, personal profile, whole-domain override, per-site
// override (architecture 5).
import { applyPatch, fixCustomTheme } from '../settings/apply';
import { defaultSettings } from '../settings/defaults';
import { parsePatch, SETTING_PATHS } from '../settings/parse';
import type { SettingPath, Settings } from '../settings/types';

export const LAYER_ORDER = ['preset', 'profile', 'domain', 'site'] as const;
export type LayerName = 'default' | (typeof LAYER_ORDER)[number];

/** Raw layer data, such as values read from storage; each layer is validated here (10.1). */
export type Layers = Partial<Record<(typeof LAYER_ORDER)[number], unknown>>;

export interface ResolvedSettings {
  settings: Settings;
  /** Which layer each value came from, so the popup can show it (5). */
  sources: Record<SettingPath, LayerName>;
}

// Browser zoom only on sites the user chose (5, 6.1): never from a preset, profile or whole-domain override.
const SITE_ONLY = new Set<SettingPath>(['text.siteZoomPercent']);

export function resolveSettings(layers: Layers): ResolvedSettings {
  const settings = defaultSettings();
  const sources = Object.fromEntries(SETTING_PATHS.map((path) => [path, 'default'])) as Record<SettingPath, LayerName>;

  for (const name of LAYER_ORDER) {
    if (layers[name] === undefined) continue;
    applyPatch(settings, parsePatch(layers[name]), {
      skip: (path) => name !== 'site' && SITE_ONLY.has(path),
      onSet: (path) => {
        sources[path] = name;
      },
    });
  }

  if (fixCustomTheme(settings)) sources['colour.theme'] = 'default';
  return { settings, sources };
}
