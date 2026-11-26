import { assertSafeMongoUri, loadConfig } from "@agriex/node-common";
import { authEnv } from "./env.js";

export const config = loadConfig(authEnv);

assertSafeMongoUri(config.MONGODB_URI_AUTH, config.NODE_ENV, config.ALLOW_REMOTE_DB);

export type Config = typeof config;
