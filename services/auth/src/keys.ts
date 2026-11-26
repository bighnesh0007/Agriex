import { createPrivateKey, createPublicKey } from "node:crypto";
import { exportJWK, type JWK } from "jose";

export interface SigningKeys {
  kid: string;
  privateKey: ReturnType<typeof createPrivateKey>;
  publicJwk: JWK;
}

export async function loadSigningKeys(pem: string, kid: string): Promise<SigningKeys> {
  const privateKey = createPrivateKey(pem.replace(/\\n/g, "\n"));
  if (privateKey.asymmetricKeyType !== "ed25519") throw new Error("JWT_PRIVATE_KEY must be an Ed25519 key");
  const publicJwk = { ...(await exportJWK(createPublicKey(privateKey))), kid, alg: "EdDSA", use: "sig" };
  return { kid, privateKey, publicJwk };
}
