import { describe, expect, it } from 'vitest';
import { loadStoredData, MIGRATIONS, SCHEMA_VERSION, type Migration } from '../src';
import storedV1 from './fixtures/stored-v1.json';

// One saved file per released schemaVersion; add one with each new version.
const FIXTURES: Record<number, unknown> = { 1: storedV1 };
// What every fixture loads as at the current version.
const EXPECTED_CURRENT = storedV1;

describe('loadStoredData', () => {
  it('loads a fixture from every released schemaVersion (5)', () => {
    for (let version = 1; version <= SCHEMA_VERSION; version++) {
      expect(FIXTURES[version], `fixture for schemaVersion ${version}`).toBeDefined();
      expect(loadStoredData(FIXTURES[version])).toEqual({
        ok: true,
        migrated: version !== SCHEMA_VERSION,
        data: EXPECTED_CURRENT,
      });
    }
  });

  it('has a migration for every version below the current one', () => {
    for (let version = 1; version < SCHEMA_VERSION; version++) expect(MIGRATIONS[version]).toBeTypeOf('function');
  });

  it('ignores the consents in an imported file (rule 3)', () => {
    const file = { ...storedV1, consents: { sync: true } };
    expect(loadStoredData(file)).toMatchObject({ ok: true, data: { consents: { sync: true } } });
    expect(loadStoredData(file, { fromFile: true })).toMatchObject({ ok: true, data: { consents: { sync: false } } });
  });

  it('gives empty data when nothing is stored yet', () => {
    expect(loadStoredData(undefined)).toMatchObject({ ok: true, migrated: false, data: { profiles: [], consents: { sync: false } } });
  });

  it('refuses data without a usable schemaVersion, so the caller keeps it untouched', () => {
    for (const input of [null, 'x', [], {}, { schemaVersion: '1' }, { schemaVersion: 0 }, { schemaVersion: 1.5 }]) {
      expect(loadStoredData(input)).toEqual({ ok: false, reason: 'invalid' });
    }
  });

  it('refuses data from a newer Owlread instead of losing its fields', () => {
    expect(loadStoredData({ schemaVersion: SCHEMA_VERSION + 1 })).toEqual({ ok: false, reason: 'newer-version' });
  });

  it('runs each migration in order up to the current version', () => {
    const calls: number[] = [];
    const step = (from: number): Migration => (data) => {
      calls.push(from);
      return { ...data, schemaVersion: from + 1, consents: { sync: true } };
    };
    const input = { schemaVersion: 1, profiles: [] };
    const result = loadStoredData(input, { migrations: { 1: step(1), 2: step(2) }, current: 3 });
    expect(calls).toEqual([1, 2]);
    expect(result).toMatchObject({ ok: true, migrated: true, data: { schemaVersion: 3, consents: { sync: true } } });
    expect(input).toEqual({ schemaVersion: 1, profiles: [] });
  });

  it('fails loudly when a migration is missing', () => {
    expect(() => loadStoredData({ schemaVersion: 1 }, { migrations: {}, current: 2 })).toThrow('No migration from schemaVersion 1');
  });

  it('refuses the data, instead of emptying it, when a migration fails', () => {
    const broken: Migration[] = [
      () => {
        throw new Error('bad data');
      },
      () => [] as unknown as Record<string, unknown>,
      (data) => ({ ...data }),
    ];
    for (const migration of broken) {
      expect(loadStoredData({ schemaVersion: 1 }, { migrations: { 1: migration }, current: 2 })).toEqual({ ok: false, reason: 'invalid' });
    }
  });
});
