// Owlread core engine: turns settings into CSS and colour values.
// Pure TypeScript, no browser APIs (architecture 3).
export * from './settings/types';
export { defaultSettings, RANGES } from './settings/defaults';
export { parsePatch, parseSettings, SETTING_PATHS } from './settings/parse';
export { LAYER_ORDER, resolveSettings, type LayerName, type Layers, type ResolvedSettings } from './resolve/resolve';
export { layersFor, overridesFor, type HostOverrides } from './resolve/layers';
export { FIRST_PROFILE_NAME, updateProfile, updateSite, type EditContext } from './settings/edit';
export {
  emptyStoredData,
  isId,
  MAX_NAME_LENGTH,
  newItemMeta,
  normaliseHost,
  parseStoredData,
  PRESETS,
  touchItem,
  type Consents,
  type ItemMeta,
  type PresetId,
  type Profile,
  type SiteOverride,
  type StoredData,
} from './settings/stored';
export { loadStoredData, MIGRATIONS, SCHEMA_VERSION, type LoadFailureReason, type LoadOptions, type LoadResult, type Migration } from './settings/migrate';
export {
  ROOT_ATTRIBUTE,
  shadowTextCss,
  TEXT_CONTAINERS,
  TEXT_CSS,
  TEXT_FEATURES,
  TEXT_VARIABLES,
  textStyle,
  type TextFeature,
  type TextStyle,
  type TextVariable,
} from './css/text';
