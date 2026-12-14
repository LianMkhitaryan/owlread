// Loads stored data or an imported file of any released schemaVersion (architecture 5).
import { isPlainObject, ownValue } from './parse';
import { emptyStoredData, parseStoredData, type StoredData } from './stored';

/** Current format version for storage and export files. Raise it with each format change. */
export const SCHEMA_VERSION = 1;

/** Upgrades data from one version to the next. Must be pure: return new objects, never change the input. */
export type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

/** MIGRATIONS[n] upgrades version n to n + 1. Every version below SCHEMA_VERSION needs one. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

/**
 * On failure the caller keeps the raw data as it is. Reasons:
 * newer-version: written by a later Owlread; invalid: no usable schemaVersion, or a migration failed.
 */
export type LoadFailureReason = 'newer-version' | 'invalid';

export type LoadResult = { ok: true; data: StoredData; migrated: boolean } | { ok: false; reason: LoadFailureReason };

export interface LoadOptions {
  /** The data comes from an imported file: its consents are ignored (rule 3). */
  fromFile?: boolean;
  migrations?: Readonly<Record<number, Migration>>;
  current?: number;
}

/**
 * Migrates raw stored data to the current version, then validates it.
 * Nothing stored yet (undefined) gives empty data.
 * Throws if a migration is missing: a programming error, caught by the tests.
 */
export function loadStoredData(input: unknown, options: LoadOptions = {}): LoadResult {
  const { fromFile = false, migrations = MIGRATIONS, current = SCHEMA_VERSION } = options;
  if (input === undefined) return { ok: true, data: emptyStoredData(current), migrated: false };
  if (!isPlainObject(input)) return { ok: false, reason: 'invalid' };
  const version = ownValue(input, 'schemaVersion');
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return { ok: false, reason: 'invalid' };
  if (version > current) return { ok: false, reason: 'newer-version' };

  let data = input;
  for (let from = version; from < current; from++) {
    const migration = migrations[from];
    if (!migration) throw new Error(`No migration from schemaVersion ${from}`);
    let next: unknown;
    try {
      next = migration(data);
    } catch {
      return { ok: false, reason: 'invalid' };
    }
    // A broken step must never turn into empty data that overwrites the user's settings.
    if (!isPlainObject(next) || ownValue(next, 'schemaVersion') !== from + 1) return { ok: false, reason: 'invalid' };
    data = next;
  }
  return { ok: true, data: parseStoredData(data, current, fromFile), migrated: version !== current };
}
