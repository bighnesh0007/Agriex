import { createLogger, createVerifier, mongoOptions } from "@agriex/node-common";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { config } from "./config.js";

const log = createLogger("core");
await mongoose.connect(config.MONGODB_URI_CORE, mongoOptions(config.NODE_ENV));
const verify = createVerifier({ issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE, keys: `${config.AUTH_URL}/.well-known/jwks.json` });

const server = createApp({ verify, log }).listen(config.CORE_PORT, "127.0.0.1", () => log.info(`core listening on :${config.CORE_PORT}`));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    server.close();
    void mongoose.disconnect().finally(() => process.exit(0));
  });
}
