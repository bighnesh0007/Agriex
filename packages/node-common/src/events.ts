/** Subset of ioredis needed to append to a stream. */
export interface StreamRedis {
  xadd(key: string, ...args: (string | number)[]): Promise<string | null>;
}

/** Streams are the contract between services. Names are versioned with the payload. */
export const STREAMS = {
  farms: "agriex:farms:v1",
} as const;

/** Bounded retention: consumers that fall this far behind must resync, not replay. */
const MAX_LEN = 100_000;

export interface EventEnvelope<T = unknown> {
  /** Stable id from the producer's outbox; consumers dedupe on it (delivery is at-least-once). */
  eventId: string;
  type: string;
  occurredAt: string;
  data: T;
}

export async function publishEvent(redis: StreamRedis, stream: string, event: EventEnvelope): Promise<string | null> {
  return redis.xadd(stream, "MAXLEN", "~", MAX_LEN, "*", "eventId", event.eventId, "type", event.type, "occurredAt", event.occurredAt, "data", JSON.stringify(event.data));
}
