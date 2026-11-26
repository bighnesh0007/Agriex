import { createLogger } from "@agriex/node-common";
import { Redis } from "ioredis";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { loadSigningKeys } from "./keys.js";
import { consoleDelivery } from "./otp-delivery.js";

const log = createLogger("auth");

await mongoose.connect(config.MONGODB_URI_AUTH, { autoIndex: config.NODE_ENV !== "production" });
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
const keys = await loadSigningKeys(config.JWT_PRIVATE_KEY, config.JWT_KEY_ID);

const app = createApp({
  keys,
  issuer: config.JWT_ISSUER,
  audience: config.JWT_AUDIENCE,
  pepper: config.TOKEN_PEPPER,
  redis,
  otp: consoleDelivery(log),
  log,
  secureCookies: config.NODE_ENV === "production",
});

const server = app.listen(config.AUTH_PORT, "127.0.0.1", () => log.info(`auth listening on :${config.AUTH_PORT}`));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    server.close();
    void Promise.allSettled([mongoose.disconnect(), redis.quit()]).then(() => process.exit(0));
  });
}
