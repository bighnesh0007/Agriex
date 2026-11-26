import { bearerToken, errorHandler, HttpError, type Logger, rateLimit, type RedisLike, requestId, type Verify } from "@agriex/node-common";
import express, { type Express, type RequestHandler } from "express";
import { createProxyMiddleware } from "http-proxy-middleware";
import type { Route } from "./routes.js";

const ACCESS_COOKIE = "agx_at";
const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface GatewayDeps {
  routes: Route[];
  verify: Verify;
  redis: RedisLike;
  allowedOrigins: string[];
  trustProxy?: string;
  log: Logger;
}

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of header?.split(";") ?? []) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export function createGateway(deps: GatewayDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", deps.trustProxy ?? "loopback");
  app.use(requestId());

  app.get("/health", async (_req, res) => {
    const checks = await Promise.all(
      deps.routes.map(async (r) => {
        try {
          const resp = await fetch(`${r.target}/health`, { signal: AbortSignal.timeout(1500) });
          return [r.prefix, resp.ok] as const;
        } catch {
          return [r.prefix, false] as const;
        }
      }),
    );
    const ok = checks.every(([, up]) => up);
    res.status(ok ? 200 : 503).json({ ok, services: Object.fromEntries(checks) });
  });

  app.use(rateLimit(deps.redis, "gw", { limit: 600, windowS: 60 }));

  // CSRF: browsers always send Origin on cross-site state-changing requests.
  // Server-to-server callers (Next.js server, mobile apps) send none and aren't a CSRF vector.
  const originGuard: RequestHandler = (req, _res, next) => {
    const origin = req.header("origin");
    if (UNSAFE.has(req.method) && origin && !deps.allowedOrigins.includes(origin)) return next(new HttpError(403, "bad_origin"));
    next();
  };
  app.use(originGuard);

  for (const route of deps.routes) {
    const authenticate: RequestHandler = async (req, _res, next) => {
      // Never trust identity headers from outside.
      delete req.headers["x-user-id"];
      const token = bearerToken(req.header("authorization")) ?? readCookie(req.header("cookie"), ACCESS_COOKIE);
      if (route.public) {
        if (token) req.headers.authorization = `Bearer ${token}`;
        return next();
      }
      if (!token) return next(new HttpError(401, "unauthenticated"));
      try {
        await deps.verify(token);
      } catch {
        return next(new HttpError(401, "invalid_token"));
      }
      // Services verify again themselves; the gateway check just fails fast at the edge.
      req.headers.authorization = `Bearer ${token}`;
      next();
    };

    app.use(
      route.prefix,
      authenticate,
      createProxyMiddleware({
        target: route.target,
        changeOrigin: true,
        xfwd: true,
        proxyTimeout: 30_000,
        on: {
          error: (err, _req, res) => {
            deps.log.error({ err, target: route.target }, "upstream error");
            if ("writeHead" in res && !res.headersSent) {
              res.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: "bad_gateway" }));
            }
          },
        },
      }),
    );
  }

  app.use((_req, _res, next) => next(new HttpError(404, "not_found")));
  app.use(errorHandler(deps.log));
  return app;
}
