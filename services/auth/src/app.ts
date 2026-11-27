import { createVerifier, errorHandler, hit, HttpError, type Logger, type RedisLike, requestId, requireAuth } from "@agriex/node-common";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import cookieParser from "cookie-parser";
import express, { type CookieOptions, type Express, type Request, type Response } from "express";
import { createLocalJWKSet } from "jose";
import { z } from "zod";
import { AuthEvent, OtpChallenge, User, type UserDoc } from "./models.js";
import type { OtpDelivery } from "./otp-delivery.js";
import * as policy from "./policy.js";
import { generateOtp, issueRefreshToken, peppered, revokeByToken, rotateRefreshToken, safeEqual, signAccessToken, type TokenDeps } from "./tokens.js";

export interface AppDeps extends TokenDeps {
  redis: RedisLike;
  otp: OtpDelivery;
  log: Logger;
  secureCookies: boolean;
}

const phoneSchema = z.string().regex(/^\+[1-9]\d{7,14}$/, "phone must be E.164, e.g. +919812345678");
const otpRequestBody = z.object({ phone: phoneSchema });
const otpVerifyBody = z.object({ phone: phoneSchema, code: z.string().regex(new RegExp(`^\\d{${policy.OTP_LENGTH}}$`)) });
const passwordLoginBody = z.object({ email: z.email(), password: z.string().min(1).max(256) });
const nativeTokenBody = z.object({ refreshToken: z.string().min(20).max(256) });

/**
 * True when a native app asks for tokens in the body. A request carrying Origin
 * came from a web page, and a page (say, via XSS) must never be able to read a
 * refresh token — so that combination is refused outright.
 */
function nativeClient(req: Request): boolean {
  if (req.header(policy.NATIVE_CLIENT_HEADER) !== "native") return false;
  if (req.header("origin")) throw new HttpError(400, "native_mode_not_allowed_from_browser");
  return true;
}

// Verifying against a real hash when the user doesn't exist keeps response time
// from revealing which emails are registered.
const DUMMY_HASH_PROMISE = argonHash("agriex-timing-equaliser");

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback"); // only the gateway sits in front of us
  app.use(requestId(), express.json({ limit: "16kb" }), cookieParser());

  const verify = createVerifier({ issuer: deps.issuer, audience: deps.audience, keys: createLocalJWKSet({ keys: [deps.keys.publicJwk] }) });

  const cookieBase: CookieOptions = { httpOnly: true, secure: deps.secureCookies, sameSite: "lax" };
  const client = (req: Request) => ({ ip: req.ip, userAgent: req.header("user-agent")?.slice(0, 256) });
  const audit = (type: string, req: Request, userId?: unknown, detail?: unknown) =>
    AuthEvent.create({ type, userId, ...client(req), detail }).catch((err) => deps.log.error({ err }, "audit write failed"));

  async function startSession(req: Request, res: Response, user: UserDoc, familyId?: string, refreshToken?: string) {
    const userId = user._id.toString();
    const accessToken = await signAccessToken(deps, userId, user.roles);
    const rt = refreshToken ?? (await issueRefreshToken(deps, userId, client(req), familyId));
    if (nativeClient(req)) {
      res.json({ user: publicUser(user), accessToken, expiresIn: policy.ACCESS_TOKEN_TTL_S, refreshToken: rt, refreshExpiresIn: policy.REFRESH_TOKEN_TTL_S });
      return;
    }
    res.cookie(policy.COOKIE_ACCESS, accessToken, { ...cookieBase, path: "/", maxAge: policy.ACCESS_TOKEN_TTL_S * 1000 });
    res.cookie(policy.COOKIE_REFRESH, rt, { ...cookieBase, path: policy.REFRESH_COOKIE_PATH, maxAge: policy.REFRESH_TOKEN_TTL_S * 1000 });
    res.json({ user: publicUser(user), accessToken, expiresIn: policy.ACCESS_TOKEN_TTL_S });
  }

  function clearCookies(res: Response) {
    if (res.req && nativeClient(res.req)) return;
    res.clearCookie(policy.COOKIE_ACCESS, { ...cookieBase, path: "/" });
    res.clearCookie(policy.COOKIE_REFRESH, { ...cookieBase, path: policy.REFRESH_COOKIE_PATH });
  }

  const r = express.Router();

  r.get("/.well-known/jwks.json", (_req, res) => {
    res.setHeader("cache-control", "public, max-age=300");
    res.json({ keys: [deps.keys.publicJwk] });
  });

  r.post("/otp/request", async (req, res) => {
    const { phone } = otpRequestBody.parse(req.body);
    const [ipOk, phoneOk] = await Promise.all([
      hit(deps.redis, `rl:otp-ip:${req.ip}`, policy.OTP_REQUESTS_PER_IP),
      hit(deps.redis, `rl:otp-phone:${phone}`, policy.OTP_REQUESTS_PER_PHONE),
    ]);
    if (!ipOk || !phoneOk) throw new HttpError(429, "rate_limited");

    const code = generateOtp();
    await OtpChallenge.findOneAndUpdate(
      { phone },
      { codeHash: peppered(deps.pepper, `${phone}:${code}`), attempts: 0, expiresAt: new Date(Date.now() + policy.OTP_TTL_S * 1000) },
      { upsert: true },
    );
    await deps.otp.send(phone, code);
    audit("otp.requested", req, undefined, { phone });
    // Same response whether or not the number has an account: no enumeration.
    res.status(202).json({ sent: true, expiresIn: policy.OTP_TTL_S });
  });

  r.post("/otp/verify", async (req, res) => {
    const { phone, code } = otpVerifyBody.parse(req.body);
    const challenge = await OtpChallenge.findOneAndUpdate(
      { phone, expiresAt: { $gt: new Date() }, attempts: { $lt: policy.OTP_MAX_ATTEMPTS } },
      { $inc: { attempts: 1 } },
      { new: true },
    );
    if (!challenge || !safeEqual(challenge.codeHash, peppered(deps.pepper, `${phone}:${code}`))) {
      audit("otp.failed", req, undefined, { phone });
      throw new HttpError(401, "invalid_code");
    }
    await challenge.deleteOne();

    const user = (await User.findOneAndUpdate({ phone }, { $setOnInsert: { phone, roles: ["farmer"] } }, { upsert: true, new: true }))!;
    if (user.status !== "active") throw new HttpError(403, "account_disabled");
    audit("login.otp", req, user._id);
    await startSession(req, res, user);
  });

  r.post("/password/login", async (req, res) => {
    if (!(await hit(deps.redis, `rl:pw-ip:${req.ip}`, policy.PASSWORD_LOGINS_PER_IP))) throw new HttpError(429, "rate_limited");
    const { email, password } = passwordLoginBody.parse(req.body);
    const user = await User.findOne({ email: email.toLowerCase() }).select("+passwordHash");
    const ok = await argonVerify(user?.passwordHash ?? (await DUMMY_HASH_PROMISE), password);
    if (!user || !user.passwordHash || !ok) {
      audit("login.password_failed", req, user?._id, { email });
      throw new HttpError(401, "invalid_credentials");
    }
    if (user.status !== "active") throw new HttpError(403, "account_disabled");
    audit("login.password", req, user._id);
    await startSession(req, res, user);
  });

  r.post("/refresh", async (req, res) => {
    const presented: unknown = nativeClient(req) ? nativeTokenBody.parse(req.body).refreshToken : req.cookies?.[policy.COOKIE_REFRESH];
    if (typeof presented !== "string") throw new HttpError(401, "no_refresh_token");

    const result = await rotateRefreshToken(deps, presented, client(req));
    if (result.kind === "race") throw new HttpError(409, "refresh_in_progress");
    if (result.kind === "reuse") {
      audit("refresh.reuse_detected", req, result.userId, { familyId: result.familyId });
      deps.log.warn({ userId: result.userId }, "refresh token reuse — family revoked");
    }
    if (result.kind !== "ok") {
      clearCookies(res);
      throw new HttpError(401, "invalid_refresh_token");
    }
    const user = await User.findById(result.userId);
    if (!user || user.status !== "active") {
      clearCookies(res);
      throw new HttpError(401, "invalid_refresh_token");
    }
    await startSession(req, res, user, undefined, result.token);
  });

  r.post("/logout", async (req, res) => {
    const presented: unknown = nativeClient(req) ? nativeTokenBody.safeParse(req.body).data?.refreshToken : req.cookies?.[policy.COOKIE_REFRESH];
    if (typeof presented === "string") await revokeByToken(deps.pepper, presented);
    clearCookies(res);
    res.status(204).end();
  });

  r.get("/me", requireAuth(verify), async (req, res) => {
    const user = await User.findById(req.principal!.userId);
    if (!user) throw new HttpError(404, "not_found");
    res.json({ user: publicUser(user) });
  });

  app.get("/health", (_req, res) => res.json({ ok: true, service: "auth" }));
  app.use("/", r);
  app.use(errorHandler(deps.log));
  return app;
}

/** Explicit allowlist of fields that may leave the service. */
function publicUser(u: UserDoc) {
  return { id: u._id.toString(), phone: u.phone ?? null, email: u.email ?? null, name: u.name ?? null, locale: u.locale, roles: u.roles };
}

