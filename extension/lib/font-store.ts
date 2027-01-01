// Background only: keeps the bundled font's bytes in storage for content scripts (architecture 6.2).
// Reads the extension's own files, never the network; the only file allowed to call fetch for this.
import { browser } from 'wxt/browser';
import { FILES, FONTS_EXTRA_KEY, FONTS_KEY, isStoredFonts, type StoredFace, type StoredFonts } from './fonts';

const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
};

/**
 * Reads the bundled font files and keeps their bytes in storage, unless this extension version stored
 * them already: an update always stores its own files.
 */
export async function storeFonts(): Promise<void> {
  const version = browser.runtime.getManifest().version;
  const stored: unknown = (await browser.storage.local.get(FONTS_KEY))[FONTS_KEY];
  if (isStoredFonts(stored) && stored.version === version) return;
  const groups: Record<string, StoredFace[]> = { [FONTS_KEY]: [], [FONTS_EXTRA_KEY]: [] };
  for (const { file, weight, unicodeRange, extra } of FILES) {
    const response = await fetch(browser.runtime.getURL(`/fonts/${file}`));
    if (!response.ok) throw new Error(`Font file ${file} missing`);
    groups[extra ? FONTS_EXTRA_KEY : FONTS_KEY]!.push({ weight, unicodeRange, data: toBase64(new Uint8Array(await response.arrayBuffer())) });
  }
  // The extra group first, so a stored main group always means both are there.
  await browser.storage.local.set({ [FONTS_EXTRA_KEY]: { version, faces: groups[FONTS_EXTRA_KEY]! } satisfies StoredFonts });
  await browser.storage.local.set({ [FONTS_KEY]: { version, faces: groups[FONTS_KEY]! } satisfies StoredFonts });
}

