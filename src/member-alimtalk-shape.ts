import { MsgmcpError } from "./errors.js";
import { exact } from "./member-projections.js";

// The shapes the Alimtalk history, the single-message cancel and the head-98 message groups
// share. Every value is declared by contracts/v1/alimtalk-message-list.schema.json or
// alimtalk-message-send.schema.json; nothing here is defaulted or widened.
export const statuses = [
  "accepted",
  "dispatching",
  "provider_accepted",
  "sent",
  "delivered",
  "failed",
  "delivery_unknown",
  "scheduled",
  "canceled",
] as const;
const fallbackTypes = ["SMS", "LMS"] as const;
const fallbackStates = ["requested", "not_needed", "submitted", "skipped"] as const;

export type AlimtalkStatus = (typeof statuses)[number];
export type AlimtalkFallbackType = (typeof fallbackTypes)[number];
export type AlimtalkFallbackState = (typeof fallbackStates)[number];

// The explicit SMS/LMS substitute as the message reads report it: message_id is present
// exactly when it was submitted, reason exactly when it was skipped.
export interface AlimtalkFallback {
  type: AlimtalkFallbackType;
  state: AlimtalkFallbackState;
  message_id?: string;
  reason?: string;
}

export const fail = (): never => {
  throw new MsgmcpError("protocol");
};
// Canonical UTC RFC3339 with at most microsecond precision and no trailing zero in the
// fraction, exactly as the routes declare their instants.
export const canonical = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{0,5}[1-9])?Z$/.test(value) &&
  Number.isFinite(Date.parse(value));
export const messageID = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);
export const visibleID = (value: unknown): value is string =>
  typeof value === "string" && /^[!-~]{1,128}$/.test(value);
export const reasonCode = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(value);
export const masked = (value: unknown): value is string =>
  typeof value === "string" && /^\*{7}[0-9]{4}$/.test(value);
export const status = (value: unknown): value is AlimtalkStatus =>
  (statuses as readonly string[]).includes(value as string);
export const fallbackType = (value: unknown): value is AlimtalkFallbackType =>
  (fallbackTypes as readonly string[]).includes(value as string);
export const counted = (value: unknown, minimum = 0, maximum = 1000): value is number =>
  Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum;

export function fallback(value: unknown): AlimtalkFallback {
  const row = exact(value, ["type", "state"], ["message_id", "reason"]);
  const submitted = row.state === "submitted";
  const skipped = row.state === "skipped";
  if (
    !fallbackType(row.type) ||
    !(fallbackStates as readonly string[]).includes(row.state as string) ||
    Object.hasOwn(row, "message_id") !== submitted ||
    Object.hasOwn(row, "reason") !== skipped ||
    (submitted && !visibleID(row.message_id)) ||
    (skipped && !reasonCode(row.reason))
  )
    return fail();
  return {
    type: row.type,
    state: row.state as AlimtalkFallbackState,
    ...(submitted ? { message_id: row.message_id as string } : {}),
    ...(skipped ? { reason: row.reason as string } : {}),
  };
}

// optionals projects the three optional per-message facts every Alimtalk message read shares,
// in the contract's order, leaving an absent one absent.
export function optionals(row: Record<string, unknown>): {
  fallback?: AlimtalkFallback;
  scheduled_at?: string;
  failure_reason?: string;
} {
  if (
    (Object.hasOwn(row, "scheduled_at") && !canonical(row.scheduled_at)) ||
    (Object.hasOwn(row, "failure_reason") && !reasonCode(row.failure_reason))
  )
    return fail();
  return {
    ...(Object.hasOwn(row, "fallback") ? { fallback: fallback(row.fallback) } : {}),
    ...(Object.hasOwn(row, "scheduled_at") ? { scheduled_at: row.scheduled_at as string } : {}),
    ...(Object.hasOwn(row, "failure_reason")
      ? { failure_reason: row.failure_reason as string }
      : {}),
  };
}
