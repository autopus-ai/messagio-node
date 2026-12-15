import type { CrmRejectionCode } from "./crm-ingest-types.js";

// Local item checks in the contract's x-rejection-precedence order, so an item this client
// refuses carries exactly the code the server would have answered. The shared vectors in
// contracts/v1/crm-vectors pin every rule here; the server stays authoritative.

const eventNamePattern = /^[a-z][a-z0-9_.:]{0,63}$/;
const eventIdPattern = /^[!-~]{1,128}$/;
const anonymousIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const userIdPattern = /^[^\u0000-\u001f\u007f]{1,128}$/u;
export const timestampPattern = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z$/;
const propertyKeyPattern = /^[A-Za-z0-9_.:-]{1,64}$/;
const traitKeyPattern = /^[a-z][a-z0-9_]{0,39}$/;
const piiPattern = /(^|[_.:-])(phone|mobile|tel|email|mail|rrn|jumin|ssn|card|password|passwd)([_.:-]|$)/i;
const reservedTraits = new Set(["email", "name", "external_id"]);
const itemKeys: Record<string, ReadonlySet<string>> = {
  track: new Set(["type", "event_id", "event", "anonymous_id", "user_id", "timestamp", "properties", "context"]),
  identify: new Set(["type", "event_id", "anonymous_id", "user_id", "timestamp", "traits", "consent", "context"]),
};
const contextShape: Record<string, readonly string[]> = {
  library: ["name", "version"],
  app: ["id", "version", "build"],
  os: ["name", "version"],
};

const encoder = new TextEncoder();
export const jsonBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length;
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const codePoints = (value: string): number => [...value].length;

export function isValidCrmEventName(name: unknown): boolean {
  return typeof name === "string" && eventNamePattern.test(name) && !/[0-9]{6}/.test(name);
}

// crmPiiHint reports keys that look like personal data. It is advice for the caller's own
// lint; nothing in this client blocks on it.
export function crmPiiHint(key: string): boolean {
  return piiPattern.test(key);
}

// Depth counts the properties object as 1 and each nested container as one more level.
function propertyValueValid(value: unknown, depth: number): boolean {
  if (typeof value === "string") return encoder.encode(value).length <= 1024;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean" || value === null) return true;
  if (depth >= 2) return false;
  if (Array.isArray(value))
    return value.length <= 64 && value.every((entry) => propertyValueValid(entry, depth + 1));
  return isObject(value) && objectValid(value, depth + 1);
}
function objectValid(object: Record<string, unknown>, depth: number): boolean {
  const entries = Object.entries(object);
  return (
    entries.length <= 64 &&
    entries.every(([key, value]) => propertyKeyPattern.test(key) && propertyValueValid(value, depth))
  );
}
function propertiesCode(properties: unknown): CrmRejectionCode | null {
  if (!isObject(properties) || !objectValid(properties, 1)) return "properties_invalid";
  return jsonBytes(properties) > 8192 ? "properties_too_large" : null;
}
// A secret key's identify may carry traits.email (a non-empty string, or null to remove the
// address) where the email channel runs; a publishable key's is reserved (x-semantics.email_trait).
function traitsCode(traits: unknown, secret: boolean): CrmRejectionCode | null {
  if (!isObject(traits)) return "traits_invalid";
  const entries = Object.entries(traits);
  if (entries.length > 100) return "traits_invalid";
  for (const [key, value] of entries) {
    const scalar =
      value === null ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value)) ||
      (typeof value === "string" && codePoints(value) <= 256);
    if (!traitKeyPattern.test(key) || !scalar) return "traits_invalid";
  }
  const email = (traits as Record<string, unknown>).email;
  if (secret && Object.hasOwn(traits, "email") && email !== null && (typeof email !== "string" || email === ""))
    return "traits_invalid";
  return entries.some(([key]) => reservedTraits.has(key) && !(secret && key === "email")) ? "trait_reserved" : null;
}
function consentCode(consent: unknown): CrmRejectionCode | null {
  if (!isObject(consent)) return "consent_invalid";
  const entries = Object.entries(consent);
  const valid =
    entries.length > 0 &&
    entries.every(
      ([key, value]) =>
        (key === "analytics" || key === "marketing") && (value === "GRANTED" || value === "DENIED"),
    );
  return valid ? null : "consent_invalid";
}
function contextCode(context: unknown): CrmRejectionCode | null {
  if (!isObject(context)) return "context_invalid";
  const short = (value: unknown) => typeof value === "string" && codePoints(value) <= 64;
  for (const [key, value] of Object.entries(context)) {
    const fields = contextShape[key];
    if (key === "locale" || key === "timezone") {
      if (!short(value)) return "context_invalid";
    } else if (fields === undefined || !isObject(value)) {
      return "context_invalid";
    } else {
      const shaped = Object.entries(value).every(([field, entry]) => fields.includes(field) && short(entry));
      if (!shaped || (key === "library" && !(value.name && value.version))) return "context_invalid";
    }
  }
  return jsonBytes(context) > 1024 ? "context_too_large" : null;
}

export interface CrmValidationMode {
  // secret is a customer backend; client is the publishable route a browser or app uses.
  readonly mode: "secret" | "client";
  readonly hasIdentityToken?: boolean;
}

// validateCrmItem returns the first refusal in the contract's precedence order, or null.
export function validateCrmItem(item: unknown, { mode, hasIdentityToken = false }: CrmValidationMode): CrmRejectionCode | null {
  if (!isObject(item) || typeof item.type !== "string" || !Object.hasOwn(itemKeys, item.type)) return "item_invalid";
  const allowed = itemKeys[item.type]!;
  if (Object.keys(item).some((key) => !allowed.has(key))) return "item_invalid";
  if (typeof item.event_id !== "string" || !eventIdPattern.test(item.event_id)) return "invalid_event_id";
  if (typeof item.timestamp !== "string" || !timestampPattern.test(item.timestamp) || Number.isNaN(Date.parse(item.timestamp)))
    return "invalid_timestamp";
  const anonymous = Object.hasOwn(item, "anonymous_id");
  const user = Object.hasOwn(item, "user_id");
  if (anonymous && (typeof item.anonymous_id !== "string" || !anonymousIdPattern.test(item.anonymous_id)))
    return "invalid_anonymous_id";
  if (user && (typeof item.user_id !== "string" || !userIdPattern.test(item.user_id))) return "invalid_user_id";
  if (!anonymous && !user) return "identity_missing";
  const checks: (() => CrmRejectionCode | null)[] =
    item.type === "track"
      ? [
          () => (isValidCrmEventName(item.event) ? null : "invalid_event_name"),
          () => (Object.hasOwn(item, "properties") ? propertiesCode(item.properties) : null),
        ]
      : [
          () => (Object.hasOwn(item, "traits") ? traitsCode(item.traits, mode === "secret") : null),
          () => (Object.hasOwn(item, "consent") ? consentCode(item.consent) : null),
        ];
  checks.push(() => (Object.hasOwn(item, "context") ? contextCode(item.context) : null));
  for (const check of checks) {
    const code = check();
    if (code) return code;
  }
  if (mode === "client") {
    if ((user || Object.hasOwn(item, "traits")) && !hasIdentityToken) return "identity_token_required";
    if (isObject(item.consent) && item.consent.marketing === "GRANTED") return "consent_not_allowed";
  }
  return null;
}

export interface CrmClockOutcome {
  readonly outcome: "accepted" | "clamped" | "too_old";
  readonly timestamp: string | null;
  readonly clock_adjusted: boolean;
}

// adjustCrmClock applies the server's skew correction and time window to one timestamp. This
// client uses it with sent_at equal to its own clock to drop an item that could only come
// back too_old, which is the rule the contract gives SDKs for locally held items.
export function adjustCrmClock(input: {
  received_at: string;
  sent_at: string | null;
  timestamp: string;
}): CrmClockOutcome {
  const received = Date.parse(input.received_at);
  let occurred = Date.parse(input.timestamp);
  let adjusted = false;
  if (input.sent_at) {
    const offset = received - Date.parse(input.sent_at);
    if (Math.abs(offset) > 60_000) {
      occurred += offset;
      adjusted = true;
    }
  }
  if (occurred < received - 2_592_000_000) return { outcome: "too_old", timestamp: null, clock_adjusted: adjusted };
  if (occurred > received + 600_000)
    return { outcome: "clamped", timestamp: new Date(received).toISOString(), clock_adjusted: true };
  return { outcome: "accepted", timestamp: new Date(occurred).toISOString(), clock_adjusted: adjusted };
}

export interface CrmSplitLimits {
  readonly max_items: number;
  readonly max_bytes: number;
  readonly overhead: number;
}
export interface CrmSplit {
  readonly chunks: number[][];
  readonly oversize: number[];
}

// splitCrmBatch cuts items greedily in order. A body costs overhead plus every item plus one
// comma per item after the first; an item that cannot fit alone is reported as oversize.
export function splitCrmBatch(sizes: readonly number[], { max_items, max_bytes, overhead }: CrmSplitLimits): CrmSplit {
  const chunks: number[][] = [];
  const oversize: number[] = [];
  let current: number[] = [];
  let used = overhead;
  for (const [index, size] of sizes.entries()) {
    if (overhead + size > max_bytes) {
      oversize.push(index);
      continue;
    }
    if (current.length === max_items || used + (current.length ? size + 1 : size) > max_bytes) {
      chunks.push(current);
      current = [];
      used = overhead;
    }
    used += current.length ? size + 1 : size;
    current.push(index);
  }
  if (current.length) chunks.push(current);
  return { chunks, oversize };
}
