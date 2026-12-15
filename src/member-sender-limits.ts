import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact, identifier, instant, version } from "./member-projections.js";
import { check, visible } from "./validation.js";
import type { RequestOptions } from "./types.js";
import type {
  SenderNumberLimitBoard,
  SenderNumberLimitConflict,
  SenderNumberLimitPolicyUnstated,
  SenderNumberLimitRaiseInput,
  SenderNumberLimitRequest,
  SenderNumberLimitRow,
  SenderNumberLimitWriteRole,
} from "./member-sender-limits-types.js";
export type * from "./member-sender-limits-types.js";

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const counted = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
const roles: Record<SenderNumberLimitWriteRole, true> = {
  OWNER: true,
  ADMIN: true,
};
const numberTypes: Record<string, true> = { MOBILE: true, LANDLINE: true };
const rowFields: readonly string[] = [
  "number_type",
  "limit",
  "registered",
  "recorded_headcount",
  "granted_excess",
  "exceeded",
];

// The row is projected into the union its counts actually describe. An exceeded state is kept as
// the numbers that arrived - the excess is published, not floored away - and a server whose
// `exceeded` flag disagrees with its own counts is a protocol failure rather than a row this
// client silently re-decides.
function limitRow(value: unknown): SenderNumberLimitRow {
  const fields = exact(value, rowFields);
  const ok =
    numberTypes[fields.number_type as string] === true &&
    counted(fields.limit) &&
    counted(fields.registered) &&
    counted(fields.recorded_headcount) &&
    counted(fields.granted_excess) &&
    typeof fields.exceeded === "boolean" &&
    fields.exceeded === (fields.registered as number) > (fields.limit as number);
  if (!ok) fail();
  const counts = {
    number_type: fields.number_type as SenderNumberLimitRow["number_type"],
    limit: fields.limit as number,
    registered: fields.registered as number,
    recorded_headcount: fields.recorded_headcount as number,
    granted_excess: fields.granted_excess as number,
  };
  return fields.exceeded === true
    ? { ...counts, exceeded: true, over: counts.registered - counts.limit }
    : { ...counts, exceeded: false, remaining: counts.limit - counts.registered };
}

export function senderNumberLimitBoard(value: unknown): SenderNumberLimitBoard {
  const fields = exact(value, ["scope", "subject_id", "branch", "rows"]);
  const ok =
    (fields.scope === "account" || fields.scope === "company_registration") &&
    typeof fields.subject_id === "string" &&
    fields.subject_id.length <= 128 &&
    typeof fields.branch === "string" &&
    fields.branch.length >= 1 &&
    fields.branch.length <= 32 &&
    Array.isArray(fields.rows) &&
    (fields.rows as unknown[]).length === 2;
  if (!ok) fail();
  const rows = (fields.rows as unknown[]).map(limitRow);
  // 무선 and 유선 are separated by contract: two rows of one type would make one ceiling
  // invisible behind the other.
  if (rows[0].number_type === rows[1].number_type) fail();
  return {
    scope: fields.scope as SenderNumberLimitBoard["scope"],
    subject_id: fields.subject_id as string,
    branch: fields.branch as string,
    rows: [rows[0], rows[1]],
  };
}

const requestRequired: readonly string[] = [
  "workspace_id",
  "request_id",
  "kind",
  "subject_type",
  "subject_id",
  "state",
  "version",
  "raised_by",
  "raised_at",
];

export function senderNumberLimitRequest(
  value: unknown,
): SenderNumberLimitRequest {
  const fields = exact(value, requestRequired, [
    "subject_fence",
    "subject_version",
    "proposal",
    "assignee_id",
    "outcome",
    "decided_at",
  ]);
  const ok =
    identifier(fields.workspace_id) &&
    identifier(fields.request_id) &&
    fields.kind === "NUMBER_LIMIT" &&
    typeof fields.subject_type === "string" &&
    fields.subject_type.length >= 1 &&
    fields.subject_type.length <= 32 &&
    typeof fields.subject_id === "string" &&
    fields.subject_id.length >= 1 &&
    fields.subject_id.length <= 128 &&
    typeof fields.state === "string" &&
    fields.state.length >= 1 &&
    version(fields.version) &&
    identifier(fields.raised_by) &&
    instant(fields.raised_at) &&
    (fields.subject_fence === undefined || counted(fields.subject_fence)) &&
    (fields.subject_version === undefined || version(fields.subject_version)) &&
    (fields.assignee_id === undefined ||
      typeof fields.assignee_id === "string") &&
    (fields.outcome === undefined ||
      fields.outcome === "" ||
      fields.outcome === "APPROVED" ||
      fields.outcome === "REJECTED");
  if (!ok) fail();
  return fields as unknown as SenderNumberLimitRequest;
}

function raiseBody(input: SenderNumberLimitRaiseInput): string {
  check(!!input && typeof input === "object");
  check(visible(input.subject_type, 32));
  check(visible(input.subject_id, 128));
  check(numberTypes[input.number_type] === true);
  check(Number.isSafeInteger(input.requested_limit) && input.requested_limit >= 1);
  check(visible(input.evidence_id, 128));
  check(
    typeof input.reason === "string" &&
      input.reason.length >= 1 &&
      input.reason.length <= 200,
  );
  const body: Record<string, unknown> = {
    subject_type: input.subject_type,
    subject_id: input.subject_id,
    number_type: input.number_type,
    requested_limit: input.requested_limit,
    evidence_id: input.evidence_id,
    reason: input.reason,
  };
  if (input.idempotency_key !== undefined) {
    check(visible(input.idempotency_key, 128));
    body.idempotency_key = input.idempotency_key;
  }
  return JSON.stringify(body);
}

/**
 * True for the 422 that says the deployment has stated no 소명 policy. It is deliberately
 * distinguishable from `validation_failed`, which is the 400 for a malformed request: the caller
 * offers the operator's missing policy rather than asking the member to fix a correct input.
 */
export function isSenderNumberLimitPolicyUnstated(
  error: unknown,
): error is MsgmcpError & { readonly code: SenderNumberLimitPolicyUnstated } {
  return (
    error instanceof MsgmcpError &&
    error.status === 422 &&
    error.code === "sender_number_limit_policy_unstated"
  );
}

/** True for the two declared 409s: the ceiling itself, and a request already in flight. */
export function isSenderNumberLimitConflict(
  error: unknown,
): error is MsgmcpError & { readonly code: SenderNumberLimitConflict } {
  return (
    error instanceof MsgmcpError &&
    error.status === 409 &&
    (error.code === "sender_number_limit_reached" ||
      error.code === "sender_number_limit_request_conflict")
  );
}

/**
 * MemberSenderNumberLimits reads the holder's own statutory ceilings (SLM01) and raises a 소명
 * 심사 request against one of them (SLM02).
 *
 * NEITHER METHOD REGISTERS, RETIRES OR APPROVES A NUMBER. The ceiling is enforced inside the
 * sender family's submitting transaction and an excess is granted by an operator decision; these
 * two read a board and ask a question.
 *
 * THE COUNTS ARE 사업자 단위 합산. `registered` covers the whole business registration, not the
 * reading workspace, and an exceeded holder reads its real numbers - 한도 4 / 등록 6 - through
 * the exceeded arm of the row union.
 *
 * THE TWO ROWS DO NOT CARRY THE SAME AUTHORITY. The board is a membership read any role may
 * perform; the raise is OWNER/ADMIN only, so it takes the acting role and refuses anything else
 * locally instead of letting a VIEWER discover the gate as a 403.
 */
export class MemberSenderNumberLimits {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // SLM01: any role of the named workspace. The answer carries the raisable subject id, so the
  // request below never needs an identifier the member had to find elsewhere.
  async board(options: RequestOptions = {}): Promise<SenderNumberLimitBoard> {
    return senderNumberLimitBoard(
      await this.#transport.request(this.#base(), "GET", 200, options),
    );
  }
  // SLM02: OWNER or ADMIN only. The role is stated by the caller and is not inferred from the
  // session, because this client never reads a role it was not told. Refusals:
  // 409 sender_number_limit_reached, 409 sender_number_limit_request_conflict and
  // 422 sender_number_limit_policy_unstated - see the two predicates above.
  async raise(
    role: SenderNumberLimitWriteRole,
    input: SenderNumberLimitRaiseInput,
    options: RequestOptions = {},
  ): Promise<SenderNumberLimitRequest> {
    check(roles[role] === true);
    return senderNumberLimitRequest(
      await this.#transport.request(
        this.#base() + "/requests",
        "POST",
        201,
        options,
        raiseBody(input),
        undefined,
        2048,
      ),
    );
  }
  #base(): string {
    return this.#transport.v1("/sender-number-limits");
  }
}
