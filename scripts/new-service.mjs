// Scaffolds a service wired like the existing ones (config, auth, health, logging).
// Usage: pnpm new:service <name> --lang node|python --port <port>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { lang: { type: "string", default: "node" }, port: { type: "string" } } });
const name = positionals[0];
if (!name || !/^[a-z][a-z0-9-]{1,30}$/.test(name) || !["node", "python"].includes(values.lang) || !/^\d{4,5}$/.test(values.port ?? "")) {
  console.error("Usage: pnpm new:service <kebab-name> --lang node|python --port <port>");
  process.exit(1);
}
const dir = new URL(`../services/${name}/`, import.meta.url);
if (existsSync(dir)) {
  console.error(`services/${name} already exists.`);
  process.exit(1);
}

const ENV = name.toUpperCase().replace(/-/g, "_");
const snake = name.replace(/-/g, "_");
const files = {};

if (values.lang === "node") {
  files["package.json"] = JSON.stringify(
    {
      name: `@agriex/${name}`,
      version: "0.0.0",
      private: true,
      type: "module",
      scripts: {
        dev: "tsx watch --conditions=development --env-file-if-exists=../../.env src/index.ts",
        build: "tsc -p tsconfig.json",
        start: "node --env-file-if-exists=../../.env dist/index.js",
        typecheck: "tsc -p tsconfig.json --noEmit",
        test: "vitest run --passWithNoTests",
      },
      dependencies: { "@agriex/node-common": "workspace:*", express: "^5.1.0", zod: "^4.0.0" },
      devDependencies: { "@agriex/tsconfig": "workspace:*", "@types/express": "^5.0.0", "@types/node": "^22.10.0", tsx: "^4.19.0", vitest: "^3.2.0" },
    },
    null,
    2,
  );
  files["tsconfig.json"] = `{ "extends": "@agriex/tsconfig/node.json", "compilerOptions": { "rootDir": "src", "outDir": "dist" }, "include": ["src"], "exclude": ["src/**/*.test.ts"] }\n`;
  files["vitest.config.ts"] = `import { defineConfig } from "vitest/config";\nexport default defineConfig({ resolve: { conditions: ["development"] } });\n`;
  files["src/config.ts"] = `import { commonEnv, loadConfig } from "@agriex/node-common";
import { z } from "zod";

export const config = loadConfig(
  z.object({
    ...commonEnv,
    ${ENV}_PORT: z.coerce.number().int().default(${values.port}),
    AUTH_URL: z.url(),
    JWT_ISSUER: z.string().min(1),
    JWT_AUDIENCE: z.string().min(1),
  }),
);
`;
  files["src/app.ts"] = `import { errorHandler, type Logger, requestId, requireAuth, type Verify } from "@agriex/node-common";
import express, { type Express } from "express";

export function createApp(deps: { verify: Verify; log: Logger }): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(requestId(), express.json({ limit: "64kb" }));
  app.get("/health", (_req, res) => res.json({ ok: true, service: "${name}" }));

  const r = express.Router();
  r.use(requireAuth(deps.verify));
  r.get("/hello", (req, res) => res.json({ hello: req.principal!.userId }));

  app.use("/", r);
  app.use(errorHandler(deps.log));
  return app;
}
`;
  files["src/index.ts"] = `import { createLogger, createVerifier } from "@agriex/node-common";
import { createApp } from "./app.js";
import { config } from "./config.js";

const log = createLogger("${name}");
const verify = createVerifier({ issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE, keys: \`\${config.AUTH_URL}/.well-known/jwks.json\` });
const server = createApp({ verify, log }).listen(config.${ENV}_PORT, "127.0.0.1", () => log.info(\`${name} listening on :\${config.${ENV}_PORT}\`));
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => server.close(() => process.exit(0)));
`;
} else {
  files["package.json"] = JSON.stringify(
    {
      name: `@agriex/${name}`,
      version: "0.0.0",
      private: true,
      description: "Python service. This file only lets Turborepo run it alongside the Node services.",
      scripts: { dev: `uv run --package agriex-${name} python -m agriex_${snake}`, test: `uv run --package agriex-${name} pytest -q`, lint: "uv run ruff check src tests", typecheck: "uv run ruff check src tests" },
    },
    null,
    2,
  );
  files["pyproject.toml"] = `[project]
name = "agriex-${name}"
version = "0.0.0"
requires-python = ">=3.12"
dependencies = ["agriex-common", "fastapi>=0.115", "uvicorn[standard]>=0.32"]

[tool.uv.sources]
agriex-common = { workspace = true }

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"
`;
  files[`src/agriex_${snake}/__init__.py`] = "";
  files[`src/agriex_${snake}/settings.py`] = `from agriex_common import ServiceSettings


class Settings(ServiceSettings):
    ${snake}_port: int = ${values.port}


settings = Settings()
`;
  files[`src/agriex_${snake}/main.py`] = `from typing import Annotated

from agriex_common import Principal, Verifier, require_auth
from fastapi import Depends, FastAPI

from .settings import settings


def create_app(verifier: Verifier) -> FastAPI:
    app = FastAPI(title="agriex-${name}")
    CurrentUser = Annotated[Principal, Depends(require_auth(verifier))]

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "service": "${name}"}

    @app.get("/hello")
    def hello(user: CurrentUser) -> dict:
        return {"hello": user.user_id}

    return app


app = create_app(Verifier(settings.jwks_url, settings.jwt_issuer, settings.jwt_audience))
`;
  files[`src/agriex_${snake}/__main__.py`] = `import uvicorn

from .settings import settings

uvicorn.run(
    "agriex_${snake}.main:app",
    host="127.0.0.1",
    port=settings.${snake}_port,
    reload=settings.node_env == "development",
)
`;
  files["tests/.gitkeep"] = "";
}

for (const [path, content] of Object.entries(files)) {
  const url = new URL(path, dir);
  mkdirSync(new URL(".", url), { recursive: true });
  writeFileSync(url, content.endsWith("\n") || content === "" ? content : content + "\n");
}

if (values.lang === "python") {
  // Register with the uv workspace; Node services share services/, so no glob.
  const root = new URL("../pyproject.toml", import.meta.url);
  const toml = readFileSync(root, "utf8");
  const updated = toml.replace(/members = \[([^\]]*)\]/, (_m, list) => `members = [${list}, "services/${name}"]`);
  if (updated === toml) throw new Error("could not find [tool.uv.workspace] members in pyproject.toml");
  writeFileSync(root, updated);
}

console.log(`Created services/${name} (${values.lang}). Finish wiring it up:

  1. .env and .env.example:
       ${ENV}_PORT=${values.port}
       ${ENV}_URL=http://127.0.0.1:${values.port}
  2. services/gateway/src/routes.ts — add:
       { prefix: "/api/${name}", target: env.${ENV}_URL, public: false },
     and ${ENV}_URL: z.url() in services/gateway/src/config.ts
  3. ${values.lang === "node" ? "pnpm install" : "uv sync --all-packages"}
`);
