import { exact } from "./member-projections.js";
import { counted, fail, masked, reasonCode, visibleID } from "./member-alimtalk-shape.js";
import type {
  BrandMessage,
  BrandMessageCharge,
  BrandMessageFallback,
  BrandMessageGroup,
  BrandMessageGroupCounts,
  BrandMessageGroupDetail,
  BrandMessageGroupPage,
  BrandMessageGroupResult,
  BrandMessagePage,
  BrandMessageSendResult,
} from "./member-kakao-brand-send-types.js";

// Projections of the head-105 brand send answers. Each object is closed: a field the contract
// does not declare is a protocol failure rather than something silently passed to the caller.
const statuses = [
  "accepted",
  "dispatching",
  "provider_accepted",
  "delivered",
  "failed",
  "delivery_unknown",
];
const chargeStates = ["held", "captured", "released", "expired"];
const fallbackStates = ["none", "requested", "not_needed", "due", "submitted", "skipped"];
const targetings = ["I", "M", "N"];
const fallbackTypes = ["SMS", "LMS"];
const messageID = /^kbm_[0-9a-f]{32}$/;
const groupID = /^kbg_[0-9a-f]{32}$/;
const one = (value: unknown, values: string[]): boolean => values.includes(value as string);
const matches = (value: unknown, pattern: RegExp): value is string =>
  typeof value === "string" && pattern.test(value);
// The instants are checked for framing only; their precision is the server's.
const instant = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 64 && Number.isFinite(Date.parse(value));
const amount = (value: unknown): boolean => counted(value, 0, Number.MAX_SAFE_INTEGER);
const cursor = (value: unknown): boolean => value === null || matches(value, /^[!-~]{1,256}$/);
// pick copies the declared keys, in the contract's order, onto a plain object: the parsed
// answer is never handed to the caller as it arrived.
function pick<T>(row: Record<string, unknown>, keys: readonly string[]): T {
  return Object.fromEntries(keys.map((key) => [key, row[key]])) as T;
}

const chargeKeys = ["state", "amount_minor", "currency"];
function charge(value: unknown): BrandMessageCharge {
  const row = exact(value, chargeKeys);
  if (!one(row.state, chargeStates) || !amount(row.amount_minor) || row.currency !== "KRW")
    return fail();
  return pick(row, chargeKeys);
}

const fallbackKeys = ["state", "type", "reason", "reservation_id"];
function fallback(value: unknown): BrandMessageFallback {
  const row = exact(value, fallbackKeys);
  if (
    !one(row.state, fallbackStates) ||
    (row.type !== null && !one(row.type, fallbackTypes)) ||
    (row.reason !== null && !reasonCode(row.reason)) ||
    (row.reservation_id !== null && !visibleID(row.reservation_id))
  )
    return fail();
  return pick(row, fallbackKeys);
}

const messageKeys = [
  "message_id", "group_id", "status", "recipient_mask", "profile_id", "template_id",
  "template_version", "targeting", "unsubscribe_number", "charge", "fallback", "accepted_at",
  "updated_at",
];
export function brandMessage(value: unknown): BrandMessage {
  const row = exact(value, messageKeys);
  if (
    !matches(row.message_id, messageID) ||
    (row.group_id !== null && !matches(row.group_id, groupID)) ||
    !one(row.status, statuses) ||
    !masked(row.recipient_mask) ||
    !visibleID(row.profile_id) ||
    !visibleID(row.template_id) ||
    !counted(row.template_version, 1, Number.MAX_SAFE_INTEGER) ||
    !one(row.targeting, targetings) ||
    (row.unsubscribe_number !== null && !matches(row.unsubscribe_number, /^080[0-9]{5,10}$/)) ||
    !instant(row.accepted_at) ||
    !instant(row.updated_at)
  )
    return fail();
  const out = pick<BrandMessage>(row, messageKeys);
  return { ...out, charge: charge(row.charge), fallback: fallback(row.fallback) };
}

function counts(value: unknown): BrandMessageGroupCounts {
  const row = exact(value, statuses);
  if (!statuses.every((key) => counted(row[key]))) return fail();
  return pick(row, statuses);
}

const groupKeys = [
  "group_id", "template_id", "template_version", "targeting", "audience_snapshot_id",
  "fallback_type", "total_count", "created_at", "counts",
];
function groupOf(row: Record<string, unknown>): BrandMessageGroup {
  if (
    !matches(row.group_id, groupID) ||
    !visibleID(row.template_id) ||
    !counted(row.template_version, 1, Number.MAX_SAFE_INTEGER) ||
    !one(row.targeting, targetings) ||
    (row.audience_snapshot_id !== null && !visibleID(row.audience_snapshot_id)) ||
    (row.fallback_type !== null && !one(row.fallback_type, fallbackTypes)) ||
    !counted(row.total_count, 1) ||
    !instant(row.created_at)
  )
    return fail();
  return { ...pick<BrandMessageGroup>(row, groupKeys), counts: counts(row.counts) };
}

export function brandGroup(value: unknown): BrandMessageGroup {
  return groupOf(exact(value, groupKeys));
}

// The detail answers the group it was addressed to with its messages, every one of which
// belongs to that group.
export function brandGroupDetail(value: unknown, id: string): BrandMessageGroupDetail {
  const row = exact(value, [...groupKeys, "messages"]);
  const group = groupOf(row);
  if (group.group_id !== id || !Array.isArray(row.messages) || row.messages.length > 1000)
    return fail();
  const messages = row.messages.map(brandMessage);
  if (messages.some((message) => message.group_id !== id)) return fail();
  return { ...group, messages };
}

function pageOf<T>(value: unknown, item: (value: unknown) => T): { items: T[]; next_cursor: string | null } {
  const row = exact(value, ["items", "next_cursor"]);
  if (!Array.isArray(row.items) || row.items.length > 100 || !cursor(row.next_cursor))
    return fail();
  return { items: row.items.map(item), next_cursor: row.next_cursor as string | null };
}

export const messagePage = (value: unknown): BrandMessagePage => pageOf(value, brandMessage);
export const groupPage = (value: unknown): BrandMessageGroupPage => pageOf(value, brandGroup);

export function sendResult(value: unknown): BrandMessageSendResult {
  const row = exact(value, ["message", "replayed"]);
  if (typeof row.replayed !== "boolean") return fail();
  return { message: brandMessage(row.message), replayed: row.replayed };
}

export function groupResult(value: unknown): BrandMessageGroupResult {
  const row = exact(value, ["group", "replayed"]);
  if (typeof row.replayed !== "boolean") return fail();
  return { group: brandGroup(row.group), replayed: row.replayed };
}

