# Agriex

Field-level AI advice, season roadmaps and open agricultural data for farmers.

A polyglot monorepo: a Next.js website, an Expo (React Native) app, an API
gateway, and microservices in Node.js and Python, all started by one command.
Website and app are two clients of the same gateway, so they share one backend
and one set of databases.

## Quick start

Requires Node ≥ 22.12, pnpm 10, [uv](https://docs.astral.sh/uv/), Docker.

```bash
pnpm setup   # writes .env with a fresh signing key, installs JS + Python deps
pnpm dev     # starts Mongo + Redis in Docker, then every service, the web app and Metro
```

Open http://localhost:3000, sign in with any Indian mobile number; in development
the OTP is printed in the `@agriex/auth` log.

| Command | Does |
|---|---|
| `pnpm dev` | Infra up, then all services + web + Metro (mobile) with hot reload |
| `pnpm --filter @agriex/mobile bundle:android` | Production Android JS bundle (no SDK needed) |
| `pnpm test` | All Node (Vitest) and Python (pytest) tests — needs `pnpm infra:up` |
| `pnpm typecheck` / `pnpm lint` / `pnpm build` | Across the workspace |
| `pnpm --filter @agriex/web budget` | Fails if a page's first-load JS exceeds its budget (run after build) |
| `pnpm new:service <name> --lang node\|python --port <n>` | Scaffold a service wired like the others |
| `pnpm --filter @agriex/auth create-user -- --email … --role admin` | Staff/expert account (password prompted) |

## Layout

```
apps/web/            Next.js 16 (App Router, Cache Components) · shadcn/ui · Magic UI · Aceternity
apps/mobile/         Expo SDK 58 (React Native) — same features as web, native token mode
packages/shared/     client code shared by web + mobile: API types, phone parsing, brand colours
services/gateway/    Node — the only public API: token check, rate limit, CSRF guard, routing
services/auth/       Node — in-house identity: phone OTP, password, rotating sessions, JWKS
services/core/       Node — farms and fields (GeoJSON, 2dsphere-indexed)
services/intelligence/ Python (FastAPI) — crop advisor: guide search + cited answers
services/data/       Python (FastAPI) — field weather + alerts; consumes farm events from core
packages/node-common/  config validation, logging, request ids, JWT verify, rate limiting
packages/tsconfig/     shared TS config
py/agriex_common/      Python twin of node-common (settings, JWT verify)
infra/                 docker-compose for local Mongo (27018) and Redis (6380)
scripts/               setup, service generator
```

Each service owns its database, so one can move to a different store (e.g.
PostGIS for the data service) without touching the others.

## Mobile app

```bash
cp apps/mobile/.env.example apps/mobile/.env   # API URL compiled into the app
pnpm --filter @agriex/mobile android           # needs an emulator or Expo Go
```

- The Android emulator reaches this machine's gateway at `10.0.2.2:4000` (the default).
- A physical phone needs your LAN IP in `EXPO_PUBLIC_API_URL` **and**
  `GATEWAY_HOST=0.0.0.0` in the root `.env` — which exposes the gateway to your network.
- The app never touches a database. It sends `x-agx-client: native`, gets its
  refresh token in the response body, and keeps it in the Keychain/Keystore
  (`expo-secure-store`); the access token lives only in memory.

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

## Crop advisor

Answers come only from imported guides, always with the quoted passage and its
source. If no guide covers the question, it is recorded for an agronomist and **no
model is asked**.

```bash
# Import a guide (provenance is mandatory: answers cite it back to farmers)
uv run --package agriex-intelligence python -m agriex_intelligence.ingest guide.pdf \
  --title "…" --publisher "…" --url "…" --licence "…" --crop paddy
# Score retrieval, escalation and citations on a golden question set
uv run --package agriex-intelligence python -m agriex_intelligence.evaluate golden.jsonl
```

- `ADVISOR_MODEL=stand-in` (default): quotes the best-matching sentence verbatim.
  Free, but it can't reason about the question — for development only.
- `ADVISOR_MODEL=groq`: a free open model on Groq (`LLM_MODEL`, default
  `openai/gpt-oss-120b`) via its OpenAI-compatible API; needs `GROQ_API_KEY`.
  The model must return passage numbers and exact quotes as strict JSON.
  Free limits are small (~1,000 requests/day, 8,000 tokens/min ≈ 4–5 questions/min).
- `ADVISOR_MODEL=claude-opus-5-5`: optional paid upgrade with built-in citations.
- Every citation is checked against the passage it cites; an unverifiable one sends
  the question to an agronomist instead.
- Search is keyword-based (BM25). Non-English questions are translated to English
  first when `TRANSLATION_PROVIDER=bhashini`; with the stand-in they are searched as-is
  and the response says `translated: false`.

### Voice

The apps record a short question (16 kHz mono, 32 kbps) and send it to
`/api/intelligence/voice/ask`; answers are read aloud by the phone's or browser's
own text-to-speech (free, no audio download). Speech-to-text providers:
`SPEECH_PROVIDER=stand-in` (answers 503 "not configured" — never a fake transcript),
`groq-whisper` (free, uses `GROQ_API_KEY`) or `bhashini` (free, Govt of India;
register at bhashini.gov.in; needs `ffmpeg` on the host).

## Field alerts

Core writes each farm and a `farm.upserted` event in one Mongo transaction
(outbox); a relay publishes it to the Redis stream `agriex:farms:v1`. The data
service keeps its own copy of field locations, fetches forecasts per ~5 km grid
cell every 3 hours, and stores alerts: rain (skip irrigation), spray window,
heat, cold. Rule thresholds are in `services/data/src/agriex_data/rules.py` and
are **defaults pending agronomist review**.

```bash
uv run --package agriex-data python -m agriex_data.run_alerts   # run once now
```

**Weather licence:** Open-Meteo's free API is for non-commercial use only and
its data is CC BY 4.0 — the attribution is returned with every alert and shown
in both apps. Production needs IMD (registration) or a paid Open-Meteo plan.

## Database scaling

- Every connection uses [`mongoOptions()`](packages/node-common/src/mongo.ts):
  majority-acknowledged writes, primary reads, retryable reads/writes.
- `staleOk(query)` sends one query to a secondary (≤ 90 s stale). Only for shared,
  slow-changing data — never auth or read-after-write.
- Each collection declares its shard key (or why it stays unsharded) in its
  service's `models.ts`; `sharding.test.ts` fails if a unique index would block
  sharding it later.
- `cached()` is a read-through Redis cache for hot shared reads.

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
