// The bundled Atkinson Hyperlegible font (architecture 6.2), without ever showing the page an extension
// address: Firefox gives each install its own, which pages could use to track people. The background
// keeps the font's bytes in storage; content scripts add them to the page with FontFace, and only while
// the font is chosen. Files and licence: public/fonts (SOURCES.md).
import { browser } from 'wxt/browser';

export const FONT_FAMILY = 'Atkinson Hyperlegible';
const FONTS_KEY = 'fonts';
const FONTS_VERSION = 1;

// The Latin and Latin-extended character ranges of each file, as Google Fonts splits them.
const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const LATIN_EXT =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF';
const FILES = [
  { file: 'atkinson-hyperlegible-400-latin.woff2', weight: '400', unicodeRange: LATIN },
  { file: 'atkinson-hyperlegible-400-latin-ext.woff2', weight: '400', unicodeRange: LATIN_EXT },
  { file: 'atkinson-hyperlegible-700-latin.woff2', weight: '700', unicodeRange: LATIN },
  { file: 'atkinson-hyperlegible-700-latin-ext.woff2', weight: '700', unicodeRange: LATIN_EXT },
] as const;

interface StoredFace {
  weight: string;
  unicodeRange: string;
  /** The woff2 file, base64. */
  data: string;
}
interface StoredFonts {
  version: number;
  faces: StoredFace[];
}

const isStoredFonts = (value: unknown): value is StoredFonts =>
  typeof value === 'object' &&
  value !== null &&
  (value as StoredFonts).version === FONTS_VERSION &&
  Array.isArray((value as StoredFonts).faces) &&
  (value as StoredFonts).faces.every((face) => typeof face?.data === 'string' && typeof face.weight === 'string' && typeof face.unicodeRange === 'string');

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
};
const fromBase64 = (text: string): ArrayBuffer => Uint8Array.from(atob(text), (char) => char.charCodeAt(0)).buffer;

/**
 * Background only: reads the bundled font files (the extension's own files, never the network) and
 * keeps their bytes in storage, unless this version is stored already.
 */
export async function storeFonts(): Promise<void> {
  if (isStoredFonts((await browser.storage.local.get(FONTS_KEY))[FONTS_KEY])) return;
  const faces: StoredFace[] = [];
  for (const { file, weight, unicodeRange } of FILES) {
    const response = await fetch(browser.runtime.getURL(`/fonts/${file}`));
    faces.push({ weight, unicodeRange, data: toBase64(new Uint8Array(await response.arrayBuffer())) });
  }
  await browser.storage.local.set({ [FONTS_KEY]: { version: FONTS_VERSION, faces } satisfies StoredFonts });
}

/**
 * Content scripts: adds the font to this document and removes it again. Reads storage only. Fonts apply
 * to the whole document, shadow roots included.
 */
export function createPageFont(): { add: () => void; remove: () => void } {
  let faces: FontFace[] = [];
  // Which call is current, so a remove while the bytes load wins.
  let wanted = false;
  let loading = false;

  const remove = (): void => {
    wanted = false;
    for (const face of faces) document.fonts.delete(face);
    faces = [];
  };

  const add = (): void => {
    wanted = true;
    if (faces.length > 0 || loading) return;
    loading = true;
    void (async () => {
      try {
        const stored: unknown = (await browser.storage.local.get(FONTS_KEY))[FONTS_KEY];
        if (!isStoredFonts(stored) || !wanted) return;
        const created = stored.faces.map((face) => new FontFace(FONT_FAMILY, fromBase64(face.data), { weight: face.weight, unicodeRange: face.unicodeRange }));
        await Promise.all(created.map((face) => face.load()));
        if (!wanted) return;
        for (const face of created) document.fonts.add(face);
        faces = created;
      } catch {
        // No font then: the page keeps the next font in the list (Verdana). Errors go to diagnostics (6.7).
      } finally {
        loading = false;
      }
    })();
  };

  return { add, remove };
}
