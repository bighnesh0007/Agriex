import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { SignJWT } from "jose";
import type { Role } from "@agriex/node-common";
import type { SigningKeys } from "./keys.js";
import { RefreshToken } from "./models.js";
import { ACCESS_TOKEN_TTL_S, OTP_LENGTH, REFRESH_RACE_GRACE_MS, REFRESH_TOKEN_TTL_S } from "./policy.js";

export interface TokenDeps {
  keys: SigningKeys;
  issuer: string;
  audience: string;
  pepper: string;
}

/** HMAC rather than a plain hash: a leaked table is useless without the pepper. */
export function peppered(pepper: string, value: string): string {
  return createHmac("sha256", pepper).update(value).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function generateOtp(): string {
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
}

export function signAccessToken(deps: TokenDeps, userId: string, roles: Role[]): Promise<string> {
  // Copy: callers may pass a Mongoose array proxy, which jose cannot structuredClone.
  return new SignJWT({ roles: [...roles] })
    .setProtectedHeader({ alg: "EdDSA", kid: deps.keys.kid, typ: "at+jwt" })
    .setSubject(userId)
    .setIssuer(deps.issuer)
    .setAudience(deps.audience)
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime(`${ACCESS_TOKEN_TTL_S}s`)
    .sign(deps.keys.privateKey);
}

interface ClientInfo {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

export async function issueRefreshToken(deps: TokenDeps, userId: string, client: ClientInfo, familyId: string = randomUUID()): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await RefreshToken.create({
    tokenHash: peppered(deps.pepper, token),
    familyId,
    userId,
    ip: client.ip,
    userAgent: client.userAgent,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_S * 1000),
  });
  return token;
}

export type RotateResult =
  | { kind: "ok"; userId: string; token: string }
  | { kind: "race" }
  | { kind: "reuse"; userId: string; familyId: string }
  | { kind: "invalid" };

/**
 * Single-use refresh: atomically claim the presented token, then mint its successor
 * in the same family. A token presented after it was claimed means a copy exists
 * somewhere else, so the family is revoked and everyone holding it must sign in again.
 */
export async function rotateRefreshToken(deps: TokenDeps, presented: string, client: ClientInfo): Promise<RotateResult> {
  const tokenHash = peppered(deps.pepper, presented);
  const now = new Date();
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, usedAt: null, revokedAt: null, expiresAt: { $gt: now } },
    { $set: { usedAt: now } },
  );
  if (claimed) {
    const token = await issueRefreshToken(deps, claimed.userId.toString(), client, claimed.familyId);
    return { kind: "ok", userId: claimed.userId.toString(), token };
  }

  const existing = await RefreshToken.findOne({ tokenHash });
  // Already-revoked families were handled when the theft was first detected.
  if (!existing || existing.expiresAt <= now || existing.revokedAt) return { kind: "invalid" };
  if (existing.usedAt && now.getTime() - existing.usedAt.getTime() < REFRESH_RACE_GRACE_MS) {
    return { kind: "race" };
  }
  await revokeFamily(existing.familyId);
  return { kind: "reuse", userId: existing.userId.toString(), familyId: existing.familyId };
}

export async function revokeFamily(familyId: string): Promise<void> {
  await RefreshToken.updateMany({ familyId, revokedAt: null }, { $set: { revokedAt: new Date() } });
}

export async function revokeByToken(pepper: string, presented: string): Promise<void> {
  const existing = await RefreshToken.findOne({ tokenHash: peppered(pepper, presented) });
  if (existing) await revokeFamily(existing.familyId);
}
