import { createLogger, createVerifier } from "@agriex/node-common";
import { Redis } from "ioredis";
import { createGateway } from "./app.js";
import { config } from "./config.js";
import { routes } from "./routes.js";

const log = createLogger("gateway");
const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
const verify = createVerifier({ issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE, keys: `${config.AUTH_URL}/.well-known/jwks.json` });

const app = createGateway({ routes: routes(config), verify, redis, allowedOrigins: config.ALLOWED_ORIGINS, trustProxy: config.TRUST_PROXY, log });
const server = app.listen(config.GATEWAY_PORT, config.GATEWAY_HOST, () => log.info(`gateway listening on ${config.GATEWAY_HOST}:${config.GATEWAY_PORT}`));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    server.close();
    void redis.quit().finally(() => process.exit(0));
  });
}
