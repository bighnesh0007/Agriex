import { describe, expect, it } from "vitest";
import { authEnv } from "./env.js";

const base = {
  MONGODB_URI_AUTH: "mongodb://127.0.0.1:27018/a",
  REDIS_URL: "redis://127.0.0.1:6380",
  JWT_ISSUER: "agriex-auth",
  JWT_AUDIENCE: "agriex",
  JWT_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nx\\n-----END PRIVATE KEY-----",
  JWT_KEY_ID: "k1",
  TOKEN_PEPPER: "p".repeat(32),
};

describe("OTP delivery guard", () => {
  it("allows console delivery in development", () => {
    expect(authEnv.safeParse({ ...base, NODE_ENV: "development" }).success).toBe(true);
  });

  it("rejects console delivery in production, explicit or defaulted", () => {
    for (const env of [{ ...base, NODE_ENV: "production" }, { ...base, NODE_ENV: "production", OTP_DELIVERY: "console" }]) {
      const result = authEnv.safeParse(env);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(["OTP_DELIVERY"]);
    }
  });
});
