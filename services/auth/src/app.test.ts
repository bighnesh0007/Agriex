// Integration tests against the real infra containers (`pnpm infra:up`), using
// throwaway databases so dev data is never touched.
import { createLogger, mongoOptions } from "@agriex/node-common";
import { generateKeyPairSync } from "node:crypto";
import { Redis } from "ioredis";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { loadSigningKeys } from "./keys.js";
import { AuthEvent, RefreshToken } from "./models.js";
import { COOKIE_REFRESH } from "./policy.js";

const MONGO = process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27018/agriex_auth_test?directConnection=true";
const REDIS = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6380/15";
const PHONE = "+919800000001";

let app: ReturnType<typeof createApp>;
let redis: Redis;
const sent: string[] = [];

beforeAll(async () => {
  await mongoose.connect(MONGO, mongoOptions("test"));
  redis = new Redis(REDIS);
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  app = createApp({
    keys: await loadSigningKeys(pem, "test"),
    issuer: "agriex-auth",
    audience: "agriex",
    pepper: "p".repeat(32),
    redis,
    otp: { send: async (_phone, code) => void sent.push(code) },
    log: createLogger("auth-test"),
    secureCookies: false,
  });
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.connection.syncIndexes();
  await redis.flushdb();
  sent.length = 0;
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await Promise.all([mongoose.disconnect(), redis.quit()]);
});

function refreshCookie(res: request.Response): string {
  const cookies = ([] as string[]).concat(res.headers["set-cookie"] ?? []);
  const c = cookies.find((x) => x.startsWith(`${COOKIE_REFRESH}=`));
  if (!c) throw new Error("no refresh cookie");
  return c.split(";")[0]!;
}

async function signIn() {
  await request(app).post("/otp/request").send({ phone: PHONE }).expect(202);
  return request(app).post("/otp/verify").send({ phone: PHONE, code: sent.at(-1) }).expect(200);
}

describe("OTP sign-in", () => {
  it("creates a farmer and issues tokens usable on /me", async () => {
    const res = await signIn();
    expect(res.body.user).toMatchObject({ phone: PHONE, roles: ["farmer"] });
    expect(res.body.user).not.toHaveProperty("passwordHash");
    const me = await request(app).get("/me").set("authorization", `Bearer ${res.body.accessToken}`).expect(200);
    expect(me.body.user.id).toBe(res.body.user.id);
  });

  it("rejects a wrong code and locks the challenge after max attempts", async () => {
    await request(app).post("/otp/request").send({ phone: PHONE }).expect(202);
    const wrong = sent[0] === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await request(app).post("/otp/verify").send({ phone: PHONE, code: wrong }).expect(401);
    // Even the right code fails once attempts are exhausted.
    await request(app).post("/otp/verify").send({ phone: PHONE, code: sent[0] }).expect(401);
  });

  it("rate-limits OTP requests per phone", async () => {
    for (let i = 0; i < 3; i++) await request(app).post("/otp/request").send({ phone: PHONE }).expect(202);
    await request(app).post("/otp/request").send({ phone: PHONE }).expect(429);
  });

  it("validates phone format at the boundary", async () => {
    const res = await request(app).post("/otp/request").send({ phone: "9800000001" }).expect(400);
    expect(res.body.error).toBe("invalid_request");
  });
});

describe("refresh rotation", () => {
  it("rotates: the new token works, the old one is single-use", async () => {
    const first = refreshCookie(await signIn());
    const rotated = await request(app).post("/refresh").set("cookie", first).expect(200);
    const second = refreshCookie(rotated);
    expect(second).not.toBe(first);
    await request(app).post("/refresh").set("cookie", second).expect(200);
  });

  it("treats a replay inside the grace window as a race, not theft", async () => {
    const first = refreshCookie(await signIn());
    await request(app).post("/refresh").set("cookie", first).expect(200);
    await request(app).post("/refresh").set("cookie", first).expect(409);
  });

  it("revokes the whole family when a used token is replayed after the grace window", async () => {
    const first = refreshCookie(await signIn());
    const second = refreshCookie(await request(app).post("/refresh").set("cookie", first).expect(200));
    // Age the claim past the grace window instead of sleeping.
    await RefreshToken.updateMany({ usedAt: { $ne: null } }, { $set: { usedAt: new Date(Date.now() - 60_000) } });

    await request(app).post("/refresh").set("cookie", first).expect(401);
    // The legitimate holder's newer token is dead too.
    await request(app).post("/refresh").set("cookie", second).expect(401);
    expect(await AuthEvent.countDocuments({ type: "refresh.reuse_detected" })).toBe(1);
  });

  it("logout revokes the family", async () => {
    const rt = refreshCookie(await signIn());
    await request(app).post("/logout").set("cookie", rt).expect(204);
    await request(app).post("/refresh").set("cookie", rt).expect(401);
  });
});

describe("native clients", () => {
  const native = { "x-agx-client": "native" };

  async function nativeSignIn() {
    await request(app).post("/otp/request").send({ phone: PHONE }).expect(202);
    return request(app).post("/otp/verify").set(native).send({ phone: PHONE, code: sent.at(-1) }).expect(200);
  }

  it("returns the refresh token in the body and sets no cookies", async () => {
    const res = await nativeSignIn();
    expect(res.body.refreshToken).toMatch(/^[\w-]{40,}$/);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("rotates a body refresh token and keeps theft detection", async () => {
    const first = (await nativeSignIn()).body.refreshToken as string;
    const rotated = await request(app).post("/refresh").set(native).send({ refreshToken: first }).expect(200);
    expect(rotated.body.refreshToken).not.toBe(first);
    expect(rotated.headers["set-cookie"]).toBeUndefined();

    await RefreshToken.updateMany({ usedAt: { $ne: null } }, { $set: { usedAt: new Date(Date.now() - 60_000) } });
    await request(app).post("/refresh").set(native).send({ refreshToken: first }).expect(401);
    await request(app).post("/refresh").set(native).send({ refreshToken: rotated.body.refreshToken }).expect(401);
  });

  it("refuses native mode from a browser page (Origin present)", async () => {
    await request(app).post("/otp/request").send({ phone: PHONE }).expect(202);
    const res = await request(app).post("/otp/verify").set(native).set("origin", "http://localhost:3000").send({ phone: PHONE, code: sent.at(-1) }).expect(400);
    expect(res.body.error).toBe("native_mode_not_allowed_from_browser");
  });

  it("logout revokes a body refresh token", async () => {
    const rt = (await nativeSignIn()).body.refreshToken as string;
    await request(app).post("/logout").set(native).send({ refreshToken: rt }).expect(204);
    await request(app).post("/refresh").set(native).send({ refreshToken: rt }).expect(401);
  });

  it("never leaks the refresh token to web clients", async () => {
    const res = await signIn();
    expect(res.body).not.toHaveProperty("refreshToken");
  });
});

describe("JWKS", () => {
  it("publishes only the public key", async () => {
    const res = await request(app).get("/.well-known/jwks.json").expect(200);
    expect(res.body.keys[0]).toMatchObject({ kty: "OKP", crv: "Ed25519", kid: "test", alg: "EdDSA" });
    expect(res.body.keys[0]).not.toHaveProperty("d");
  });
});
