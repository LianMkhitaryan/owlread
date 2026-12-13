// Owlread core engine: turns settings into CSS and colour values.
// Pure TypeScript, no browser APIs (architecture 3).
export * from './settings/types';
export { defaultSettings, RANGES } from './settings/defaults';
export { parsePatch, parseSettings, SETTING_PATHS } from './settings/parse';
export { LAYER_ORDER, resolveSettings, type LayerName, type Layers, type ResolvedSettings } from './resolve/resolve';
