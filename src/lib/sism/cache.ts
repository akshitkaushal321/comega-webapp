/**
 * SISM cache — TTL wrapper around a plain Map.
 * Used for search results and document excerpts; never for user answers.
 */

import type { SISMCache } from "@/types/sism";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export function createTtlCache<T>(ttlMs: number): SISMCache<T> {
  const store = new Map<string, CacheEntry<T>>();

  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= Date.now()) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value) {
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
    has(key) {
      return this.get(key) !== undefined;
    },
    delete(key) {
      return store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}
