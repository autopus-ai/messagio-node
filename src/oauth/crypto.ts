import { createHash, randomBytes } from "node:crypto";
import { MsgmcpError } from "../errors.js";
import { check } from "../validation.js";
export function pkceChallenge(verifier: string): string {
  check(
    typeof verifier === "string" && /^[A-Za-z0-9._~-]{43,128}$/.test(verifier),
  );
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}
export function authorizationSecrets() {
  const state = randomBytes(32).toString("base64url");
  for (let i = 0; i < 3; i++) {
    const verifier = randomBytes(32).toString("base64url");
    if (verifier !== state)
      return { state, verifier, challenge: pkceChallenge(verifier) };
  }
  throw new MsgmcpError("protocol");
}
