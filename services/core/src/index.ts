import { createLogger, createVerifier, mongoOptions } from "@agriex/node-common";
import { Redis } from "ioredis";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { startOutboxRelay } from "./outbox.js";

const log = createLogger("core");
await mongoose.connect(config.MONGODB_URI_CORE, mongoOptions(config.NODE_ENV));
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
const stopRelay = startOutboxRelay(redis, log);
const verify = createVerifier({ issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE, keys: `${config.AUTH_URL}/.well-known/jwks.json` });

const server = createApp({ verify, log }).listen(config.CORE_PORT, "127.0.0.1", () => log.info(`core listening on :${config.CORE_PORT}`));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    server.close();
    stopRelay();
    void Promise.allSettled([mongoose.disconnect(), redis.quit()]).then(() => process.exit(0));
  });
}
