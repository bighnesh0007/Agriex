import type { RequestHandler } from "express";
import { HttpError } from "./http.js";

/** The subset of an ioredis client this needs; keeps node-common free of a Redis dependency. */
export interface RedisPipeline {
  incr(key: string): RedisPipeline;
  expire(key: string, seconds: number, mode: "NX"): RedisPipeline;
  exec(): Promise<unknown>;
}
export interface RedisLike {
  multi(): RedisPipeline;
}

export interface Limit {
  limit: number;
  windowS: number;
}

/**
 * Fixed-window counter. Coarser than a sliding window but one round trip and
 * correct across any number of instances. Returns false once the window is spent.
 */
export async function hit(redis: RedisLike, key: string, { limit, windowS }: Limit): Promise<boolean> {
  const res = (await redis.multi().incr(key).expire(key, windowS, "NX").exec()) as [Error | null, number][] | null;
  const count = res?.[0]?.[1] ?? Number.POSITIVE_INFINITY;
  return count <= limit;
}

export function rateLimit(redis: RedisLike, name: string, limit: Limit, keyOf: (req: Parameters<RequestHandler>[0]) => string = (r) => r.ip ?? "unknown"): RequestHandler {
  return async (req, res, next) => {
    if (await hit(redis, `rl:${name}:${keyOf(req)}`, limit)) return next();
    res.setHeader("retry-after", String(limit.windowS));
    next(new HttpError(429, "rate_limited"));
  };
}
