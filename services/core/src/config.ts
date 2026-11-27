import { assertSafeMongoUri, commonEnv, loadConfig } from "@agriex/node-common";
import { z } from "zod";

export const config = loadConfig(
  z.object({
    ...commonEnv,
    CORE_PORT: z.coerce.number().int().default(4002),
    MONGODB_URI_CORE: z.string().startsWith("mongodb"),
    REDIS_URL: z.string().startsWith("redis"),
    AUTH_URL: z.url(),
    JWT_ISSUER: z.string().min(1),
    JWT_AUDIENCE: z.string().min(1),
  }),
);

assertSafeMongoUri(config.MONGODB_URI_CORE, config.NODE_ENV, config.ALLOW_REMOTE_DB);
