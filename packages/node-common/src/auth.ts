import type { RequestHandler } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { HttpError } from "./http.js";

export const ROLES = ["farmer", "expert", "fpo_manager", "admin"] as const;
export type Role = (typeof ROLES)[number];

export interface Principal {
  userId: string;
  roles: Role[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      principal?: Principal;
    }
  }
}

export interface VerifierOptions {
  issuer: string;
  audience: string;
  /** Remote JWKS URL, or a key getter (tests pass a local one). */
  keys: string | JWTVerifyGetKey;
}

/**
 * Verifies access tokens locally against the auth service's public keys. jose caches
 * the JWKS and refetches on an unknown `kid`, so key rotation needs no redeploy.
 */
export function createVerifier(opts: VerifierOptions) {
  const getKey = typeof opts.keys === "string" ? createRemoteJWKSet(new URL(opts.keys)) : opts.keys;
  return async function verify(token: string): Promise<Principal> {
    const { payload } = await jwtVerify(token, getKey, {
      issuer: opts.issuer,
      audience: opts.audience,
      algorithms: ["EdDSA"],
    });
    if (typeof payload.sub !== "string") throw new Error("token has no subject");
    const roles = Array.isArray(payload.roles) ? payload.roles.filter((r): r is Role => (ROLES as readonly string[]).includes(r)) : [];
    return { userId: payload.sub, roles };
  };
}

export type Verify = ReturnType<typeof createVerifier>;

export function bearerToken(header: string | undefined): string | undefined {
  const match = header?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/);
  return match?.[1];
}

/** Rejects requests without a valid access token; optionally requires one of `roles`. */
export function requireAuth(verify: Verify, roles?: Role[]): RequestHandler {
  return async (req, _res, next) => {
    const token = bearerToken(req.header("authorization"));
    if (!token) return next(new HttpError(401, "unauthenticated"));
    try {
      req.principal = await verify(token);
    } catch {
      return next(new HttpError(401, "invalid_token"));
    }
    if (roles && !roles.some((r) => req.principal!.roles.includes(r))) {
      return next(new HttpError(403, "forbidden"));
    }
    next();
  };
}
