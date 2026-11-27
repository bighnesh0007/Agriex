import { createLogger, createVerifier, mongoOptions, staleOk } from "@agriex/node-common";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { Farm } from "./models.js";

const MONGO = process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27018/agriex_core_test?directConnection=true";
let app: ReturnType<typeof createApp>;
let tokenFor: (sub: string) => Promise<string>;

const square = [[[85.8, 20.2], [85.801, 20.2], [85.801, 20.201], [85.8, 20.201], [85.8, 20.2]]];

beforeAll(async () => {
  await mongoose.connect(MONGO, mongoOptions("test"));
  const { privateKey, publicKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const jwk = { ...(await exportJWK(publicKey)), kid: "k", alg: "EdDSA" };
  tokenFor = (sub) => new SignJWT({ roles: ["farmer"] }).setProtectedHeader({ alg: "EdDSA", kid: "k" }).setSubject(sub).setIssuer("i").setAudience("a").setExpirationTime("5m").sign(privateKey);
  app = createApp({ verify: createVerifier({ issuer: "i", audience: "a", keys: createLocalJWKSet({ keys: [jwk] }) }), log: createLogger("core-test") });
});
beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await Farm.syncIndexes();
});
afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe("farms", () => {
  it("creates a farm owned by the token subject, ignoring a spoofed ownerId", async () => {
    const res = await request(app)
      .post("/farms")
      .set("authorization", `Bearer ${await tokenFor("u1")}`)
      .send({ name: "North plot", ownerId: "someone-else", location: { lng: 85.8, lat: 20.2 }, fields: [{ name: "A", boundary: square, currentCrop: "paddy" }] })
      .expect(201);
    expect(res.body.farm.ownerId).toBe("u1");
  });

  it("only lists the caller's farms", async () => {
    await Farm.create({ ownerId: "u2", name: "Theirs", location: { type: "Point", coordinates: [85, 20] } });
    const res = await request(app).get("/farms").set("authorization", `Bearer ${await tokenFor("u1")}`).expect(200);
    expect(res.body.farms).toHaveLength(0);
  });

  it("rejects an unclosed field boundary", async () => {
    const open = [[[85.8, 20.2], [85.801, 20.2], [85.801, 20.201], [85.8, 20.201]]];
    const res = await request(app)
      .post("/farms")
      .set("authorization", `Bearer ${await tokenFor("u1")}`)
      .send({ name: "X", location: { lng: 85.8, lat: 20.2 }, fields: [{ name: "A", boundary: open }] })
      .expect(400);
    expect(res.body.error).toBe("invalid_request");
  });

  it("serves stale-tolerant reads against the real replica set", async () => {
    // Single-node set: secondaryPreferred falls back to the primary. Proves the
    // driver accepts the read preference, not that a secondary served it.
    await Farm.create({ ownerId: "u3", name: "Shared", location: { type: "Point", coordinates: [85, 20] } });
    expect(await staleOk(Farm.find({ ownerId: "u3" })).lean()).toHaveLength(1);
  });

  it("requires auth", async () => {
    await request(app).get("/farms").expect(401);
  });
});
