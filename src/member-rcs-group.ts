import { MsgmcpError } from "./errors.js";
import { exact } from "./member-projections.js";
import { check } from "./validation.js";
import {
  checkFallback,
  checkRecipient,
  checkVariables,
  composition,
  token,
  type RcsComposition,
  type RcsFallback,
  type RcsVariables,
} from "./member-rcs-wire.js";

// The group send (RCS02). The group send is synchronous: every
// recipient's message is derived from the caller's group key and the recipient, so repeating
// the same key and body is a safe recheck. Recipients the server already accepted come back
// "replayed" with no second attempt; recipients it did not reach are accepted on the recheck.

export interface RcsGroupRecipient {
  recipient: string;
  /** Template sends only. */
  variables?: RcsVariables;
}
/**
 * Exactly one of recipients and audience_snapshot_id. A confirmed address-book or segment
 * snapshot is expanded by the server (at most 100 numbers, each sent once) and carries no
 * variables, so its template may need none and its fallback may name no #{variable}.
 */
export interface RcsGroupInput extends RcsComposition {
  recipients?: RcsGroupRecipient[];
  audience_snapshot_id?: string;
  /** Rendered per recipient with that recipient's variables. */
  fallback?: RcsFallback;
}
export type RcsGroupStatus =
  | "accepted"
  | "rejected"
  | "unknown"
  | "replayed"
  | "not_accepted";
export type RcsGroupFailure = "insufficient_funds" | "not_attempted" | "unavailable";
export interface RcsGroupResult {
  recipient_mask: string;
  /**
   * accepted: the provider took it (charged). rejected: refused before sending (not charged).
   * unknown: never resend, read the message status. replayed: already accepted under this key.
   */
  status: RcsGroupStatus;
  message_id?: string;
  provider_outcome: "" | "accepted_receipt" | "explicit_rejection" | "outcome_unknown";
  provider_message_id?: string;
  failure?: RcsGroupFailure;
}
export interface RcsGroupAnswer {
  total_count: number;
  /** Rows that now exist: accepted, replayed and unknown. */
  accepted_count: number;
  results: RcsGroupResult[];
}

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const instant = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  Number.isFinite(Date.parse(value));
const count = (value: unknown, max: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;

export function rcsGroupBody(input: RcsGroupInput): string {
  const row: Record<string, unknown> = composition(input);
  if (input.audience_snapshot_id !== undefined) {
    check(input.recipients === undefined && token(input.audience_snapshot_id));
    row.audience_snapshot_id = input.audience_snapshot_id;
    if (input.fallback !== undefined) row.fallback = checkFallback(input.fallback);
    return JSON.stringify(row);
  }
  check(Array.isArray(input.recipients));
  const recipients = input.recipients as RcsGroupRecipient[];
  check(recipients.length >= 1 && recipients.length <= 100);
  const template = input.messagebase_id !== undefined;
  const seen = new Set<string>();
  row.recipients = recipients.map((entry) => {
    check(entry && typeof entry === "object");
    checkRecipient(entry.recipient);
    check(!seen.has(entry.recipient));
    seen.add(entry.recipient);
    const item: Record<string, unknown> = { recipient: entry.recipient };
    if (entry.variables !== undefined) {
      check(template);
      checkVariables(entry.variables);
      item.variables = { ...entry.variables };
    }
    return item;
  });
  if (input.fallback !== undefined) row.fallback = checkFallback(input.fallback);
  return JSON.stringify(row);
}

const statuses = ["accepted", "rejected", "unknown", "replayed", "not_accepted"];
const outcomes = ["", "accepted_receipt", "explicit_rejection", "outcome_unknown"];
const failures = ["insufficient_funds", "not_attempted", "unavailable"];

function groupResult(value: unknown): RcsGroupResult {
  const row = exact(
    value,
    ["recipient_mask", "status", "provider_outcome"],
    ["message_id", "provider_message_id", "failure"],
  );
  if (
    typeof row.recipient_mask !== "string" ||
    !/^\*{8}[0-9]{4}$/.test(row.recipient_mask) ||
    !statuses.includes(row.status as string) ||
    !outcomes.includes(row.provider_outcome as string)
  )
    return fail();
  const missing = row.status === "not_accepted";
  // A message exists for every status but not_accepted, and only not_accepted names a failure.
  if (
    missing === Object.hasOwn(row, "message_id") ||
    (!missing && !token(row.message_id)) ||
    missing !== Object.hasOwn(row, "failure") ||
    (missing && !failures.includes(row.failure as string))
  )
    return fail();
  if (Object.hasOwn(row, "provider_message_id") &&
    (row.status !== "accepted" || !token(row.provider_message_id)))
    return fail();
  // The answer is copied field by field into a plain object, never handed back as parsed.
  const result: RcsGroupResult = {
    recipient_mask: row.recipient_mask,
    status: row.status as RcsGroupStatus,
    provider_outcome: row.provider_outcome as RcsGroupResult["provider_outcome"],
  };
  if (!missing) result.message_id = row.message_id as string;
  if (Object.hasOwn(row, "provider_message_id"))
    result.provider_message_id = row.provider_message_id as string;
  if (missing) result.failure = row.failure as RcsGroupFailure;
  return result;
}

// rcsGroupAnswer checks an answer against the recipients sent; an audience group (expected null)
// is answered for however many numbers its snapshot expanded to, at least one.
export function rcsGroupAnswer(value: unknown, expected: number | null): RcsGroupAnswer {
  const row = exact(value, ["total_count", "accepted_count", "results"]);
  const sent =
    expected ?? (count(row.total_count, 100) && (row.total_count as number) >= 1 ? (row.total_count as number) : -1);
  if (
    !count(row.total_count, 100) ||
    row.total_count !== sent ||
    !count(row.accepted_count, sent) ||
    !Array.isArray(row.results) ||
    row.results.length !== sent
  )
    return fail();
  const results = row.results.map(groupResult);
  // A replay counts unless its stored outcome is a refusal, exactly like a fresh rejection.
  const existing = results.filter(
    (r) =>
      ["accepted", "unknown"].includes(r.status) ||
      (r.status === "replayed" && r.provider_outcome !== "explicit_rejection"),
  ).length;
  if (existing !== row.accepted_count) return fail();
  return { total_count: sent, accepted_count: existing, results };
}

