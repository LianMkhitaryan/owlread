// Reads and writes Owlread's stored data in browser.storage.local (architecture 5).
// Validation, migration and sync fields live in the engine; this module moves data in and out.
// Not handled yet: overlapping writes from several contexts (writes will go through the background
// with messaging), and private windows, whose per-site changes belong in storage.session (5).
import {
  emptyStoredData,
  isId,
  loadStoredData,
  newItemMeta,
  parseStoredData,
  SCHEMA_VERSION,
  touchItem,
  type ItemMeta,
  type LoadFailureReason,
  type StoredData,
} from '@owlread/engine';
import { browser } from 'wxt/browser';

const DATA_KEY = 'data';
const DEVICE_KEY = 'deviceId';

/**
 * writable is false when the stored data is from a newer Owlread or unreadable: the data shown is
 * empty, and saving is refused so the stored copy is never overwritten. reason is for the popup and
 * diagnostics (6.7).
 */
export type LoadedData = { data: StoredData; writable: true } | { data: StoredData; writable: false; reason: LoadFailureReason };

async function read(): Promise<{ loaded: LoadedData; migrated: boolean }> {
  const raw: unknown = (await browser.storage.local.get(DATA_KEY))[DATA_KEY];
  const result = loadStoredData(raw);
  if (!result.ok) {
    return { loaded: { data: emptyStoredData(SCHEMA_VERSION), writable: false, reason: result.reason }, migrated: false };
  }
  return { loaded: { data: result.data, writable: true }, migrated: result.migrated };
}

/** Reads, migrates in memory and validates the stored data. Never writes, so content scripts can use it. */
export async function readData(): Promise<LoadedData> {
  return (await read()).loaded;
}

/** Like readData, and saves migrated data. For extension pages and the background only. */
export async function loadData(): Promise<LoadedData> {
  const { loaded, migrated } = await read();
  if (migrated) await browser.storage.local.set({ [DATA_KEY]: loaded.data });
  return loaded;
}

/** Calls listener whenever the stored data changes, from any part of the extension. Returns a stop function. */
export function onDataChanged(listener: () => void): () => void {
  const handle = (changes: Record<string, unknown>, area: string): void => {
    if (area === 'local' && DATA_KEY in changes) listener();
  };
  browser.storage.onChanged.addListener(handle);
  return () => browser.storage.onChanged.removeListener(handle);
}

/**
 * Loads, changes, validates and saves the data, so what is saved is what the next load returns.
 * Returns false, and saves nothing, when the stored data can't be written (see LoadedData).
 */
export async function updateData(change: (data: StoredData) => StoredData): Promise<boolean> {
  const loaded = await loadData();
  if (!loaded.writable) return false;
  await browser.storage.local.set({ [DATA_KEY]: parseStoredData(change(loaded.data), SCHEMA_VERSION) });
  return true;
}

/** This device's random id, created on first use or when the stored one is invalid (5). */
export async function getDeviceId(): Promise<string> {
  const stored: unknown = (await browser.storage.local.get(DEVICE_KEY))[DEVICE_KEY];
  if (isId(stored)) return stored;
  const id = crypto.randomUUID();
  await browser.storage.local.set({ [DEVICE_KEY]: id });
  return id;
}

/** Sync fields for a new profile or site override, with a random id. */
export const newItemMetaNow = (deviceId: string): ItemMeta => newItemMeta(crypto.randomUUID(), Date.now(), deviceId);

/** Marks an item as changed on this device now. */
export const touchItemNow = <T extends ItemMeta>(item: T, deviceId: string): T => touchItem(item, Date.now(), deviceId);
