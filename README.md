# Agriex

Field-level AI advice, season roadmaps and open agricultural data for farmers.

A polyglot monorepo: a Next.js client, an API gateway, and microservices in
Node.js and Python, all started by one command.

## Quick start

Requires Node ≥ 22.12, pnpm 10, [uv](https://docs.astral.sh/uv/), Docker.

```bash
pnpm setup   # writes .env with a fresh signing key, installs JS + Python deps
pnpm dev     # starts Mongo + Redis in Docker, then every service and the web app
```

Open http://localhost:3000, sign in with any Indian mobile number; in development
the OTP is printed in the `@agriex/auth` log.

| Command | Does |
|---|---|
| `pnpm dev` | Infra up, then all services + web with hot reload |
| `pnpm test` | All Node (Vitest) and Python (pytest) tests — needs `pnpm infra:up` |
| `pnpm typecheck` / `pnpm lint` / `pnpm build` | Across the workspace |
| `pnpm --filter @agriex/web budget` | Fails if a page's first-load JS exceeds its budget (run after build) |
| `pnpm new:service <name> --lang node\|python --port <n>` | Scaffold a service wired like the others |
| `pnpm --filter @agriex/auth create-user -- --email … --role admin` | Staff/expert account (password prompted) |

## Layout

```
apps/web/            Next.js 16 (App Router, Cache Components) · shadcn/ui · Magic UI · Aceternity
services/gateway/    Node — the only public API: token check, rate limit, CSRF guard, routing
services/auth/       Node — in-house identity: phone OTP, password, rotating sessions, JWKS
services/core/       Node — farms and fields (GeoJSON, 2dsphere-indexed)
services/intelligence/ Python (FastAPI) — AI advice; placeholder model for now
packages/node-common/  config validation, logging, request ids, JWT verify, rate limiting
packages/tsconfig/     shared TS config
py/agriex_common/      Python twin of node-common (settings, JWT verify)
infra/                 docker-compose for local Mongo (27018) and Redis (6380)
scripts/               setup, service generator
```

Each service owns its database, so one can move to a different store (e.g.
PostGIS for the data service) without touching the others.

## How a request flows

```
browser ──► Next.js :3000 ──/api/*──► gateway :4000 ──► auth :4001
             (same origin,             verifies token,    core :4002
              httpOnly cookies)        rate-limits,       intelligence :8001
                                       blocks bad Origin
```

The browser only ever talks to the Next.js origin, so there is no CORS and the
tokens never touch JavaScript.

## Auth model

- **Farmers**: phone + 6-digit OTP. **Staff/experts**: email + password (Argon2id).
- **Access token**: 10-minute EdDSA (Ed25519) JWT. Every service verifies it
  locally against the auth service's JWKS — no per-request call to auth.
- **Refresh token**: opaque, single-use, rotated on every refresh, stored as a
  peppered HMAC. Replaying a used token revokes the whole session family
  (theft detection); a replay within 15 s is treated as a two-tab race instead.
- Cookies: `agx_at` (path `/`) and `agx_rt` (path `/api/auth` only), both
  httpOnly + SameSite=Lax; the gateway also rejects state-changing requests from
  foreign origins.
- All security numbers live in [`services/auth/src/policy.ts`](services/auth/src/policy.ts).
- **Not in-house by necessity**: SMS delivery. `OTP_DELIVERY=console` in dev;
  a provider plugs in behind [`otp-delivery.ts`](services/auth/src/otp-delivery.ts).
  The auth service **refuses to start in production with console delivery**, so
  sign-in codes can never end up in production logs.

## Performance rules

- Decorative motion (Aceternity/Magic UI) is loaded only after idle and never on
  Data Saver, 2G/3G, ≤2-core devices or `prefers-reduced-motion`
  ([`hero-effects.tsx`](apps/web/components/landing/hero-effects.tsx)).
- Server Components by default; session-dependent UI streams behind `<Suspense>`
  so the static shell is prerendered.
- First-load JS budget is enforced by `pnpm --filter @agriex/web budget`.

## Safety rails

- Dev refuses to start against a non-local MongoDB (Mongoose `autoIndex` would
  write to it). Override with `ALLOW_REMOTE_DB=1`.
- Infra uses non-default host ports so it can't collide with a local database.
- Config is validated once at boot in each service (`zod` / `pydantic-settings`).
