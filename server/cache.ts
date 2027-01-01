import type { Response } from 'express';

interface CacheEntry {
  value: string;
  expiresAt: number;
}

const MAX_MEMORY_ENTRIES = 250;
const memoryCache = new Map<string, CacheEntry>();
const cacheGeneration = new Map<string, number>();
const inFlightLoads = new Map<string, Promise<unknown>>();

const stats = {
  hits: 0,
  misses: 0,
  sets: 0,
  invalidations: 0,
  coalesced: 0,
};

function getRedisConfig(): { url: string; token: string } | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token || !/^https:\/\//i.test(url)) {
    return null;
  }
  return { url, token };
}

export function getCacheBackendName(): 'redis+memory' | 'memory' {
  return getRedisConfig() ? 'redis+memory' : 'memory';
}

function getPrefixGeneration(key: string): number {
  const prefix = key.split(':')[0] || 'default';
  return cacheGeneration.get(prefix) || 0;
}

function makeVersionedKey(key: string): string {
  const prefix = key.split(':')[0] || 'default';
  return `v${getPrefixGeneration(key)}:${prefix}:${key}`;
}

function pruneExpired(now: number) {
  for (const [k, entry] of memoryCache.entries()) {
    if (entry.expiresAt <= now) {
      memoryCache.delete(k);
    }
  }
}

export function cacheGetSync<T>(key: string): T | null {
  const versioned = makeVersionedKey(key);
  const now = Date.now();
  const entry = memoryCache.get(versioned);
  if (!entry) {
    stats.misses += 1;
    return null;
  }
  if (entry.expiresAt <= now) {
    memoryCache.delete(versioned);
    stats.misses += 1;
    return null;
  }
  // Refresh LRU recency order
  memoryCache.delete(versioned);
  memoryCache.set(versioned, entry);
  stats.hits += 1;
  try {
    return JSON.parse(entry.value) as T;
  } catch {
    memoryCache.delete(versioned);
    return null;
  }
}

export function cacheSetSync(key: string, value: unknown, ttlSeconds: number): void {
  const safeTtl = Math.max(5, Math.min(3600, Math.floor(ttlSeconds)));
  const versioned = makeVersionedKey(key);
  const now = Date.now();
  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    pruneExpired(now);
  }
  while (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    memoryCache.delete(oldestKey);
  }
  const serialized = JSON.stringify(value);
  memoryCache.set(versioned, {
    value: serialized,
    expiresAt: now + safeTtl * 1000,
  });
  stats.sets += 1;

  // Optional distributed Redis write-through (fire-and-forget; never blocks request)
  const redis = getRedisConfig();
  if (redis) {
    void fetch(`${redis.url}/set/${encodeURIComponent(versioned)}/${encodeURIComponent(serialized)}?EX=${safeTtl}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${redis.token}` },
      signal: AbortSignal.timeout(1500),
    }).catch(() => {});
  }
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  const local = cacheGetSync<T>(key);
  if (local !== null) return local;

  const redis = getRedisConfig();
  if (!redis) return null;

  const versioned = makeVersionedKey(key);
  try {
    const resp = await fetch(`${redis.url}/get/${encodeURIComponent(versioned)}`, {
      headers: { Authorization: `Bearer ${redis.token}` },
      signal: AbortSignal.timeout(1200),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { result?: string | null };
    if (!data?.result) return null;
    const parsed = JSON.parse(data.result) as T;
    // Populate local L1 memory cache briefly to avoid repeated Redis round-trips
    memoryCache.set(versioned, { value: data.result, expiresAt: Date.now() + 15_000 });
    stats.hits += 1;
    stats.misses = Math.max(0, stats.misses - 1);
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Single-flight cache loader: when a hot key expires under heavy traffic,
 * only ONE caller runs the DB loader while concurrent callers share that result.
 */
export async function cacheGetOrLoad<T>(
  key: string,
  ttlSeconds: number,
  loader: () => T | Promise<T>
): Promise<{ data: T; hit: boolean }> {
  const cached = await cacheGetJson<T>(key);
  if (cached !== null) {
    return { data: cached, hit: true };
  }

  const versioned = makeVersionedKey(key);
  const existing = inFlightLoads.get(versioned);
  if (existing) {
    stats.coalesced += 1;
    const shared = (await existing) as T;
    return { data: shared, hit: true };
  }

  const promise = Promise.resolve()
    .then(() => loader())
    .then((result) => {
      cacheSetSync(key, result, ttlSeconds);
      return result;
    })
    .finally(() => {
      inFlightLoads.delete(versioned);
    });

  inFlightLoads.set(versioned, promise);
  const data = await promise;
  return { data, hit: false };
}

export function invalidateCachePrefix(prefix: string): void {
  const cleanPrefix = prefix.replace(/:+$/, '');
  const nextGen = (cacheGeneration.get(cleanPrefix) || 0) + 1;
  cacheGeneration.set(cleanPrefix, nextGen);

  for (const k of Array.from(memoryCache.keys())) {
    if (k.includes(`:${cleanPrefix}:`)) {
      memoryCache.delete(k);
    }
  }
  stats.invalidations += 1;
}

export function invalidateMarketplaceCache(): void {
  invalidateCachePrefix('marketplace');
}

export function setPublicCacheHeaders(
  res: Response,
  maxAgeSeconds: number,
  staleWhileRevalidateSeconds = maxAgeSeconds * 2
): void {
  const maxAge = Math.max(5, Math.floor(maxAgeSeconds));
  const swr = Math.max(maxAge, Math.floor(staleWhileRevalidateSeconds));
  res.setHeader('Cache-Control', `public, max-age=${maxAge}, s-maxage=${maxAge}, stale-while-revalidate=${swr}`);
  res.removeHeader('Pragma');
  res.removeHeader('Expires');
  res.setHeader('Vary', 'Cookie');
}

export function getCacheStats() {
  const totalLookups = stats.hits + stats.misses;
  return {
    backend: getCacheBackendName(),
    entries: memoryCache.size,
    maxEntries: MAX_MEMORY_ENTRIES,
    hits: stats.hits,
    misses: stats.misses,
    hitRatePercent: totalLookups > 0 ? Number(((stats.hits / totalLookups) * 100).toFixed(1)) : 0,
    sets: stats.sets,
    coalesced: stats.coalesced,
    invalidations: stats.invalidations,
  };
}
