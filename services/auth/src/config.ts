import { assertSafeMongoUri, commonEnv, loadConfig } from "@agriex/node-common";
import { z } from "zod";

export const config = loadConfig(
  z.object({
    ...commonEnv,
    AUTH_PORT: z.coerce.number().int().default(4001),
    MONGODB_URI_AUTH: z.string().startsWith("mongodb"),
    REDIS_URL: z.string().startsWith("redis"),
    JWT_ISSUER: z.string().min(1),
    JWT_AUDIENCE: z.string().min(1),
    JWT_PRIVATE_KEY: z.string().includes("PRIVATE KEY", { message: "run `pnpm setup` to generate a key" }),
    JWT_KEY_ID: z.string().min(1),
    TOKEN_PEPPER: z.string().min(32),
    OTP_DELIVERY: z.enum(["console"]).default("console"),
  }),
);

assertSafeMongoUri(config.MONGODB_URI_AUTH, config.NODE_ENV, config.ALLOW_REMOTE_DB);

export type Config = typeof config;
