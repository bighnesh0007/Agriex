import { commonEnv, loadConfig } from "@agriex/node-common";
import { z } from "zod";

export const config = loadConfig(
  z.object({
    ...commonEnv,
    GATEWAY_PORT: z.coerce.number().int().default(4000),
    // Loopback by default. Set to 0.0.0.0 (or a LAN IP) only to test the app on a
    // physical phone; it exposes the gateway to your network.
    GATEWAY_HOST: z.string().default("127.0.0.1"),
    REDIS_URL: z.string().startsWith("redis"),
    AUTH_URL: z.url(),
    CORE_URL: z.url(),
    INTELLIGENCE_URL: z.url(),
    DATA_URL: z.url(),
    JWT_ISSUER: z.string().min(1),
    JWT_AUDIENCE: z.string().min(1),
    // Hops whose X-Forwarded-For we believe (Express syntax). Without this every
    // request behind the Next.js server or a load balancer shares one rate-limit bucket.
    TRUST_PROXY: z.string().default("loopback"),
    ALLOWED_ORIGINS: z.string().transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),
  }),
);
