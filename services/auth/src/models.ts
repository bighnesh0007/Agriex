import { ROLES, type ShardDecision } from "@agriex/node-common";
import mongoose, { Schema, type InferSchemaType } from "mongoose";

const userSchema = new Schema(
  {
    // Farmers sign in by phone (E.164); staff and experts by email + password.
    phone: { type: String, unique: true, sparse: true },
    email: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
    passwordHash: { type: String, select: false },
    name: { type: String, trim: true, maxlength: 120 },
    locale: { type: String, default: "en" },
    roles: { type: [{ type: String, enum: ROLES }], default: ["farmer"] },
    status: { type: String, enum: ["active", "disabled"], default: "active" },
  },
  { timestamps: true },
);
export type UserDoc = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId };
export const User = mongoose.model("User", userSchema);

const otpSchema = new Schema({
  phone: { type: String, required: true, unique: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { shardKey: { phone: 1 } });
export const OtpChallenge = mongoose.model("OtpChallenge", otpSchema);

// One document per issued refresh token. Tokens in a family descend from a single
// sign-in; replaying a used token revokes the whole family.
const refreshSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  familyId: { type: String, required: true, index: true },
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  usedAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null },
  userAgent: String,
  ip: String,
  createdAt: { type: Date, default: () => new Date() },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { shardKey: { tokenHash: 1 } });
export const RefreshToken = mongoose.model("RefreshToken", refreshSchema);

const authEventSchema = new Schema({
  type: { type: String, required: true },
  userId: { type: Schema.Types.ObjectId, index: true },
  ip: String,
  userAgent: String,
  detail: Schema.Types.Mixed,
  at: { type: Date, default: () => new Date(), index: true },
}, { shardKey: { _id: "hashed" } });
export const AuthEvent = mongoose.model("AuthEvent", authEventSchema);

/**
 * How each collection would be sharded, decided now so sharding later is a
 * config change, not a migration. Checked by sharding.test.ts.
 */
export const SHARDING: Record<string, ShardDecision> = {
  User: {
    unsharded:
      "unique on both phone and email, and a sharded collection can enforce only one; ~1 small doc per farmer fits a replica set",
  },
  // Random-looking keys spread evenly even with ranged sharding, and every hot query is by this key.
  OtpChallenge: { shardKey: { phone: 1 } },
  RefreshToken: { shardKey: { tokenHash: 1 } },
  // Append-only audit log: hashed _id avoids a hot "latest" shard.
  AuthEvent: { shardKey: { _id: "hashed" } },
};
