import { createLogger, createVerifier, mongoOptions, STREAMS } from "@agriex/node-common";
import { Redis } from "ioredis";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { Farm } from "./models.js";
import { OutboxEvent, relayOnce } from "./outbox.js";

const MONGO = process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27018/agriex_core_outbox_test?directConnection=true";
const REDIS = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6380/15";
const square = [[[85.8, 20.2], [85.802, 20.2], [85.802, 20.204], [85.8, 20.204], [85.8, 20.2]]];
let app: ReturnType<typeof createApp>;
let redis: Redis;
let token: string;

beforeAll(async () => {
  await mongoose.connect(MONGO, mongoOptions("test"));
  redis = new Redis(REDIS);
  const { privateKey, publicKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const jwk = { ...(await exportJWK(publicKey)), kid: "k", alg: "EdDSA" };
  token = await new SignJWT({ roles: ["farmer"] }).setProtectedHeader({ alg: "EdDSA", kid: "k" }).setSubject("owner-1").setIssuer("i").setAudience("a").setExpirationTime("5m").sign(privateKey);
  app = createApp({ verify: createVerifier({ issuer: "i", audience: "a", keys: createLocalJWKSet({ keys: [jwk] }) }), log: createLogger("outbox-test") });
});
beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await Promise.all([Farm.createCollection(), OutboxEvent.createCollection()]); // transactions can't create collections implicitly on older servers
  await redis.flushdb();
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await Promise.all([mongoose.disconnect(), redis.quit()]);
});

const createFarm = () =>
  request(app)
    .post("/farms")
    .set("authorization", `Bearer ${token}`)
    .send({ name: "North", location: { lng: 85.8, lat: 20.2 }, fields: [{ name: "P1", currentCrop: "paddy", boundary: square }] });

describe("transactional outbox", () => {
  it("writes a farm.upserted event with field centroids, not boundaries", async () => {
    const farm = (await createFarm().expect(201)).body.farm;
    const [event] = await OutboxEvent.find().lean();
    expect(event).toMatchObject({ stream: STREAMS.farms, type: "farm.upserted", publishedAt: null });
    expect(event!.data).toEqual({
      farmId: farm._id,
      ownerId: "owner-1",
      fields: [{ fieldId: farm.fields[0]._id, name: "P1", crop: "paddy", centroid: { lng: 85.801, lat: 20.202 } }],
    });
  });

  it("rolls back the farm when the event can't be written", async () => {
    const spy = vi.spyOn(OutboxEvent, "create").mockRejectedValueOnce(new Error("boom"));
    await createFarm().expect(500);
    spy.mockRestore();
    expect(await Farm.countDocuments()).toBe(0);
  });

  it("relay publishes pending events to the stream once, then marks them", async () => {
    await createFarm().expect(201);
    expect(await relayOnce(redis)).toBe(1);
    expect(await relayOnce(redis)).toBe(0);

    const entries = await redis.xrange(STREAMS.farms, "-", "+");
    expect(entries).toHaveLength(1);
    const fields = Object.fromEntries(chunk(entries[0]![1]));
    expect(fields.type).toBe("farm.upserted");
    expect(JSON.parse(fields.data!).ownerId).toBe("owner-1");
    expect(await OutboxEvent.countDocuments({ publishedAt: null })).toBe(0);
  });

  it("keeps events when Redis is unavailable, and publishes them later", async () => {
    await createFarm().expect(201);
    const down = { xadd: () => Promise.reject(new Error("redis down")) };
    await expect(relayOnce(down)).rejects.toThrow("redis down");
    expect(await OutboxEvent.countDocuments({ publishedAt: null })).toBe(1);
    expect(await relayOnce(redis)).toBe(1);
  });
});

function chunk(flat: string[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
  return out;
}
