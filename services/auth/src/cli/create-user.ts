// Creates a staff/expert account with a password. Farmers self-register by OTP.
// Usage: pnpm --filter @agriex/auth create-user -- --email a@b.c --role admin
// The password is read from a prompt so it never lands in shell history.
import { mongoOptions, ROLES, type Role } from "@agriex/node-common";
import { hash } from "@node-rs/argon2";
import mongoose from "mongoose";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { config } from "../config.js";
import { User } from "../models.js";

const { values } = parseArgs({ options: { email: { type: "string" }, role: { type: "string", default: "expert" }, name: { type: "string" } } });
if (!values.email || !(ROLES as readonly string[]).includes(values.role!)) {
  console.error(`--email required; --role one of ${ROLES.join(", ")}`);
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
const password = await rl.question("Password (min 12 chars): ");
rl.close();
if (password.length < 12) {
  console.error("Password too short.");
  process.exit(1);
}

await mongoose.connect(config.MONGODB_URI_AUTH, mongoOptions(config.NODE_ENV));
await User.create({ email: values.email, name: values.name, roles: [values.role as Role], passwordHash: await hash(password) });
console.log(`Created ${values.role} ${values.email}`);
await mongoose.disconnect();
