// Head 93's member surface: the statutory sender-number limit board (SLM01) and the 소명 심사
// request raised against one of its ceilings (SLM02) of
// contracts/v1/sender-limit-matrix.schema.json.
//
// THE COUNTS ARE SUMMED BY 사업자 등록, NOT BY WORKSPACE. `registered` is every sender number
// admitted under the whole business registration the reading workspace belongs to, which is why
// a member can be refused a registration while its own workspace holds far fewer numbers than
// the ceiling. `scope` names the 명의 the sum was taken under and `subject_id` is the raisable
// subject the request below names, so nobody has to hunt an identifier to explain a refusal.
//
// AN EXCEEDED STATE IS REPRESENTABLE, AND IS NEVER CLAMPED. A holder whose ceiling moved below
// its existing count reads 한도 4 / 등록 6: the regulation keeps the numbers and admits no
// further one. The row is a discriminated union on `exceeded`, so the over-ceiling case has its
// own component - the excess itself - instead of a `remaining` that had to be floored at zero.
//
// THE REQUEST IS OWNER/ADMIN ONLY. Reading the board is a membership read, but raising a request
// is a write on the named workspace, so the caller states the role it is acting under and a
// VIEWER is refused before a request is issued rather than surprised by a 403.

/** The two number types the matrix separates: 무선 and 유선. */
export type SenderNumberType = "MOBILE" | "LANDLINE";

/** The 명의 a ceiling is summed under. Both kinds aggregate above the workspace. */
export type SenderNumberLimitScope = "account" | "company_registration";

/** The counts every row carries, whether the ceiling is met or already exceeded. */
export interface SenderNumberLimitCounts {
  readonly number_type: SenderNumberType;
  /** The statutory ceiling, with any granted excess already folded in. */
  readonly limit: number;
  /** Numbers registered across the whole 사업자 등록, never just this workspace. */
  readonly registered: number;
  /** The 종사자 수 an operator recorded from employment evidence; 0 when none is recorded. */
  readonly recorded_headcount: number;
  /** The excess a decided 소명 request granted. Append-only, so it never shrinks. */
  readonly granted_excess: number;
}

/** A row still inside its ceiling: `remaining` is the count that may still be registered. */
export interface SenderNumberLimitWithinRow extends SenderNumberLimitCounts {
  readonly exceeded: false;
  readonly remaining: number;
}

/**
 * A row whose registered count is above its ceiling - 기존 초과분. `over` is the truth the board
 * refuses to hide; there is no `remaining` here, because nothing remains.
 */
export interface SenderNumberLimitExceededRow extends SenderNumberLimitCounts {
  readonly exceeded: true;
  readonly over: number;
}

export type SenderNumberLimitRow =
  | SenderNumberLimitWithinRow
  | SenderNumberLimitExceededRow;

/**
 * SLM01's answer. Exactly two rows - 무선 and 유선 - summed over `scope`. The board publishes the
 * raisable `subject_id` and never the keyed aggregation digest behind it.
 */
export interface SenderNumberLimitBoard {
  readonly scope: SenderNumberLimitScope;
  readonly subject_id: string;
  readonly branch: string;
  readonly rows: readonly [SenderNumberLimitRow, SenderNumberLimitRow];
}

/**
 * The role the caller acts under on SLM02. VIEWER is absent by construction: a viewer-shaped
 * caller is a compile-time refusal, and the runtime check refuses any other value before a
 * request leaves the client.
 */
export type SenderNumberLimitWriteRole = "OWNER" | "ADMIN";

/**
 * SLM02's request. The reason and the evidence reference are both required by contract: the
 * evidence is named, never uploaded here, and no default reason is invented by this client.
 */
export interface SenderNumberLimitRaiseInput {
  readonly subject_type: string;
  readonly subject_id: string;
  readonly number_type: SenderNumberType;
  readonly requested_limit: number;
  readonly evidence_id: string;
  readonly reason: string;
  readonly idempotency_key?: string;
}

/** The only kind a member may raise here. Deciding stays operator-audience. */
export type SenderNumberLimitRequestKind = "NUMBER_LIMIT";

/** SLM02's answer: the raised request as the adjudication queue recorded it. */
export interface SenderNumberLimitRequest {
  readonly workspace_id: string;
  readonly request_id: string;
  readonly kind: SenderNumberLimitRequestKind;
  readonly subject_type: string;
  readonly subject_id: string;
  readonly subject_fence?: number;
  readonly subject_version?: number;
  readonly proposal?: Readonly<Record<string, unknown>>;
  readonly state: string;
  readonly version: number;
  readonly raised_by: string;
  readonly raised_at: string;
  readonly assignee_id?: string;
  readonly outcome?: "APPROVED" | "REJECTED" | "";
  readonly decided_at?: string;
}

/**
 * The declared refusals of SLM02, as codes rather than statuses.
 *
 * `sender_number_limit_policy_unstated` is a 422 and is NOT a validation failure: the request was
 * well formed and the deployment has stated no 소명 policy to adjudicate it against, so a caller
 * reports an unstated policy instead of asking the member to correct an input it got right.
 */
export type SenderNumberLimitConflict =
  | "sender_number_limit_reached"
  | "sender_number_limit_request_conflict";
export type SenderNumberLimitPolicyUnstated =
  "sender_number_limit_policy_unstated";
export type SenderNumberLimitRefusal =
  | SenderNumberLimitConflict
  | SenderNumberLimitPolicyUnstated;
