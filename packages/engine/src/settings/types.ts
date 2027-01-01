// Settings shape (architecture 5). Values that mean "leave the page as it is" are the defaults.

/** Allowed numeric range, both ends included. */
export interface NumberRange {
  min: number;
  max: number;
}

export const FONTS = ['site', 'atkinson', 'verdana', 'system'] as const;
export type Font = (typeof FONTS)[number];

export const THEMES = ['site', 'light-soft', 'dark-soft', 'warm', 'custom'] as const;
export type Theme = (typeof THEMES)[number];

/** Colours as #rrggbb. Clamping away from pure black and white happens in the theme stage (6.3). */
export interface CustomTheme {
  background: string;
  text: string;
  link: string;
}

export interface TextSettings {
  font: Font;
  /** Global text size, CSS only (6.1). */
  sizePercent: number;
  /** Per-site browser zoom, only on sites where the user set it (6.1). */
  siteZoomPercent?: number;
  /** Letter thickness on the CSS font-weight scale; above 400, letters get a fine outline (6.2). */
  weight: number;
  /** Linked spacing level, 0 = the site's own spacing (6.2). */
  spacing: number;
  spacingLinked: boolean;
  /** Used only when spacingLinked is false. */
  letterSpacingEm?: number;
  /** Used only when spacingLinked is false. */
  wordSpacingEm?: number;
  /** null = the site's own line height. */
  lineHeight: number | null;
  /** null = off (decision 9). */
  maxLineWidthCh: number | null;
  noJustify: boolean;
}

export interface ColourSettings {
  theme: Theme;
  custom?: CustomTheme;
  /** Percent, applied in the engine, not as a page filter (6.3). */
  brightness: number;
  contrast: number;
  underlineLinks: boolean;
}

export interface CleanupSettings {
  removeTextShadow: boolean;
  stopAnimations: boolean;
}

export interface AidsSettings {
  readingRuler: boolean;
}

export interface Settings {
  enabled: boolean;
  text: TextSettings;
  colour: ColourSettings;
  cleanup: CleanupSettings;
  aids: AidsSettings;
}

export const SETTINGS_GROUPS = ['text', 'colour', 'cleanup', 'aids'] as const;
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

/** Path of one setting, such as "enabled" or "text.sizePercent". */
export type SettingPath = 'enabled' | { [G in SettingsGroup]: `${G}.${keyof Settings[G] & string}` }[SettingsGroup];

/** Partial settings for one layer (preset, profile or per-site override). */
export type SettingsPatch = { enabled?: boolean } & { [G in SettingsGroup]?: Partial<Settings[G]> };
