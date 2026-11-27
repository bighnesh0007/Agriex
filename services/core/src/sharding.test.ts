import { shardProblems } from "@agriex/node-common";
import mongoose from "mongoose";
import { expect, it } from "vitest";
import { SHARDING } from "./models.js";
import "./outbox.js";

it("every collection has a shard decision compatible with its indexes", () => {
  const problems = mongoose.modelNames().flatMap((name) => shardProblems(mongoose.model(name) as never, SHARDING[name]));
  expect(problems).toEqual([]);
  expect(mongoose.modelNames().length).toBeGreaterThan(0);
});
