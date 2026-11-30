import type { AgendaEvent } from '../types/agenda';

export type AgendaViewMode = 'day' | 'week' | 'month';

const MODE_STORAGE_KEY = 'metis.agenda.mode';
const CACHE_STORAGE_KEY = 'metis.agenda.cache.v1';
const CACHE_ENTRIES = 8;

/** Storage can be unavailable or full; none of this may break the view. */
function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * The chosen view survives restarts. Day is the default because it is the one
 * that answers "what is my day" without any interaction.
 */
export function readStoredMode(): AgendaViewMode {
  try {
    const stored = storage()?.getItem(MODE_STORAGE_KEY);
    if (stored === 'day' || stored === 'week' || stored === 'month') return stored;
  } catch { /* fall through to the default */ }
  return 'day';
}

export function storeMode(mode: AgendaViewMode) {
  try {
    storage()?.setItem(MODE_STORAGE_KEY, mode);
  } catch { /* ignore */ }
}

export type AgendaCache = Record<string, { events: AgendaEvent[]; savedAt: number }>;

export function readCache(): AgendaCache {
  try {
    const raw = storage()?.getItem(CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const entries: AgendaCache = {};
    for (const [key, value] of Object.entries(parsed)) {
      const candidate = value as { events?: unknown; savedAt?: unknown };
      if (Array.isArray(candidate?.events)) {
        entries[key] = {
          events: candidate.events as AgendaEvent[],
          savedAt: typeof candidate.savedAt === 'number' ? candidate.savedAt : 0
        };
      }
    }
    return entries;
  } catch {
    return {};
  }
}

/** Keeps the newest ranges only, so switching views or days stays instant. */
export function writeCache(key: string, events: AgendaEvent[], now = Date.now()) {
  try {
    const entries = readCache();
    entries[key] = { events, savedAt: now };
    const keys = Object.keys(entries).sort((a, b) => entries[b].savedAt - entries[a].savedAt);
    for (const stale of keys.slice(CACHE_ENTRIES)) delete entries[stale];
    storage()?.setItem(CACHE_STORAGE_KEY, JSON.stringify(entries));
  } catch { /* ignore */ }
}

export function cachedEvents(key: string): AgendaEvent[] | null {
  return readCache()[key]?.events ?? null;
}
