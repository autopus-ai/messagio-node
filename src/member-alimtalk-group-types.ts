import { exact } from "./member-projections.js";
import {
  canonical,
  counted,
  fail,
  fallbackType,
  masked,
  messageID,
  optionals,
  status,
  visibleID,
} from "./member-alimtalk-shape.js";
import type {
  AlimtalkFallback,
  AlimtalkFallbackType,
  AlimtalkStatus,
} from "./member-alimtalk-shape.js";

// Closed models for the head-98 Alimtalk message groups. Every field is declared by
// contracts/v1/alimtalk-message-group.schema.json; a group read never names a recipient in
// clear, only the server's mask.

export interface AlimtalkGroupRecipientInput {
  recipient: string;
  variables?: Record<string, string>;
}
export interface AlimtalkFallbackInput {
  type: AlimtalkFallbackType;
  // LMS only; the server refuses a title on an SMS substitute.
  title?: string;
  body: string;
}
interface AlimtalkGroupCommon {
  template_id: string;
  expected_template_version: number;
  callback_sender_id: string;
  fallback?: AlimtalkFallbackInput;
  scheduled_at?: string;
}
// Exactly one of recipients and audience_snapshot_id names who the group is sent to.
export type AlimtalkGroupCreateInput = AlimtalkGroupCommon &
  (
    | { recipients: AlimtalkGroupRecipientInput[]; audience_snapshot_id?: never }
    | { audience_snapshot_id: string; recipients?: never }
  );
export interface AlimtalkGroupReceipt {
  group_id: string;
  status: "accepted";
  total_count: number;
  scheduled_at?: string;
  replayed: boolean;
}
export interface AlimtalkGroupListQuery {
  limit?: number;
  after_id?: string;
}
export interface AlimtalkGroupDetailQuery {
  limit?: number;
  after_ordinal?: number;
}
export interface AlimtalkGroupCounts {
  accepted: number;
  pending: number;
  delivered: number;
  failed: number;
  queued: number;
  scheduled: number;
  canceled: number;
}
export interface AlimtalkGroupFallbackCounts {
  requested: number;
  not_needed: number;
  submitted: number;
  skipped: number;
}
export type AlimtalkGroupStatus = "accepted" | "scheduled" | "canceled";
export interface AlimtalkGroupSummary {
  group_id: string;
  status: AlimtalkGroupStatus;
  template_id: string;
  template_version: number;
  callback_sender_id: string;
  total_count: number;
  created_at: string;
  scheduled_at?: string;
  canceled_at?: string;
  fallback_type?: AlimtalkFallbackType;
  counts: AlimtalkGroupCounts;
  // Present exactly when fallback_type is.
  fallback_counts?: AlimtalkGroupFallbackCounts;
}
export interface AlimtalkGroupPage {
  groups: AlimtalkGroupSummary[];
  next_after_id?: string;
}
export interface AlimtalkGroupMessage {
  ordinal: number;
  message_id: string;
  status: AlimtalkStatus;
  recipient_mask: string;
  scheduled_at?: string;
  failure_reason?: string;
  fallback?: AlimtalkFallback;
}
export interface AlimtalkGroupDetail {
  group: AlimtalkGroupSummary;
  messages: AlimtalkGroupMessage[];
  next_after_ordinal?: number;
}

const countKeys = ["accepted", "pending", "delivered", "failed", "queued", "scheduled", "canceled"];
const fallbackKeys = ["requested", "not_needed", "submitted", "skipped"];
const groupStatuses = ["accepted", "scheduled", "canceled"];

function tally<T>(value: unknown, keys: string[]): T {
  const row = exact(value, keys);
  if (!keys.every((key) => counted(row[key]))) return fail();
  return Object.fromEntries(keys.map((key) => [key, row[key]])) as T;
}

export function receipt(value: unknown): AlimtalkGroupReceipt {
  const row = exact(value, ["group_id", "status", "total_count", "replayed"], ["scheduled_at"]);
  if (
    !messageID(row.group_id) ||
    row.status !== "accepted" ||
    !counted(row.total_count, 1) ||
    typeof row.replayed !== "boolean" ||
    (Object.hasOwn(row, "scheduled_at") && !canonical(row.scheduled_at))
  )
    return fail();
  return {
    group_id: row.group_id,
    status: row.status,
    total_count: row.total_count as number,
    ...(Object.hasOwn(row, "scheduled_at") ? { scheduled_at: row.scheduled_at as string } : {}),
    replayed: row.replayed,
  };
}

export function summary(value: unknown): AlimtalkGroupSummary {
  const row = exact(
    value,
    ["group_id", "status", "template_id", "template_version", "callback_sender_id", "total_count", "created_at", "counts"],
    ["scheduled_at", "canceled_at", "fallback_type", "fallback_counts"],
  );
  const optionalAt = (key: string) => !Object.hasOwn(row, key) || canonical(row[key]);
  if (
    !messageID(row.group_id) ||
    !groupStatuses.includes(row.status as string) ||
    !visibleID(row.template_id) ||
    !counted(row.template_version, 1, Number.MAX_SAFE_INTEGER) ||
    !visibleID(row.callback_sender_id) ||
    !counted(row.total_count, 1) ||
    !canonical(row.created_at) ||
    !optionalAt("scheduled_at") ||
    !optionalAt("canceled_at") ||
    (Object.hasOwn(row, "fallback_type") && !fallbackType(row.fallback_type)) ||
    // The fallback tally is present exactly when the group named a fallback type.
    Object.hasOwn(row, "fallback_type") !== Object.hasOwn(row, "fallback_counts")
  )
    return fail();
  const out: AlimtalkGroupSummary = {
    group_id: row.group_id,
    status: row.status as AlimtalkGroupStatus,
    template_id: row.template_id,
    template_version: row.template_version as number,
    callback_sender_id: row.callback_sender_id,
    total_count: row.total_count as number,
    created_at: row.created_at,
    counts: tally<AlimtalkGroupCounts>(row.counts, countKeys),
  };
  if (Object.hasOwn(row, "scheduled_at")) out.scheduled_at = row.scheduled_at as string;
  if (Object.hasOwn(row, "canceled_at")) out.canceled_at = row.canceled_at as string;
  if (Object.hasOwn(row, "fallback_type")) {
    out.fallback_type = row.fallback_type as AlimtalkFallbackType;
    out.fallback_counts = tally<AlimtalkGroupFallbackCounts>(row.fallback_counts, fallbackKeys);
  }
  return out;
}

function groupMessage(value: unknown): AlimtalkGroupMessage {
  const row = exact(
    value,
    ["ordinal", "message_id", "status", "recipient_mask"],
    ["scheduled_at", "failure_reason", "fallback"],
  );
  if (!counted(row.ordinal, 1) || !messageID(row.message_id) || !status(row.status) || !masked(row.recipient_mask))
    return fail();
  return {
    ordinal: row.ordinal as number,
    message_id: row.message_id,
    status: row.status,
    recipient_mask: row.recipient_mask,
    ...optionals(row),
  };
}

// page is newest first, so its order is the server's and is not re-checked; the cursor is the
// last group returned and is present only when a further page exists.
export function page(value: unknown, limit: number): AlimtalkGroupPage {
  const root = exact(value, ["groups"], ["next_after_id"]);
  if (!Array.isArray(root.groups) || root.groups.length > limit) return fail();
  const groups = root.groups.map(summary);
  if (!Object.hasOwn(root, "next_after_id")) return { groups };
  if (!messageID(root.next_after_id) || groups.at(-1)?.group_id !== root.next_after_id)
    return fail();
  return { groups, next_after_id: root.next_after_id };
}

// detail lists the group's messages in recipient order: ordinals strictly ascend, and the
// cursor is the last ordinal returned.
export function detail(value: unknown, id: string, limit: number): AlimtalkGroupDetail {
  const root = exact(value, ["group", "messages"], ["next_after_ordinal"]);
  const group = summary(root.group);
  if (group.group_id !== id || !Array.isArray(root.messages) || root.messages.length > limit)
    return fail();
  const messages = root.messages.map(groupMessage);
  for (let index = 1; index < messages.length; index += 1)
    if (messages[index - 1].ordinal >= messages[index].ordinal) return fail();
  if (!Object.hasOwn(root, "next_after_ordinal")) return { group, messages };
  if (!counted(root.next_after_ordinal, 1) || messages.at(-1)?.ordinal !== root.next_after_ordinal)
    return fail();
  return { group, messages, next_after_ordinal: root.next_after_ordinal as number };
}
