// Creates .env from .env.example with freshly generated secrets.
// Never overwrites an existing .env: rotating keys silently would log everyone out.
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const target = new URL("../.env", import.meta.url);
if (existsSync(target)) {
  console.log(".env already exists — leaving it alone.");
  process.exit(0);
}

const { privateKey } = generateKeyPairSync("ed25519");
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString().trim();

const values = {
  JWT_PRIVATE_KEY: pem.replace(/\n/g, "\\n"),
  JWT_KEY_ID: `k-${new Date().toISOString().slice(0, 10)}-${randomBytes(3).toString("hex")}`,
  TOKEN_PEPPER: randomBytes(32).toString("base64url"),
};

const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
const out = example.replace(/^(\w+)=$/gm, (line, key) => (key in values ? `${key}=${values[key]}` : line));
writeFileSync(target, out, { mode: 0o600 });
console.log("Wrote .env with a new signing key and pepper.");
