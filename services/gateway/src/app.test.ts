import { createLogger, createVerifier, type RedisLike } from "@agriex/node-common";
import express from "express";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGateway } from "./app.js";

/** In-memory stand-in so these tests don't need Redis. */
function memoryRedis(): RedisLike {
  const counts = new Map<string, number>();
  return {
    multi() {
      let key = "";
      const p = {
        incr: (k: string) => ((key = k), p),
        expire: () => p,
        exec: async () => {
          counts.set(key, (counts.get(key) ?? 0) + 1);
          return [[null, counts.get(key)]];
        },
      };
      return p;
    },
  };
}

let upstream: Server;
let gateway: ReturnType<typeof createGateway>;
let token: string;

beforeAll(async () => {
  // Echo server: reports what the gateway actually forwarded.
  const echo = express();
  echo.use((req, res) => res.json({ path: req.url, authorization: req.header("authorization") ?? null, userId: req.header("x-user-id") ?? null }));
  upstream = await new Promise((r) => {
    const s = echo.listen(0, "127.0.0.1", () => r(s));
  });
  const target = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;

  const { privateKey, publicKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const jwk = { ...(await exportJWK(publicKey)), kid: "k", alg: "EdDSA" };
  token = await new SignJWT({ roles: ["farmer"] }).setProtectedHeader({ alg: "EdDSA", kid: "k" }).setSubject("u1").setIssuer("i").setAudience("a").setExpirationTime("5m").sign(privateKey);

  gateway = createGateway({
    routes: [
      { prefix: "/api/auth", target, public: true },
      { prefix: "/api/core", target, public: false },
    ],
    verify: createVerifier({ issuer: "i", audience: "a", keys: createLocalJWKSet({ keys: [jwk] }) }),
    redis: memoryRedis(),
    allowedOrigins: ["http://localhost:3000"],
    log: createLogger("gw-test"),
  });
});

afterAll(() => new Promise<void>((r) => upstream.close(() => r())));

describe("gateway", () => {
  it("proxies public routes without a token and strips the prefix", async () => {
    const res = await request(gateway).post("/api/auth/otp/request").expect(200);
    expect(res.body.path).toBe("/otp/request");
  });

  it("rejects protected routes without a token", async () => {
    await request(gateway).get("/api/core/farms").expect(401);
  });

  it("rejects a garbage token", async () => {
    await request(gateway).get("/api/core/farms").set("authorization", "Bearer a.b.c").expect(401);
  });

  it("turns the access cookie into a bearer header for upstream", async () => {
    const res = await request(gateway).get("/api/core/farms").set("cookie", `agx_at=${token}`).expect(200);
    expect(res.body.authorization).toBe(`Bearer ${token}`);
  });

  it("strips spoofed identity headers", async () => {
    const res = await request(gateway).get("/api/core/farms").set("authorization", `Bearer ${token}`).set("x-user-id", "admin").expect(200);
    expect(res.body.userId).toBeNull();
  });

  it("blocks state-changing requests from foreign origins", async () => {
    await request(gateway).post("/api/auth/logout").set("origin", "https://evil.example").expect(403);
    await request(gateway).post("/api/auth/logout").set("origin", "http://localhost:3000").expect(200);
  });

  it("404s unknown routes", async () => {
    await request(gateway).get("/nope").expect(404);
  });
});
