// Owlread core engine: turns settings into CSS and colour values.
// Pure TypeScript, no browser APIs (architecture 3).
export * from './settings/types';
export { defaultSettings, RANGES } from './settings/defaults';
export { clamp, parseSettings } from './settings/parse';
