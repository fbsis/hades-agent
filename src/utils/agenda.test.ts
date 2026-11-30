import { beforeEach, describe, expect, it } from 'vitest';
import { cachedEvents, readCache, readStoredMode, storeMode, writeCache } from './agenda';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() { return data.size; }
  } as Storage;
}

beforeEach(() => {
  (globalThis as { localStorage?: Storage }).localStorage = memoryStorage();
});

const event = (id: string) => ({
  id,
  title: id,
  start: '2026-11-30T12:00:00.000Z',
  end: '2026-11-30T13:00:00.000Z',
  workspace: 'alpha'
});

describe('agenda view mode', () => {
  it('defaults to the day planning view', () => {
    expect(readStoredMode()).toBe('day');
  });

  it('remembers the mode the user picked', () => {
    storeMode('week');
    expect(readStoredMode()).toBe('week');
    storeMode('month');
    expect(readStoredMode()).toBe('month');
  });

  it('falls back to the day when the stored value is unusable', () => {
    globalThis.localStorage.setItem('metis.agenda.mode', 'quarter');
    expect(readStoredMode()).toBe('day');
  });

  it('survives storage that throws', () => {
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); }
    } as unknown as Storage;
    expect(readStoredMode()).toBe('day');
    expect(() => storeMode('week')).not.toThrow();
  });
});

describe('agenda schedule cache', () => {
  it('returns what a range already fetched', () => {
    writeCache('all|day|2026-11-30', [event('standup')]);
    expect(cachedEvents('all|day|2026-11-30')).toEqual([event('standup')]);
    expect(cachedEvents('all|week|2026-11-30')).toBeNull();
  });

  it('keeps the newest ranges and drops the oldest', () => {
    for (let index = 0; index < 12; index += 1) {
      writeCache(`range-${index}`, [event(`event-${index}`)], 1_000 + index);
    }
    const entries = readCache();
    expect(Object.keys(entries)).toHaveLength(8);
    expect(entries['range-11']).toBeDefined();
    expect(entries['range-3']).toBeUndefined();
  });

  it('ignores a corrupted cache instead of failing', () => {
    globalThis.localStorage.setItem('metis.agenda.cache.v1', '{not json');
    expect(readCache()).toEqual({});
    expect(cachedEvents('all|day')).toBeNull();
  });

  it('drops entries that are not shaped like events', () => {
    globalThis.localStorage.setItem('metis.agenda.cache.v1', JSON.stringify({
      good: { events: [event('a')], savedAt: 1 },
      bad: { events: 'nope', savedAt: 2 }
    }));
    expect(Object.keys(readCache())).toEqual(['good']);
  });
});
