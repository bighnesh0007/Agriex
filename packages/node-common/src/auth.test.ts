import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { createLocalJWKSet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { bearerToken, createVerifier } from "./auth.js";

let sign: (claims: Record<string, unknown>, opts?: { aud?: string; exp?: string }) => Promise<string>;
let verify: ReturnType<typeof createVerifier>;

beforeAll(async () => {
  const { privateKey, publicKey } = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid: "t1", alg: "EdDSA" };
  verify = createVerifier({ issuer: "iss", audience: "aud", keys: createLocalJWKSet({ keys: [jwk] }) });
  sign = (claims, opts = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "EdDSA", kid: "t1" })
      .setSubject("user-1")
      .setIssuer("iss")
      .setAudience(opts.aud ?? "aud")
      .setExpirationTime(opts.exp ?? "5m")
      .sign(privateKey);
});

describe("createVerifier", () => {
  it("accepts a valid token and drops unknown roles", async () => {
    const p = await verify(await sign({ roles: ["farmer", "superuser"] }));
    expect(p).toEqual({ userId: "user-1", roles: ["farmer"] });
  });

  it("rejects a token for another audience", async () => {
    await expect(verify(await sign({}, { aud: "other" }))).rejects.toThrow();
  });

  it("rejects an expired token", async () => {
    await expect(verify(await sign({}, { exp: "-1s" }))).rejects.toThrow();
  });

  it("rejects a tampered payload", async () => {
    const [h, , s] = (await sign({ roles: ["farmer"] })).split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "user-1", roles: ["admin"], iss: "iss", aud: "aud", exp: 9e9 })).toString("base64url");
    await expect(verify(`${h}.${forged}.${s}`)).rejects.toThrow();
  });
});

describe("bearerToken", () => {
  it("extracts only well-formed bearer JWTs", () => {
    expect(bearerToken("Bearer a.b.c")).toBe("a.b.c");
    expect(bearerToken("Basic a.b.c")).toBeUndefined();
    expect(bearerToken("Bearer a.b")).toBeUndefined();
  });
});
