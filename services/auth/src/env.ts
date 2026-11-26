import { commonEnv } from "@agriex/node-common";
import { z } from "zod";

// Kept apart from config.ts so it can be tested without process.env or process.exit.
export const authEnv = z
  .object({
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
  })
  // Console delivery writes every sign-in code to the logs. Fine on a laptop; in
  // production it hands account access to anyone who can read them.
  .refine((env) => env.NODE_ENV !== "production" || env.OTP_DELIVERY !== "console", {
    path: ["OTP_DELIVERY"],
    message: "console delivery is not allowed in production; configure an SMS provider",
  });
