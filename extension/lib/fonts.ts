// The bundled Atkinson Hyperlegible font (architecture 6.2), without ever showing the page an extension
// address: Firefox gives each install its own, which pages could use to track people. The background
// keeps the font's bytes in storage; content scripts add them to the page with FontFace, and only while
// the font is chosen (lib/font-store.ts keeps them, in the background). Files and licence: public/fonts.
import { browser } from 'wxt/browser';

export const FONT_FAMILY = 'Atkinson Hyperlegible';
// Until the bundled faces are added, the browser's own Verdana stands in, sized to Atkinson's letter
// widths and line metrics, so lines break the same and don't move when the font swaps in (rule 4).
// Measured in Chromium on a mixed English sample: Atkinson is 85.8% of Verdana's width (bold 83.4%);
// ascent 0.95 and descent 0.29 em. DejaVu Sans, on Linux, has Verdana's widths.
export const FALLBACK_FAMILY = 'Atkinson Hyperlegible Fallback';
// Overrides are scaled by size-adjust, so they are set to land on Atkinson's own metrics.
const fallbackFace = (source: string, weight: number, scale: number): string =>
  `@font-face { font-family: "${FALLBACK_FAMILY}"; src: ${source}; font-weight: ${weight}; size-adjust: ${(scale * 100).toFixed(1)}%; ` +
  `ascent-override: ${((0.95 / scale) * 100).toFixed(1)}%; descent-override: ${((0.29 / scale) * 100).toFixed(1)}%; line-gap-override: 0%; }`;
/**
 * The stand-in as CSS, for Owlread's own values element while the font is chosen: the browser sets
 * it up by itself, with no script time (a FontFace made from script cost about 4 ms, 11).
 */
export const FALLBACK_CSS = [
  fallbackFace('local("Verdana"), local("DejaVu Sans")', 400, 0.858),
  fallbackFace('local("Verdana Bold"), local("Verdana-Bold"), local("DejaVu Sans Bold")', 700, 0.834),
].join('\n');

export const FONTS_KEY = 'fonts';
// The faces needed first (Latin, regular and bold), and the rest (Latin-extended), read when idle.
export const FONTS_EXTRA_KEY = 'fonts-extra';

// The Latin and Latin-extended character ranges of each file, as Google Fonts splits them.
const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const LATIN_EXT =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF';
export const FILES = [
  { file: 'atkinson-hyperlegible-400-latin.woff2', weight: '400', unicodeRange: LATIN, extra: false },
  { file: 'atkinson-hyperlegible-700-latin.woff2', weight: '700', unicodeRange: LATIN, extra: false },
  { file: 'atkinson-hyperlegible-400-latin-ext.woff2', weight: '400', unicodeRange: LATIN_EXT, extra: true },
  { file: 'atkinson-hyperlegible-700-latin-ext.woff2', weight: '700', unicodeRange: LATIN_EXT, extra: true },
] as const;

export interface StoredFace {
  weight: string;
  unicodeRange: string;
  /** The woff2 file, base64. */
  data: string;
}
export interface StoredFonts {
  /** The extension version that stored them, so an update always stores its own files. */
  version: string;
  faces: StoredFace[];
}

export const isStoredFonts = (value: unknown): value is StoredFonts =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as StoredFonts).version === 'string' &&
  Array.isArray((value as StoredFonts).faces) &&
  (value as StoredFonts).faces.every((face) => typeof face?.data === 'string' && typeof face.weight === 'string' && typeof face.unicodeRange === 'string');

/** Decodes base64 into bytes; Uint8Array.fromBase64 where the browser has it, else one pass. */
function fromBase64(text: string): ArrayBuffer {
  const native = (Uint8Array as unknown as { fromBase64?: (input: string) => Uint8Array }).fromBase64;
  if (native) return native(text).buffer as ArrayBuffer;
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

/**
 * Content scripts: adds the font to this document and removes it again. Reads storage only. Fonts apply
 * to the whole document, shadow roots included.
 */
export function createPageFont(): { add: () => void; remove: () => void } {
  let faces: FontFace[] = [];
  // Every add and remove starts a new run; a run only adds faces while it is still the latest, so
  // quick switching (on, off, on) always ends with the whole font or none of it.
  let run = 0;
  let wanted = false;

  const remove = (): void => {
    run++;
    wanted = false;
    for (const face of faces) document.fonts.delete(face);
    faces = [];
  };

  // Reads one group of faces, then builds them in idle time: the browser parses a font file when its
  // FontFace is made, about 1.5 ms, which must never hold up the page (11).
  const addGroup = async (key: string, mine: number): Promise<void> => {
    const stored: unknown = (await browser.storage.local.get(key))[key];
    if (!isStoredFonts(stored) || mine !== run) return;
    const created = await new Promise<FontFace[]>((resolve) => {
      // A method, so its name survives minifying: the speed check counts it as idle-time work.
      const idle = {
        owlreadIdleFont(): void {
          resolve(
            mine === run
              ? stored.faces.map((face) => new FontFace(FONT_FAMILY, fromBase64(face.data), { weight: face.weight, unicodeRange: face.unicodeRange }))
              : [],
          );
        },
      };
      requestIdleCallback(idle.owlreadIdleFont, { timeout: 1_000 });
    });
    await Promise.all(created.map((face) => face.load()));
    if (mine !== run || created.length === 0) return;
    for (const face of created) document.fonts.add(face);
    faces = [...faces, ...created];
  };

  const add = (): void => {
    if (wanted) return;
    wanted = true;
    const mine = ++run;
    void (async () => {
      try {
        // Latin first, then Latin-extended, as most text needs only Latin.
        await addGroup(FONTS_KEY, mine);
        await addGroup(FONTS_EXTRA_KEY, mine);
      } catch {
        // No font then: the page keeps the next font in the list (Verdana). Errors go to diagnostics (6.7).
      }
    })();
  };

  return { add, remove };
}
