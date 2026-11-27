import mongoose, { Schema } from "mongoose";
import { describe, expect, it } from "vitest";
import { MAX_STALENESS_S, mongoOptions, shardProblems, staleOk } from "./mongo.js";

let n = 0;
const model = (schema: Schema) => mongoose.model(`M${n++}`, schema) as never;

describe("mongoOptions", () => {
  it("waits for a majority on writes and reads from the primary", () => {
    const o = mongoOptions("production");
    expect(o.writeConcern).toEqual({ w: "majority", journal: true });
    expect(o.readPreference).toBe("primary");
    expect(o.autoIndex).toBe(false);
    expect(mongoOptions("development").autoIndex).toBe(true);
  });
});

describe("staleOk", () => {
  it("routes the query to a secondary with bounded staleness", () => {
    const M = mongoose.model(`S${n++}`, new Schema({ a: Number }));
    const pref = staleOk(M.find()).getOptions().readPreference as InstanceType<typeof mongoose.mongo.ReadPreference>;
    expect(pref.mode).toBe("secondaryPreferred");
    expect(pref.maxStalenessSeconds).toBe(MAX_STALENESS_S);
  });
});

describe("shardProblems", () => {
  it("accepts a unique index that starts with a ranged shard key", () => {
    const m = model(new Schema({ phone: { type: String, unique: true } }, { shardKey: { phone: 1 } }));
    expect(shardProblems(m, { shardKey: { phone: 1 } })).toEqual([]);
  });

  it("rejects a unique index on another field", () => {
    const m = model(new Schema({ phone: String, email: { type: String, unique: true } }, { shardKey: { phone: 1 } }));
    expect(shardProblems(m, { shardKey: { phone: 1 } })[0]).toMatch(/must start with shard key/);
  });

  it("rejects any unique index under a hashed shard key", () => {
    const m = model(new Schema({ a: { type: String, unique: true } }, { shardKey: { a: "hashed" } }));
    expect(shardProblems(m, { shardKey: { a: "hashed" } })[0]).toMatch(/hashed/);
  });

  it("requires a decision, and a reason when unsharded", () => {
    const m = model(new Schema({ a: String }));
    expect(shardProblems(m, undefined)[0]).toMatch(/no shard decision/);
    expect(shardProblems(m, { unsharded: "small" })[0]).toMatch(/real reason/);
  });

  it("requires the schema option to match the decision (Mongoose uses it to target writes)", () => {
    const m = model(new Schema({ a: String }));
    expect(shardProblems(m, { shardKey: { a: 1 } })[0]).toMatch(/differs/);
  });
});
