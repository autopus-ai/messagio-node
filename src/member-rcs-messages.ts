import { MemberTransport } from "./member-transport.js";
import { MsgmcpError } from "./errors.js";
import { exact } from "./member-projections.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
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
import {
  rcsGroupAnswer,
  rcsGroupBody,
  type RcsGroupAnswer,
  type RcsGroupInput,
} from "./member-rcs-group.js";

export type {
  RcsClassification,
  RcsComposition,
  RcsFallback,
  RcsVariables,
} from "./member-rcs-wire.js";
export type {
  RcsGroupAnswer,
  RcsGroupFailure,
  RcsGroupInput,
  RcsGroupRecipient,
  RcsGroupResult,
  RcsGroupStatus,
} from "./member-rcs-group.js";

// The member RCS acceptance rows: the single send (RCS01) and the group send (RCS02); both spend
// money. The rate read (RCS03) is the console's alone: it follows the member money rule (an OWNER
// or ADMIN login session), so a key prices a send through its own answer.
//
// Each send makes at most one provider attempt per message. The key is the caller's: this
// client never mints one and never reissues a request under a new key. A repeat of the same
// key returns the stored acceptance with replayed true and makes no second attempt.
//
// The provider outcome is the part a caller must not misread. "outcome_unknown" is neither an
// acceptance nor a rejection: the message is stored, the money is held, and resubmitting it
// under a fresh key could send it twice. The projection types that state below, so an unknown
// cannot be handled as an acceptance by accident.

/**
 * A template send names the messagebase and carries variables; the server renders the body
 * from the approved template. A free-text send carries the body and neither of the others.
 */
export interface RcsSendInput extends RcsComposition {
  recipient: string;
  /** Template sends only: values for the template's declared string parameters. */
  variables?: RcsVariables;
  /** The requested instant. Omitted means send now; the server bounds the schedule. */
  scheduled_at?: string;
  /** Optional SMS/LMS substitute; refused together with scheduled_at. */
  fallback?: RcsFallback;
}

/**
 * What the provider attempt produced. The empty string is a stored acceptance with no attempt
 * reported yet, which is what a replay of a scheduled row carries.
 */
export type RcsProviderOutcome =
  | ""
  | "accepted_receipt"
  | "explicit_rejection"
  | "outcome_unknown";

export interface RcsSendResult {
  message_id: string;
  /** The route's only success status is acceptance; it is never delivery. */
  status: "accepted";
  recipient_mask: string;
  provider_outcome: RcsProviderOutcome;
  /** True when the caller's key named an already accepted message. No attempt was made. */
  replayed: boolean;
  provider_message_id?: string;
  /**
   * True only for "accepted_receipt". An unknown outcome reads false here, so code that acts
   * on a confirmed provider acceptance cannot act on an unknown one.
   */
  provider_accepted: boolean;
  /**
   * True for "outcome_unknown". The send must never be resubmitted under a new key: the
   * message may already be on its way, and only the message status read can settle it.
   */
  provider_outcome_unknown: boolean;
}

const outcomes = ["", "accepted_receipt", "explicit_rejection", "outcome_unknown"];
const fail = (): never => {
  throw new MsgmcpError("protocol");
};

// requestBody states exactly the declared keys and nothing else. No field is defaulted: a
// classification, a sender and a brand are business values only the caller can state.
function requestBody(input: RcsSendInput): string {
  const row: Record<string, unknown> = composition(input);
  checkRecipient(input.recipient);
  row.recipient = input.recipient;
  if (input.variables !== undefined) {
    check(input.messagebase_id !== undefined);
    checkVariables(input.variables);
    row.variables = { ...input.variables };
  }
  if (input.scheduled_at !== undefined) {
    check(
      typeof input.scheduled_at === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(
          input.scheduled_at,
        ) &&
        Number.isFinite(Date.parse(input.scheduled_at)),
    );
    row.scheduled_at = input.scheduled_at;
  }
  if (input.fallback !== undefined) {
    check(input.scheduled_at === undefined);
    row.fallback = checkFallback(input.fallback);
  }
  return JSON.stringify(row);
}

export function rcsSendResult(value: unknown): RcsSendResult {
  const row = exact(
    value,
    ["message_id", "status", "recipient_mask", "provider_outcome", "replayed"],
    ["provider_message_id"],
  );
  if (
    !token(row.message_id) ||
    row.status !== "accepted" ||
    typeof row.recipient_mask !== "string" ||
    !/^\*{8}[0-9]{4}$/.test(row.recipient_mask) ||
    typeof row.provider_outcome !== "string" ||
    !outcomes.includes(row.provider_outcome) ||
    typeof row.replayed !== "boolean"
  )
    return fail();
  // A replay makes no attempt; its provider_outcome is the outcome the stored row's hold settled
  // into (captured, released, or still unknown), so an unknown replay still must not be resent.
  const outcome = row.provider_outcome as RcsProviderOutcome;
  const result: RcsSendResult = {
    message_id: row.message_id,
    status: "accepted",
    recipient_mask: row.recipient_mask,
    provider_outcome: outcome,
    replayed: row.replayed,
    provider_accepted: outcome === "accepted_receipt",
    provider_outcome_unknown: outcome === "outcome_unknown",
  };
  if (Object.hasOwn(row, "provider_message_id")) {
    // The provider identifier exists only where the provider answered.
    if (!token(row.provider_message_id) || outcome !== "accepted_receipt")
      return fail();
    result.provider_message_id = row.provider_message_id;
  }
  return result;
}

/**
 * MemberRcsMessages accepts RCS sends and reads their unit rate. The caller owns the
 * idempotency key every send requires; no outcome is retried here, and an unknown outcome is
 * reported as its own flag rather than folded into the acceptance.
 */
export class MemberRcsMessages {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async send(input: RcsSendInput, options: SendOptions): Promise<RcsSendResult> {
    check(visible(options?.idempotencyKey, 128));
    return rcsSendResult(
      await this.#transport.request(
        this.#transport.v1("/rcs/messages"),
        "POST",
        202,
        options as RequestOptions,
        requestBody(input),
        options.idempotencyKey,
        8192,
      ),
    );
  }
  /**
   * Accepts one RCS send per recipient under the caller's group key. The same key and body
   * is a safe recheck of an uncertain answer; a fresh key is a fresh send.
   */
  async sendGroup(
    input: RcsGroupInput,
    options: SendOptions,
  ): Promise<RcsGroupAnswer> {
    check(visible(options?.idempotencyKey, 128));
    const body = rcsGroupBody(input);
    return rcsGroupAnswer(
      await this.#transport.request(
        this.#transport.v1("/rcs/message-groups"),
        "POST",
        202,
        options as RequestOptions,
        body,
        options.idempotencyKey,
        65536,
        65536,
      ),
      // An audience group is answered for the numbers its snapshot expanded to.
      input.audience_snapshot_id === undefined ? (input.recipients?.length ?? 0) : null,
    );
  }
}
