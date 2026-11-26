import { pino, type Logger } from "pino";

export type { Logger };

export function createLogger(service: string): Logger {
  return pino({
    name: service,
    level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "production" ? "info" : "debug"),
    // Belt and braces: never let credentials reach the log stream.
    redact: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.code", "*.refreshToken"],
  });
}
