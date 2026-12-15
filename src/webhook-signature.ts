import { createHmac, timingSafeEqual } from "node:crypto";
import { check } from "./validation.js";

// A plain header record is what Node's IncomingHttpHeaders and most frameworks hand a receiver;
// a Headers instance is what the fetch API hands one. Both are read without case sensitivity.
export type WebhookHeaders =
  | Headers
  | Record<string, string | readonly string[] | undefined>;

// The raw body must be the exact bytes that arrived. A re-serialized JSON value is a different
// byte string, so it would never verify; that is why no parsed object is accepted here.
export interface WebhookSignatureInput {
  payload: string | Uint8Array;
  secret: string;
  headers?: WebhookHeaders;
  signature?: string;
  timestamp?: string;
  toleranceSeconds?: number;
  now?: Date;
}

const secretPattern = /^whsec_[A-Za-z0-9_-]{43}$/;
const timestampPattern = /^[0-9]{1,12}$/;
const entryPattern = /^v1=([0-9a-f]{64})$/;
// A signature header longer than this cannot be a list of a few v1 entries, so it is refused
// before it is split rather than walked entry by entry.
const maximumSignatureLength = 2048;
const defaultTolerance = 300;

function header(headers: WebhookHeaders, name: string): unknown {
  if (headers instanceof Headers)
    return headers.get(name) ?? undefined;
  const wanted = name.toLowerCase();
  const match = Object.keys(headers).find((key) => key.toLowerCase() === wanted);
  return match === undefined ? undefined : (headers as Record<string, unknown>)[match];
}

// verifyWebhookSignature checks one delivery's Msgmcp-Signature against the endpoint secret.
//
// It follows the SDK's own split between the caller and the network: a malformed argument the
// caller controls (the secret, the payload type, the tolerance, the clock, or both header forms
// at once) throws MsgmcpError with kind "validation", exactly as every client method's input
// check does. Everything that arrived with the request - the signature, the timestamp, the body
// - is untrusted, so a malformed, stale, future or mismatched value answers false and never
// throws; a receiver therefore needs one branch to refuse the delivery.
//
// The signed content is `${timestamp}.${rawBody}` and the key is the UTF-8 bytes of the whole
// secret string, prefix included. The header may carry several comma-separated v1 entries, as
// it does while a rotated secret's successor is introduced, and any one matching entry is
// enough. Entries of another scheme are skipped so a later scheme does not break this receiver.
export function verifyWebhookSignature(input: WebhookSignatureInput): boolean {
  check(input && typeof input === "object");
  check(typeof input.secret === "string" && secretPattern.test(input.secret));
  const payload = input.payload;
  check(typeof payload === "string" || payload instanceof Uint8Array);
  const tolerance = input.toleranceSeconds ?? defaultTolerance;
  check(Number.isSafeInteger(tolerance) && tolerance >= 0);
  const now = input.now ?? new Date();
  check(now instanceof Date && Number.isFinite(now.getTime()));
  const fromHeaders = input.headers !== undefined;
  check(
    !fromHeaders ||
      (input.signature === undefined && input.timestamp === undefined),
  );
  if (fromHeaders) check(input.headers && typeof input.headers === "object");
  const signature = fromHeaders
    ? header(input.headers as WebhookHeaders, "msgmcp-signature")
    : input.signature;
  const timestamp = fromHeaders
    ? header(input.headers as WebhookHeaders, "msgmcp-timestamp")
    : input.timestamp;

  if (typeof timestamp !== "string" || !timestampPattern.test(timestamp))
    return false;
  const skew = Math.abs(Math.floor(now.getTime() / 1000) - Number(timestamp));
  if (skew > tolerance) return false;
  if (
    typeof signature !== "string" ||
    signature.length > maximumSignatureLength
  )
    return false;
  const candidates = signature
    .split(",")
    .map((entry) => entryPattern.exec(entry.trim())?.[1])
    .filter((hex): hex is string => hex !== undefined);
  if (candidates.length === 0) return false;

  const body = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
  const expected = createHmac("sha256", Buffer.from(input.secret, "utf8"))
    .update(timestamp + ".")
    .update(body)
    .digest();
  // Every candidate is compared, and in constant time, so how far a forged entry matched or
  // which position held the real one is not observable through the response time.
  let matched = false;
  for (const hex of candidates) {
    const given = Buffer.from(hex, "hex");
    if (given.length === expected.length && timingSafeEqual(given, expected))
      matched = true;
  }
  return matched;
}
