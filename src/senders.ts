import { MsgmcpError } from "./errors.js";
import { check, segment, visible } from "./validation.js";
import type {
  RequestOptions,
  Sender,
  SenderCreateInput,
  SenderHistoryEntry,
  SenderHistoryPage,
  SenderPage,
  SenderQuery,
} from "./types.js";

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const fail = (): never => {
  throw new MsgmcpError("protocol");
};
function exact(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (!record(value)) return fail();
  const keys = Object.keys(value);
  if (
    required.some((key) => !Object.hasOwn(value, key)) ||
    keys.some((key) => !required.includes(key) && !optional.includes(key))
  )
    return fail();
  return value;
}
function positive(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}
export function senderResponse(
  value: unknown,
  expectedID?: string,
  canonical?: string,
): Sender {
  const row = exact(value, [
    "sender_id",
    "sender_mask",
    "registration_status",
    "registration_version",
    "review_state",
    "policy_version",
    "effective_state",
  ]);
  if (
    !visible(row.sender_id, 128) ||
    (expectedID !== undefined && row.sender_id !== expectedID) ||
    typeof row.sender_mask !== "string" ||
    !/^\*{8}[0-9]{4}$/.test(row.sender_mask) ||
    (canonical !== undefined &&
      row.sender_mask !== "********" + canonical.slice(-4)) ||
    !["pending", "approved", "rejected"].includes(
      row.registration_status as string,
    ) ||
    !positive(row.registration_version) ||
    !["pending", "in_review", "approved", "rejected"].includes(
      row.review_state as string,
    ) ||
    !positive(row.policy_version) ||
    !["pending", "in_review", "approved", "rejected", "blocked"].includes(
      row.effective_state as string,
    )
  )
    return fail();
  return {
    sender_id: row.sender_id,
    sender_mask: row.sender_mask,
    registration_status: row.registration_status,
    registration_version: row.registration_version,
    review_state: row.review_state,
    policy_version: row.policy_version,
    effective_state: row.effective_state,
  } as Sender;
}
export function senderQuery(value: unknown): { snapshot: SenderQuery; suffix: string } {
  check(
    record(value) &&
      Object.keys(value).every((key) => key === "limit" || key === "cursor"),
  );
  const snapshot: SenderQuery = {};
  const params = new URLSearchParams();
  if (value.limit !== undefined) {
    check(
      typeof value.limit === "number" &&
        Number.isInteger(value.limit) &&
        value.limit >= 1 &&
        value.limit <= 100,
    );
    snapshot.limit = value.limit;
    params.set("limit", String(value.limit));
  }
  if (value.cursor !== undefined) {
    check(visible(value.cursor, 256));
    snapshot.cursor = value.cursor;
    params.set("cursor", value.cursor);
  }
  return {
    snapshot,
    suffix: params.size === 0 ? "" : "?" + params.toString(),
  };
}
function historyEntry(value: unknown): SenderHistoryEntry {
  const row = exact(
    value,
    [
      "policy_version",
      "operation",
      "registration_status",
      "review_state",
      "effective_state",
    ],
    ["reason"],
  );
  if (
    !positive(row.policy_version) ||
    !["created", "assigned", "approved", "rejected", "blocked", "unblocked"].includes(
      row.operation as string,
    ) ||
    (Object.hasOwn(row, "reason") &&
      ![
        "identity_unverified",
        "ownership_unverified",
        "policy_risk",
        "risk_hold",
        "security_hold",
        "operator_hold",
        "issue_resolved",
        "false_positive",
      ].includes(row.reason as string)) ||
    !["pending", "approved", "rejected"].includes(
      row.registration_status as string,
    ) ||
    !["pending", "in_review", "approved", "rejected"].includes(
      row.review_state as string,
    ) ||
    !["pending", "in_review", "approved", "rejected", "blocked"].includes(
      row.effective_state as string,
    )
  )
    return fail();
  return {
    policy_version: row.policy_version,
    operation: row.operation,
    ...(Object.hasOwn(row, "reason") ? { reason: row.reason } : {}),
    registration_status: row.registration_status,
    review_state: row.review_state,
    effective_state: row.effective_state,
  } as SenderHistoryEntry;
}
export function senderHistoryPage(
  value: unknown,
  request: SenderQuery,
): SenderHistoryPage {
  const root = exact(value, ["events"], ["next_cursor"]);
  if (
    !Array.isArray(root.events) ||
    root.events.length > (request.limit ?? 50) ||
    (Object.hasOwn(root, "next_cursor") && !visible(root.next_cursor, 256))
  )
    return fail();
  return {
    events: root.events.map(historyEntry),
    ...(Object.hasOwn(root, "next_cursor")
      ? { next_cursor: root.next_cursor as string }
      : {}),
  };
}
