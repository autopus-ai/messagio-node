import { createHmac } from "node:crypto";
import { MsgmcpError } from "./errors.js";
import { userIdPattern } from "./crm-ingest-validation.js";

// An identity token lets a browser or app attach a user id to events sent with a publishable
// key. The customer's backend signs it with a workspace identity secret, so the device can
// prove which user it speaks for without ever holding a secret. The format is the contract's
// identity_token: a compact HS256 JWS whose header is exactly {"alg","kid"} and whose claims
// are exactly {"wid","sub","iat","exp"}, in that order, with no whitespace.

export interface IdentityTokenInput {
  // The customer's own user id; it becomes sub and must equal the user_id the device sends.
  readonly externalId: string;
  // The workspace the publishable key belongs to; the server refuses a token for another.
  readonly workspaceId: string;
  // Lifetime in whole seconds, at most seven days.
  readonly ttl: number;
  // When the token is issued, as unix seconds or a Date. Defaults to now.
  readonly issuedAt?: number | Date;
}

const secretPattern = /^msk_id_[A-Za-z0-9_-]{43}$/;
const kidPattern = /^ik_[0-9a-f]{16}$/;
const workspacePattern = /^[!-~]{1,128}$/;
const maximumTtl = 604_800;

const segment = (value: object) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

function issued(value: number | Date | undefined): number {
  if (value === undefined) return Math.floor(Date.now() / 1000);
  const seconds = value instanceof Date ? Math.floor(value.getTime() / 1000) : value;
  if (!Number.isSafeInteger(seconds) || seconds < 0) throw new MsgmcpError("validation");
  return seconds;
}

// signIdentityToken never logs or returns the secret. The HMAC key is the UTF-8 bytes of the
// whole secret string, prefix included, exactly as the server verifies it.
export function signIdentityToken(input: IdentityTokenInput, secret: string, kid: string): string {
  if (!input || typeof input !== "object") throw new MsgmcpError("validation");
  const { externalId, workspaceId, ttl } = input;
  if (typeof secret !== "string" || !secretPattern.test(secret)) throw new MsgmcpError("validation");
  if (typeof kid !== "string" || !kidPattern.test(kid)) throw new MsgmcpError("validation");
  if (typeof externalId !== "string" || !userIdPattern.test(externalId)) throw new MsgmcpError("validation");
  if (typeof workspaceId !== "string" || !workspacePattern.test(workspaceId)) throw new MsgmcpError("validation");
  if (!Number.isSafeInteger(ttl) || ttl < 1 || ttl > maximumTtl) throw new MsgmcpError("validation");
  const iat = issued(input.issuedAt);
  const signing = `${segment({ alg: "HS256", kid })}.${segment({ wid: workspaceId, sub: externalId, iat, exp: iat + ttl })}`;
  const signature = createHmac("sha256", Buffer.from(secret, "utf8")).update(signing).digest("base64url");
  return `${signing}.${signature}`;
}
