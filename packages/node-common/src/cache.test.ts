import { describe, expect, it, vi } from "vitest";
import { cached, type CacheRedis } from "./cache.js";

function memory(): CacheRedis & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return { store, get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v) };
}

describe("cached", () => {
  it("loads once, then serves from Redis", async () => {
    const r = memory();
    const load = vi.fn(async () => ({ price: 2100 }));
    expect(await cached(r, "k", 60, load)).toEqual({ price: 2100 });
    expect(await cached(r, "k", 60, load)).toEqual({ price: 2100 });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("collapses concurrent misses into one load", async () => {
    const r = memory();
    const load = vi.fn(() => new Promise((res) => setTimeout(() => res(1), 20)));
    await Promise.all(Array.from({ length: 10 }, () => cached(r, "hot", 60, load)));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("falls back to the loader when Redis is down", async () => {
    const down: CacheRedis = { get: () => Promise.reject(new Error("down")), set: () => Promise.reject(new Error("down")) };
    expect(await cached(down, "k", 60, async () => "fresh")).toBe("fresh");
  });
});
