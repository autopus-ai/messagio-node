import { MsgmcpError } from "./errors.js";
import { exact, identifier, instant, version } from "./member-projections.js";
import { check, visible } from "./validation.js";

// Closed models for the member immediate message-group family (MGR01-MGR07). Every field is
// declared by contracts/v1/message-group.schema.json; nothing provider-owned or internal
// appears here, and no filter carries a client-invented default.

export type MessageGroupRequestedType = "SMS" | "LMS" | "AUTO";
export type MessageGroupClassification = "TRANSACTIONAL" | "ADVERTISEMENT";
export type MessageGroupState =
  | "WAITING"
  | "DISPATCHING"
  | "COMPLETED"
  | "CANCELLED"
  | "FAILED"
  | "PARTIAL";
export type MessageGroupItemState =
  | "PENDING"
  | "ACCEPTED"
  | "FAILED"
  | "CANCELLED";
export type MessageGroupDeliveryState =
  | "accepted"
  | "dispatching"
  | "provider_accepted"
  | "sent"
  | "delivered"
  | "failed"
  | "delivery_unknown";
export type MessageGroupFailureCode =
  | "schedule_expired"
  | "authority_invalid"
  | "invalid_data"
  | "sender_not_approved"
  | "recipient_suppressed"
  | "policy_denied"
  | "insufficient_funds"
  | "retry_exhausted"
  | "content_blocked"
  | "content_hold_failed";

export interface MessageGroupRecipientInput {
  recipient: string;
  variables?: Record<string, string>;
}
export interface MessageGroupComposition {
  sender_id: string;
  requested_type: MessageGroupRequestedType;
  mode: "NORMAL";
  classification: MessageGroupClassification;
  title?: string;
  body: string;
}
// Exactly one of recipients and audience_snapshot_id names who the group is sent to.
export type MessageGroupCreateInput = MessageGroupComposition &
  (
    | { recipients: MessageGroupRecipientInput[]; audience_snapshot_id?: never }
    | { audience_snapshot_id: string; recipients?: never }
  );
export interface MessageGroupResult {
  message_group_id: string;
  state: MessageGroupState;
  version: number;
  total_count: number;
  accepted_at: string;
}
export interface MessageGroupListQuery {
  limit?: number;
  cursor?: string;
  state?: MessageGroupState;
  from?: string;
  until?: string;
}
export interface MessageGroupHeader {
  reservation_id: string;
  state: MessageGroupState;
  version: number;
  requested_type: MessageGroupRequestedType;
  classification: MessageGroupClassification;
  scheduled_at: string;
  due_at: string;
  created_at: string;
  terminal_at?: string;
  pii_state: "LIVE" | "ERASED";
  total_count: number;
  pending_count: number;
  accepted_count: number;
  failed_count: number;
  cancelled_count: number;
}
export interface MessageGroupList {
  message_groups: MessageGroupHeader[];
  next_cursor?: string;
}
export interface MessageGroupDetailQuery {
  item_limit?: number;
  item_cursor?: string;
}
export interface MessageGroupItem {
  ordinal: number;
  state: MessageGroupItemState;
  recipient_mask?: string;
  message_id?: string;
  delivery_state?: MessageGroupDeliveryState;
  failure_code?: MessageGroupFailureCode;
}
export interface MessageGroupContent {
  sender_id: string;
  title?: string;
  body: string;
}
export interface MessageGroupDetail extends MessageGroupHeader {
  items: MessageGroupItem[];
  items_next_cursor?: string;
  content?: MessageGroupContent;
}
export interface MessageGroupResendSource {
  source_group_id: string;
  source_version: number;
  sender_id: string;
  requested_type: MessageGroupRequestedType;
  classification: MessageGroupClassification;
  title?: string;
  body: string;
  variable_names: string[];
}
export type MessageGroupResendSelection =
  | { kind: "ALL" | "FAILED" }
  | { kind: "ORDINALS"; ordinals: number[] };
export interface MessageGroupResendInput {
  source_version: number;
  selection: MessageGroupResendSelection;
  sender_id: string;
  requested_type: MessageGroupRequestedType;
  mode: "NORMAL";
  classification: MessageGroupClassification;
  title?: string;
  body: string;
}
export interface MessageGroupFailedQuery {
  limit?: number;
  cursor?: string;
}
export interface MessageGroupFailedRecipient {
  ordinal: number;
  recipient_mask?: string;
  failure_code: string;
  message_id?: string;
  delivery_state?: string;
}
export interface MessageGroupFailedList {
  reservation_id: string;
  failed_count: number;
  recipients: MessageGroupFailedRecipient[];
  next_cursor?: string;
}
export interface MessageGroupContextView {
  reservation_id: string;
  ordinal: number;
  item_state: MessageGroupItemState;
  recipient_mask?: string;
  delivery_state?: string;
  failure_code?: string;
}

export type Field = (value: unknown) => unknown;

export const states = ["WAITING", "DISPATCHING", "COMPLETED", "CANCELLED", "FAILED", "PARTIAL"] as const;
export const itemStates = ["PENDING", "ACCEPTED", "FAILED", "CANCELLED"] as const;
export const deliveryStates = ["accepted", "dispatching", "provider_accepted", "sent", "delivered", "failed", "delivery_unknown"] as const;
export const failureCodes = ["schedule_expired", "authority_invalid", "invalid_data", "sender_not_approved", "recipient_suppressed", "policy_denied", "insufficient_funds", "retry_exhausted", "content_blocked", "content_hold_failed"] as const;
export const types = ["SMS", "LMS", "AUTO"] as const;
export const classes = ["TRANSACTIONAL", "ADVERTISEMENT"] as const;
export const filterInstant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{0,5}[1-9])?Z$/;
export const mask = /^\*{8}[0-9]{4}$/;
export const phone = /^\+[1-9][0-9]{7,14}$/;
export const audienceSnapshot = /^aud_[A-Za-z0-9_-]{1,124}$/;

export const fail = (): never => {
  throw new MsgmcpError("protocol");
};
export const str =
  (max: number, min = 1): Field =>
  (value) =>
    typeof value === "string" && value.length >= min && value.length <= max ? value : fail();
export const num =
  (min: number, max: number): Field =>
  (value) =>
    Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max ? value : fail();
export const oneOf =
  (allowed: readonly string[]): Field =>
  (value) =>
    allowed.includes(value as string) ? value : fail();
export const matching =
  (expression: RegExp): Field =>
  (value) =>
    typeof value === "string" && expression.test(value) ? value : fail();
export const arrayOf =
  (max: number, each: Field): Field =>
  (value) =>
    Array.isArray(value) && value.length <= max ? value.map(each) : fail();
export const idField: Field = (value) => (identifier(value) ? value : fail());
export const atField: Field = (value) => (instant(value) ? value : fail());
export const versionField: Field = (value) => (version(value) ? value : fail());

// project refuses a response this client cannot fully describe: exact rejects an unknown or
// missing field, and each declared field is then validated against the contract's own bound.
export function project<T>(
  value: unknown,
  required: Record<string, Field>,
  optional: Record<string, Field> = {},
): T {
  const row = exact(value, Object.keys(required), Object.keys(optional));
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(required)) out[key] = required[key](row[key]);
  for (const key of Object.keys(optional))
    if (row[key] !== undefined) out[key] = optional[key](row[key]);
  return out as T;
}

// closed refuses a caller input carrying a field the route does not declare, so a typo is a
// validation failure here instead of a silently dropped value on the wire.
export function closed(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
): Record<string, unknown> {
  check(!!value && typeof value === "object" && !Array.isArray(value));
  const input = value as Record<string, unknown>;
  check(
    required.every((key) => input[key] !== undefined) &&
      Object.keys(input).every((key) => required.includes(key) || optional.includes(key)),
  );
  return input;
}

// composition serialises the editable part MGR01 and MGR05 share in the contract's field
// order. An omitted title is left out rather than sent as an empty string.
export function composition(row: Record<string, unknown>): Record<string, unknown> {
  check(visible(row.sender_id, 128));
  check(types.includes(row.requested_type as MessageGroupRequestedType));
  check(classes.includes(row.classification as MessageGroupClassification));
  check(row.mode === "NORMAL");
  check(typeof row.body === "string" && row.body.length >= 1 && row.body.length <= 65536);
  check(row.title === undefined || (typeof row.title === "string" && row.title.length <= 65536));
  const body: Record<string, unknown> = {
    sender_id: row.sender_id,
    requested_type: row.requested_type,
    mode: row.mode,
    classification: row.classification,
  };
  if (row.title !== undefined) body.title = row.title;
  body.body = row.body;
  return body;
}

export function recipient(value: unknown): Record<string, unknown> {
  const row = closed(value, ["recipient"], ["variables"]);
  check(typeof row.recipient === "string" && phone.test(row.recipient));
  const out: Record<string, unknown> = { recipient: row.recipient };
  if (row.variables !== undefined) {
    const variables = row.variables as Record<string, unknown>;
    check(!!variables && typeof variables === "object" && !Array.isArray(variables));
    const names = Object.keys(variables);
    check(names.length <= 16);
    check(
      names.every(
        (name) =>
          name.length >= 1 &&
          name.length <= 32 &&
          typeof variables[name] === "string" &&
          (variables[name] as string).length <= 512,
      ),
    );
    out.variables = variables;
  }
  return out;
}

// selection carries the declared resend scope: every recipient, only the failures, or an
// explicit ordinal set. Nothing is chosen for the caller.
export function selection(value: unknown): Record<string, unknown> {
  const row = closed(value, ["kind"], ["ordinals"]);
  if (row.kind === "ALL" || row.kind === "FAILED") {
    check(row.ordinals === undefined);
    return { kind: row.kind };
  }
  check(row.kind === "ORDINALS");
  const ordinals = row.ordinals;
  check(
    Array.isArray(ordinals) &&
      ordinals.length >= 1 &&
      ordinals.length <= 1000 &&
      new Set(ordinals).size === ordinals.length &&
      ordinals.every((entry) => Number.isInteger(entry) && entry >= 1 && entry <= 1000),
  );
  return { kind: "ORDINALS", ordinals };
}
