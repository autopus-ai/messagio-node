import { exact, identifier } from "./member-projections.js";
import { count, fail, flag, required, text } from "./member-kakao-catalog-shape.js";
import {
  KAKAO_BROADCAST_GROUP_PREFIX,
  KAKAO_BROADCAST_START_INSTANT,
} from "./member-kakao-broadcast-types.js";
import type {
  KakaoBroadcast,
  KakaoBroadcastOutcome,
  KakaoBroadcastProjection,
  KakaoBroadcastReconciliation,
  KakaoBroadcastStatus,
  KakaoSendGroup,
  KakaoSendGroupAudience,
  KakaoSendGroupKind,
  KakaoSendGroupState,
} from "./member-kakao-broadcast-types.js";

// Projections for head 72's broadcast half. Each refuses rather than reinterprets: an answer
// this client cannot describe completely is a protocol failure, not a partly understood value.

const statuses: Record<string, true> = {
  READY: true,
  SENDING: true,
  PAUSED: true,
  DONE: true,
  TERMINATED: true,
  BLOCKED: true,
};
const groupStates: Record<string, true> = {
  RESERVED: true,
  PROCESSING: true,
  SENDING: true,
  DONE: true,
  FAILED: true,
  CANCELLED: true,
};
const audiences: Record<string, true> = {
  FRIEND: true,
  NON_FRIEND: true,
  FRIEND_THEN_NON_FRIEND: true,
  FRIEND_GROUP_BROADCAST: true,
};
const kinds: Record<string, true> = { NORMAL: true, BROADCAST: true, EXPERIMENT: true };
const optionalCount = (value: unknown): number | undefined =>
  value === undefined ? undefined : count(value);

export function broadcastRow(value: unknown): KakaoBroadcast {
  const row = exact(
    value,
    ["id", "workspace_id", "group_id", "template_id", "status", "start_instant"],
    [
      "vendor_broadcast_id",
      "expected_count",
      "sent_count",
      "current_count",
      "price_code",
      "charged_minor",
      "updated_at",
    ],
  );
  const status =
    text(row.status) && statuses[row.status]
      ? (row.status as KakaoBroadcastStatus)
      : fail();
  const expected = optionalCount(row.expected_count);
  const sent = optionalCount(row.sent_count);
  const current = optionalCount(row.current_count);
  const instant = required(row.start_instant);
  if (!KAKAO_BROADCAST_START_INSTANT.test(instant)) fail();
  return {
    id: identifier(row.id) ? row.id : fail(),
    workspace_id: identifier(row.workspace_id) ? row.workspace_id : fail(),
    group_id: required(row.group_id),
    template_id: required(row.template_id),
    ...(row.vendor_broadcast_id === undefined
      ? {}
      : { vendor_broadcast_id: required(row.vendor_broadcast_id) }),
    status,
    start_instant: instant,
    ...(expected === undefined ? {} : { expected_count: expected }),
    ...(sent === undefined ? {} : { sent_count: sent }),
    ...(current === undefined ? {} : { current_count: current }),
    ...(row.price_code === undefined ? {} : { price_code: required(row.price_code) }),
    ...(row.charged_minor === undefined ? {} : { charged_minor: count(row.charged_minor) }),
    ...(row.updated_at === undefined ? {} : { updated_at: required(row.updated_at) }),
    // The reader's total: the largest of three observations of one population, never a sum.
    total: Math.max(expected ?? 0, sent ?? 0, current ?? 0),
  };
}

// The four reconciliation outcomes. A pending refund and a termination are typed unsettled, so
// neither can be read as a completed send whatever was returned to the wallet.
function reconciliation(
  refunded: number,
  pending: boolean,
  status: KakaoBroadcastStatus,
): KakaoBroadcastReconciliation {
  if (status === "TERMINATED")
    return {
      outcome: "TERMINATED_WITH_REFUND",
      settled: false,
      refunded_minor: refunded,
      refund_pending: pending,
    };
  if (pending)
    return {
      outcome: "REFUND_PENDING",
      settled: false,
      refunded_minor: refunded,
      refund_pending: true,
    };
  if (refunded > 0)
    return {
      outcome: "REFUNDED",
      settled: true,
      refunded_minor: refunded,
      refund_pending: false,
    };
  return { outcome: "SETTLED", settled: true, refunded_minor: 0, refund_pending: false };
}

export function broadcastOutcome(value: unknown): KakaoBroadcastOutcome {
  const row = exact(value, ["broadcast", "refunded_minor", "refund_pending", "cloned"]);
  const record = broadcastRow(row.broadcast);
  return {
    broadcast: record,
    reconciliation: reconciliation(
      count(row.refunded_minor),
      flag(row.refund_pending),
      record.status,
    ),
    cloned: flag(row.cloned),
  };
}

export function broadcastProjection(value: unknown): KakaoBroadcastProjection {
  const row = exact(value, ["group_id", "status", "total"]);
  const group = required(row.group_id);
  // The prefix is what tells a broadcast group from an ordinary one, so an unprefixed id is a
  // protocol failure rather than a group this client silently renames.
  if (!group.startsWith(KAKAO_BROADCAST_GROUP_PREFIX)) fail();
  return {
    group_id: group,
    status:
      text(row.status) && groupStates[row.status]
        ? (row.status as KakaoSendGroupState)
        : fail(),
    total: count(row.total),
  };
}

export function kakaoSendGroup(value: unknown, groupID?: string): KakaoSendGroup {
  const row = exact(
    value,
    ["id", "workspace_id", "audience", "state"],
    [
      "member_id",
      "reservation_kind",
      "broadcast_id",
      "fallback_failure_count",
      "fallback_group_id",
    ],
  );
  const id = identifier(row.id) ? row.id : fail();
  if (groupID !== undefined && id !== groupID) fail();
  const failures = optionalCount(row.fallback_failure_count);
  if (failures !== undefined && failures < 1) fail();
  return {
    id,
    workspace_id: identifier(row.workspace_id) ? row.workspace_id : fail(),
    ...(row.member_id === undefined ? {} : { member_id: required(row.member_id) }),
    audience:
      text(row.audience) && audiences[row.audience]
        ? (row.audience as KakaoSendGroupAudience)
        : fail(),
    ...(row.reservation_kind === undefined
      ? {}
      : {
          reservation_kind:
            text(row.reservation_kind) && kinds[row.reservation_kind]
              ? (row.reservation_kind as KakaoSendGroupKind)
              : fail(),
        }),
    state:
      text(row.state) && groupStates[row.state]
        ? (row.state as KakaoSendGroupState)
        : fail(),
    ...(row.broadcast_id === undefined ? {} : { broadcast_id: required(row.broadcast_id) }),
    ...(failures === undefined ? {} : { fallback_failure_count: failures }),
    ...(row.fallback_group_id === undefined
      ? {}
      : { fallback_group_id: required(row.fallback_group_id) }),
  };
}
