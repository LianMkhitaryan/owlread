// Picks the stored layers that apply to one page: the active profile, the whole-domain overrides and
// the exact site override (architecture 5).
import { mergePatches } from '../settings/apply';
import { normaliseHost, type SiteOverride, type StoredData } from '../settings/stored';
import type { Layers } from './resolve';

export interface HostOverrides {
  /** Every parent override with wholeDomain, outermost first ("example.org" covers "news.example.org"). */
  domains: SiteOverride[];
  /** The override for exactly this host. */
  site?: SiteOverride;
}

export function overridesFor(sites: readonly SiteOverride[], host: string): HostOverrides {
  const normal = normaliseHost(host);
  const found: HostOverrides = { domains: [] };
  if (normal === undefined) return found;
  for (const site of sites) {
    if (site.host === normal) found.site = site;
    else if (site.wholeDomain && normal.endsWith(`.${site.host}`)) found.domains.push(site);
  }
  found.domains.sort((a, b) => a.host.length - b.host.length);
  return found;
}

/**
 * Profile, whole-domain and site layers for resolveSettings. Nested whole-domain overrides stack,
 * outermost first, so a domain-wide off stays off below a nested override (5). The preset layer is
 * not set here: the caller adds the active profile's preset values once presets have values.
 */
export function layersFor(data: StoredData, host: string): Layers {
  const layers: Layers = {};
  const profile = data.profiles.find((item) => item.id === data.activeProfileId);
  if (profile) layers.profile = profile.settings;
  const { domains, site } = overridesFor(data.sites, host);
  if (domains.length > 0) layers.domain = mergePatches(domains.map((domain) => domain.settings));
  if (site) layers.site = site.settings;
  return layers;
}
