/** Subset of an ioredis client used for caching. */
export interface CacheRedis {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "EX", seconds: number): Promise<unknown>;
}

const inFlight = new Map<string, Promise<unknown>>();

/**
 * Read-through cache for data many users read and nobody needs to the second
 * (mandi prices, weather, content). Concurrent misses in one process share a
 * single load, so a cold key doesn't send a burst of identical queries to Mongo.
 * A Redis outage degrades to calling `load` directly rather than failing.
 */
export async function cached<T>(redis: CacheRedis, key: string, ttlS: number, load: () => Promise<T>): Promise<T> {
  const hit = await redis.get(key).catch(() => null);
  if (hit !== null) return JSON.parse(hit) as T;

  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending) return pending;

  const p = load()
    .then(async (value) => {
      await redis.set(key, JSON.stringify(value), "EX", ttlS).catch(() => undefined);
      return value;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}
