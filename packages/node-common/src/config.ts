import { z } from "zod";

/**
 * Parse process.env against a schema once, at boot. A service that starts with
 * bad config fails loudly here instead of at the first request that needs it.
 */
export function loadConfig<S extends z.ZodType>(schema: S, env: NodeJS.ProcessEnv = process.env): z.infer<S> {
  const result = schema.safeParse(env);
  if (!result.success) {
    console.error("Invalid configuration:\n" + z.prettifyError(result.error));
    process.exit(1);
  }
  return result.data;
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "mongo"]);

/**
 * Mongoose builds indexes on model load (autoIndex), so a dev process pointed at a
 * shared database mutates it just by starting. Refuse that unless explicitly allowed.
 */
export function assertSafeMongoUri(uri: string, nodeEnv: string, allowRemote = false): void {
  if (nodeEnv === "production" || allowRemote) return;
  const hosts = uri.replace(/^mongodb(\+srv)?:\/\//, "").split("/")[0]!.split("@").pop()!.split(",");
  const remote = hosts.map((h) => h.replace(/:\d+$/, "")).filter((h) => !LOCAL_HOSTS.has(h));
  if (remote.length > 0) {
    console.error(`Refusing to start: NODE_ENV=${nodeEnv} but MongoDB host(s) ${remote.join(", ")} are not local. Set ALLOW_REMOTE_DB=1 if intended.`);
    process.exit(1);
  }
}

export const commonEnv = {
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  ALLOW_REMOTE_DB: z.stringbool().default(false),
};
