import { type EventEnvelope, type Logger, publishEvent, type ShardDecision, type StreamRedis } from "@agriex/node-common";
import mongoose, { type ClientSession, Schema } from "mongoose";

/**
 * Transactional outbox. An event is written in the same transaction as the change
 * it describes, so "farm saved but event lost" can't happen if Redis is down; the
 * relay publishes it later. Delivery is at-least-once: consumers dedupe on eventId.
 */
const outboxSchema = new Schema(
  {
    stream: { type: String, required: true },
    type: { type: String, required: true },
    data: { type: Schema.Types.Mixed, required: true },
    occurredAt: { type: Date, default: () => new Date() },
    publishedAt: { type: Date, default: null },
  },
  { shardKey: { _id: "hashed" } },
);
// Relay scans unpublished events in order; published ones expire after a week.
outboxSchema.index({ publishedAt: 1, _id: 1 });
outboxSchema.index({ occurredAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600, partialFilterExpression: { publishedAt: { $type: "date" } } });

export const OutboxEvent = mongoose.model("OutboxEvent", outboxSchema);
export const OUTBOX_SHARDING: Record<string, ShardDecision> = { OutboxEvent: { shardKey: { _id: "hashed" } } };

export async function enqueue(session: ClientSession, stream: string, type: string, data: unknown): Promise<void> {
  await OutboxEvent.create([{ stream, type, data }], { session });
}

/** Publishes pending events once. Returns how many were published. */
export async function relayOnce(redis: StreamRedis, batch = 100): Promise<number> {
  const pending = await OutboxEvent.find({ publishedAt: null }).sort({ _id: 1 }).limit(batch).lean();
  for (const e of pending) {
    const envelope: EventEnvelope = { eventId: e._id.toString(), type: e.type, occurredAt: e.occurredAt.toISOString(), data: e.data };
    await publishEvent(redis, e.stream, envelope);
    await OutboxEvent.updateOne({ _id: e._id }, { $set: { publishedAt: new Date() } });
  }
  return pending.length;
}

export function startOutboxRelay(redis: StreamRedis, log: Logger, intervalMs = 1000): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const tick = async () => {
    try {
      // Drain without waiting while there is a backlog.
      while (!stopped && (await relayOnce(redis)) > 0);
    } catch (err) {
      log.warn({ err }, "outbox relay failed; will retry");
    }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
