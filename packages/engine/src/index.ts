// Owlread core engine: turns settings into CSS and colour values.
// Pure TypeScript, no browser APIs (architecture 3).
export * from './settings/types';
export { defaultSettings, RANGES } from './settings/defaults';
export { parsePatch, parseSettings, SETTING_PATHS } from './settings/parse';
export { LAYER_ORDER, resolveSettings, type LayerName, type Layers, type ResolvedSettings } from './resolve/resolve';
export { layersFor, overridesFor, type HostOverrides } from './resolve/layers';
export {
  emptyStoredData,
  MAX_NAME_LENGTH,
  normaliseHost,
  parseStoredData,
  PRESETS,
  type Consents,
  type ItemMeta,
  type PresetId,
  type Profile,
  type SiteOverride,
  type StoredData,
} from './settings/stored';
export { loadStoredData, MIGRATIONS, SCHEMA_VERSION, type LoadOptions, type LoadResult, type Migration } from './settings/migrate';
export {
  ROOT_ATTRIBUTE,
  TEXT_CSS,
  TEXT_FEATURES,
  TEXT_VARIABLES,
  textStyle,
  type TextFeature,
  type TextStyle,
  type TextVariable,
} from './css/text';
