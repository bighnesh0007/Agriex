import mongoose, { type ConnectOptions, type Model, type Query } from "mongoose";

/**
 * One place for how every service talks to MongoDB.
 *
 * Writes wait for a majority of replica-set members, so an acknowledged write
 * survives the primary failing. Reads go to the primary by default, so a user
 * always sees what they just wrote. Opt into secondaries per query with staleOk().
 */
export function mongoOptions(nodeEnv: string): ConnectOptions {
  return {
    autoIndex: nodeEnv !== "production",
    writeConcern: { w: "majority", journal: true },
    readPreference: "primary",
    retryWrites: true,
    retryReads: true,
  };
}

/** The driver's minimum; secondaries further behind than this are skipped. */
export const MAX_STALENESS_S = 90;

/**
 * Route a read to a secondary when one is healthy. Results may be up to
 * MAX_STALENESS_S old. Only for shared, slow-changing data (prices, weather,
 * content, analytics) — never for auth, or anything the caller just wrote.
 */
export function staleOk<Q extends Query<unknown, unknown>>(query: Q): Q {
  const pref = new mongoose.mongo.ReadPreference("secondaryPreferred", undefined, { maxStalenessSeconds: MAX_STALENESS_S });
  // Mongoose types this option as a mode string, but hands it to the driver as-is,
  // and only a ReadPreference instance can carry maxStalenessSeconds.
  return query.setOptions({ readPreference: pref as unknown as string });
}

export type ShardDecision = { shardKey: Record<string, 1 | "hashed"> } | { unsharded: string };

/**
 * Checks a model's shard decision against its indexes, so a collection can be
 * sharded later without a migration. MongoDB can only enforce uniqueness on a
 * sharded collection when the shard key is a prefix of the unique index, and
 * never with a hashed shard key.
 */
export function shardProblems(model: Model<never>, decision: ShardDecision | undefined): string[] {
  const name = model.modelName;
  if (!decision) return [`${name}: no shard decision — declare a shardKey or an unsharded reason`];
  if ("unsharded" in decision) return decision.unsharded.trim().length >= 10 ? [] : [`${name}: unsharded needs a real reason`];

  const declared = model.schema.get("shardKey") as Record<string, unknown> | undefined;
  if (JSON.stringify(declared) !== JSON.stringify(decision.shardKey)) {
    return [`${name}: schema option shardKey ${JSON.stringify(declared)} differs from decision ${JSON.stringify(decision.shardKey)}`];
  }

  const keyFields = Object.keys(decision.shardKey);
  const hashed = Object.values(decision.shardKey).includes("hashed");
  const problems: string[] = [];
  for (const [fields, options] of model.schema.indexes()) {
    if (!options?.unique) continue;
    const indexFields = Object.keys(fields);
    if (hashed) problems.push(`${name}: unique index ${JSON.stringify(fields)} cannot be enforced with a hashed shard key`);
    else if (!keyFields.every((f, i) => indexFields[i] === f)) {
      problems.push(`${name}: unique index ${JSON.stringify(fields)} must start with shard key ${JSON.stringify(decision.shardKey)}`);
    }
  }
  return problems;
}
