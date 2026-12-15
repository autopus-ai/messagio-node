import { memberCodes } from "./member-error-codes.js";

// body_search_not_enabled is its own kind, not a validation failure: the query was well formed
// and the workspace simply has not opted in to message body search, so a caller can offer the
// opt-in instead of correcting an input it got right.
export type ErrorKind =
  | "validation"
  | "http"
  | "network"
  | "aborted"
  | "protocol"
  | "body_search_not_enabled";

// RefusalPosition is the position a whole-file refusal names. It exists because the recipient
// file intake refuses a well-formed request whose file it will not accept, and a member who
// cannot see which line was refused has to guess which of fifty thousand rows to fix.
export interface RefusalPosition {
  readonly line: number;
  readonly column: number;
  readonly reason: string;
}

// Never attach upstream text, URLs, request data or the original fetch error.
export class MsgmcpError extends Error {
  readonly kind: ErrorKind;
  readonly status?: number;
  readonly code: string;
  // Present only on the one refusal that declares a position. It is the server's own line,
  // column and reason; nothing here derives or reformats them.
  readonly position?: RefusalPosition;
  // Present only on an automation definition or publish refusal: where the server found the
  // fault, in its own identifiers (node id, definition path, reason code, field).
  readonly details?: RefusalDetails;
  // Present only on post_approval_pending: the held send's approval id and when it expires
  // unsent. Nothing was sent; a workspace OWNER or ADMIN approves or rejects it in the console.
  readonly approval?: PendingApproval;
  // Present only on send_auth_required: why 추가인증 is needed (new_sender, expired, ip_changed,
  // device_changed or bulk) and for which sender.
  readonly sendAuth?: SendAuthRequirement;
  // Present only on an error answer to a generated operation (MsgmcpApiClient): the envelope
  // shape it used, the request id to quote to support, and Retry-After in seconds.
  declare readonly envelope?: "p1" | "p2" | "error_string";
  declare readonly requestId?: string;
  declare readonly retryAfter?: number;
  // Present on any failure of a generated operation whose request carried an Idempotency-Key
  // (the caller's, or the UUID v4 the SDK generated for an operation whose key is optional):
  // call again with this key to reconcile an unknown outcome. The key deduplicates acceptance of a
  // request; it does not make delivery exactly-once.
  declare readonly idempotencyKey?: string;
  // Present on a failure of a generated operation: how many attempts this call started.
  declare readonly attempts?: number;
  constructor(
    kind: ErrorKind,
    status?: number,
    code: string = kind,
    position?: RefusalPosition,
    details?: RefusalDetails,
  ) {
    super(`msgmcp ${kind} error`);
    this.name = "MsgmcpError";
    this.kind = kind;
    this.status = status;
    this.code = code;
    if (position !== undefined) this.position = position;
    if (details !== undefined) this.details = details;
  }
}
export interface PendingApproval {
  readonly approvalId: string;
  readonly expiresAt: string;
  readonly replayed: boolean;
}
export interface SendAuthRequirement {
  readonly reason: string;
  readonly senderId?: string;
  readonly bulk: boolean;
}
// The step-up gate's refusals (전송자격인증 3.4/3.5). They carry the member envelope's code, message
// and request id plus the gate's own detail fields, so they are read apart from the closed
// envelope the routes themselves answer with.
const gateCodes = new Set(
  "send_auth_required mfa_required step_up_required identity_verification_required credential_binding_mismatch unbound_credential_blocked connector_approval_pending connector_send_blocked post_approval_conflict post_approval_rate_limited send_body_unreadable send_body_too_large send_sender_required send_body_noncanonical step_up_unavailable".split(
    " ",
  ),
);
// gateError reads a step-up gate refusal, or nothing when the answer is not one.
export function gateError(status: number, value: unknown): MsgmcpError | undefined {
  const inner =
    value && typeof value === "object" && !Array.isArray(value)
      ? ((value as Record<string, unknown>).error as Record<string, unknown> | undefined)
      : undefined;
  if (!inner || typeof inner !== "object" || typeof inner.code !== "string" || !gateCodes.has(inner.code))
    return undefined;
  const error = new MsgmcpError("http", status, inner.code);
  if (inner.code === "send_auth_required" && typeof inner.reason === "string" && /^[a-z_]{1,32}$/.test(inner.reason)) {
    const requirement: SendAuthRequirement = {
      reason: inner.reason,
      bulk: inner.bulk === true,
      ...(typeof inner.sender_id === "string" && /^[!-~]{1,128}$/.test(inner.sender_id) ? { senderId: inner.sender_id } : {}),
    };
    Object.defineProperty(error, "sendAuth", { value: requirement, enumerable: true });
  }
  return error;
}
// pendingApproval turns a held send's 202 into the typed post_approval_pending error, so a
// caller can never mistake "waiting for an administrator" for "accepted".
export function pendingApproval(status: number, value: unknown): MsgmcpError | undefined {
  if (status !== 202 || !value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  if (row.status !== "post_approval_pending") return undefined;
  if (typeof row.approval_id !== "string" || !/^[!-~]{1,128}$/.test(row.approval_id) || typeof row.expires_at !== "string")
    throw new MsgmcpError("protocol");
  const error = new MsgmcpError("http", status, "post_approval_pending");
  const approval: PendingApproval = { approvalId: row.approval_id, expiresAt: row.expires_at, replayed: row.replayed === true };
  Object.defineProperty(error, "approval", { value: approval, enumerable: true });
  return error;
}
export interface RefusalDetails {
  readonly node_id?: string;
  readonly path: string;
  readonly reason: string;
  readonly field?: string;
}
// refusalDetails reads an automation 422's details, or nothing when they are not exactly the
// declared four identifiers.
function refusalDetails(value: unknown): RefusalDetails | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const keys = Object.keys(row);
  const ident = (item: unknown) => typeof item === "string" && /^[!-~]{1,128}$/.test(item);
  if (!keys.every((key) => ["node_id", "path", "reason", "field"].includes(key))) return undefined;
  if (!ident(row.path) || typeof row.reason !== "string" || !/^[a-z_]{1,48}$/.test(row.reason)) return undefined;
  if ((row.node_id !== undefined && !ident(row.node_id)) || (row.field !== undefined && !ident(row.field)))
    return undefined;
  return { ...(row as unknown as RefusalDetails) };
}
const codes = new Set(
  "message_export_limit body_search_not_enabled validation_failed invalid_utf8 body_required sms_body_too_large message_body_too_large title_too_large type_content_mismatch variable_invalid variable_missing variable_unused media_invalid unsupported_scope unauthorized authentication_busy insufficient_scope not_found method_not_allowed idempotency_conflict sender_version_conflict suppression_version_conflict suppression_release_forbidden sender_not_approved sender_review_not_approved sender_blocked recipient_suppressed product_not_found rate_not_found money_overflow quote_expired insufficient_funds not_ready media_contract_unavailable policy_unavailable billing_busy internal_error rate_limited compliance_overloaded content_blocked content_held content_hold_failed".split(
    " ",
  ),
);
export function httpError(
  status: number,
  value: unknown,
  profile: "p5" | "public" = "p5",
): MsgmcpError {
  const gate = gateError(status, value);
  if (gate) return gate;
  const code =
    profile === "public"
      ? publicCode(value)
      : (value as { error?: { code?: unknown } } | null)?.error?.code;
  const known = typeof code === "string" && codes.has(code);
  return new MsgmcpError(
    known && code === "body_search_not_enabled" ? "body_search_not_enabled" : "http",
    status,
    known ? (code as string) : "http_error",
  );
}

function publicCode(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const item = value as Record<string, unknown>;
  if (
    Object.keys(item).length !== 2 ||
    !Object.hasOwn(item, "code") ||
    !Object.hasOwn(item, "message") ||
    (typeof item.message !== "string" || item.message.length === 0)
  )
    return undefined;
  return item.code;
}

// The one refusal that does not use the member envelope: a recipient file the intake refuses
// whole answers its own flat body naming the position that failed. It is not a malformed
// request, so it is not collapsed into a generic failure.
function refusalPosition(value: Record<string, unknown>): RefusalPosition | undefined {
  if (
    Object.keys(value).length !== 4 ||
    value.code !== "recipient_file_refused" ||
    !Number.isSafeInteger(value.line) ||
    Number(value.line) < 0 ||
    !Number.isSafeInteger(value.column) ||
    Number(value.column) < 0 ||
    typeof value.reason !== "string" ||
    value.reason.length < 1 ||
    value.reason.length > 400
  )
    return undefined;
  return {
    line: value.line as number,
    column: value.column as number,
    reason: value.reason,
  };
}
export function memberHttpError(status: number, value: unknown): MsgmcpError {
  const gate = gateError(status, value);
  if (gate) return gate;
  const envelope =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const position = refusalPosition(envelope);
  if (position !== undefined)
    return new MsgmcpError("http", status, "recipient_file_refused", position);
  const inner =
    Object.keys(envelope).length === 1 &&
    envelope.error &&
    typeof envelope.error === "object" &&
    !Array.isArray(envelope.error)
      ? (envelope.error as Record<string, unknown>)
      : {};
  const details = refusalDetails(inner.details);
  const exact =
    Object.keys(inner).length === (details ? 4 : 3) &&
    typeof inner.message === "string" &&
    typeof inner.request_id === "string";
  const known = exact && typeof inner.code === "string" && memberCodes[inner.code] === true;
  return new MsgmcpError(
    "http",
    status,
    known ? (inner.code as string) : "http_error",
    undefined,
    known ? details : undefined,
  );
}
