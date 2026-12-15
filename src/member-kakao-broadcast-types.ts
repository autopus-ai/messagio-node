// Closed types for the Kakao brand-message broadcast lifecycle, its two vendor estimates and
// the Kakao send-group claim and cancellation (KBF01-KBF08).
//
// Three facts are encoded here rather than left to a caller to infer.
//
// A broadcast is schedule-only. There is no immediate-broadcast request type and no member of
// the request can ask for one: `immediate` is typed `never`, so an immediate broadcast cannot
// be expressed at all, let alone sent and refused.
//
// The provider's status is authoritative. Pause, resume and terminate each answer with the
// state the vendor reported, so their result is a broadcast row and never a local assumption
// about what the call must have done.
//
// A reconciliation has four outcomes and only two of them are success. The union below carries
// a `settled` discriminant so a refund that could not be posted, and a termination that
// refunded the pre-charge, cannot be read as a settled send.

/** The six broadcast states. The vendor owns which one is current. */
export type KakaoBroadcastStatus =
  | "READY"
  | "SENDING"
  | "PAUSED"
  | "DONE"
  | "TERMINATED"
  | "BLOCKED";

/** The shared send-group state a broadcast and an ordinary Kakao group both project onto. */
export type KakaoSendGroupState =
  | "RESERVED"
  | "PROCESSING"
  | "SENDING"
  | "DONE"
  | "FAILED"
  | "CANCELLED";

/** The audience a Kakao send group addresses. */
export type KakaoSendGroupAudience =
  | "FRIEND"
  | "NON_FRIEND"
  | "FRIEND_THEN_NON_FRIEND"
  | "FRIEND_GROUP_BROADCAST";

/** Which kind of reservation the group belongs to. */
export type KakaoSendGroupKind = "NORMAL" | "BROADCAST" | "EXPERIMENT";

/** The bubble format of the broadcast template. */
export type KakaoBroadcastBubbleFormat =
  | "TEXT"
  | "IMAGE"
  | "WIDE"
  | "WIDE_ITEM_LIST"
  | "CAROUSEL_FEED";

/**
 * The broadcast to schedule. `start_instant` is the vendor's fourteen-digit instant and
 * `total` is the positive population the pre-charge is computed from; both are validated
 * before the request is issued.
 *
 * `immediate` exists only to make an immediate broadcast unrepresentable: its type is `never`,
 * so no value can be supplied for it.
 */
export interface KakaoBroadcastRequest {
  readonly profile_id: string;
  readonly template_id: string;
  readonly bubble_format: KakaoBroadcastBubbleFormat;
  readonly start_instant: string;
  readonly total: number;
  readonly immediate?: never;
}

/** The estimate query. The same two validations apply as to a request. */
export interface KakaoBroadcastEstimateQuery {
  readonly profile_id: string;
  readonly start_instant: string;
  readonly total: number;
}

/** The vendor's answer: how many it expects to reach and how long it expects to take. */
export interface KakaoBroadcastEstimate {
  readonly expected_count: number;
  readonly estimated_duration_seconds: number;
}

/**
 * One stored broadcast. `total` is derived here exactly as the server derives it: the largest
 * of expected, sent and current. They are three observations of one population, so the largest
 * is the only safe answer and nothing sums them.
 */
export interface KakaoBroadcast {
  readonly id: string;
  readonly workspace_id: string;
  readonly group_id: string;
  readonly template_id: string;
  readonly vendor_broadcast_id?: string;
  readonly status: KakaoBroadcastStatus;
  readonly start_instant: string;
  readonly expected_count?: number;
  readonly sent_count?: number;
  readonly current_count?: number;
  readonly price_code?: string;
  readonly charged_minor?: number;
  readonly updated_at?: string;
  readonly total: number;
}

/**
 * The reconciliation of the pre-charge, typed so the two non-success outcomes cannot be
 * mistaken for the two success outcomes. `settled` is true only when the money is final:
 * nothing is owed (SETTLED) or the overcharge was actually returned (REFUNDED). A refund the
 * ledger could not post is marked REFUND_PENDING and stays unsettled, and a broadcast the
 * vendor terminated is TERMINATED_WITH_REFUND, which is a cancelled send and not a completed
 * one however much of it was refunded.
 */
export type KakaoBroadcastReconciliation =
  | {
      readonly outcome: "SETTLED";
      readonly settled: true;
      readonly refunded_minor: number;
      readonly refund_pending: false;
    }
  | {
      readonly outcome: "REFUNDED";
      readonly settled: true;
      readonly refunded_minor: number;
      readonly refund_pending: false;
    }
  | {
      readonly outcome: "REFUND_PENDING";
      readonly settled: false;
      readonly refunded_minor: number;
      readonly refund_pending: true;
    }
  | {
      readonly outcome: "TERMINATED_WITH_REFUND";
      readonly settled: false;
      readonly refunded_minor: number;
      readonly refund_pending: boolean;
    };

/**
 * What a broadcast request answers: the stored broadcast, its reconciliation and whether the
 * template was cloned at the configured threshold.
 */
export interface KakaoBroadcastOutcome {
  readonly broadcast: KakaoBroadcast;
  readonly reconciliation: KakaoBroadcastReconciliation;
  readonly cloned: boolean;
}

/**
 * The reader's view of a broadcast. The group id is prefixed so a reader holding one id can
 * tell a broadcast group from an ordinary send group, and the status is the shared send-group
 * state rather than the six-value broadcast state.
 */
export interface KakaoBroadcastProjection {
  readonly group_id: string;
  readonly status: KakaoSendGroupState;
  readonly total: number;
}

/** One Kakao send group, as the dispatch-now claim and the cancellation answer it. */
export interface KakaoSendGroup {
  readonly id: string;
  readonly workspace_id: string;
  readonly member_id?: string;
  readonly audience: KakaoSendGroupAudience;
  readonly reservation_kind?: KakaoSendGroupKind;
  readonly state: KakaoSendGroupState;
  readonly broadcast_id?: string;
  readonly fallback_failure_count?: number;
  readonly fallback_group_id?: string;
}

/** The prefix a broadcast's group id carries. */
export const KAKAO_BROADCAST_GROUP_PREFIX = "BROADCAST-";

/** The vendor's start instant: fourteen digits, and nothing else about it is ours. */
export const KAKAO_BROADCAST_START_INSTANT = /^[0-9]{14}$/;
