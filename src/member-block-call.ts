import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact } from "./member-projections.js";
import type { RequestOptions } from "./types.js";

// The member half of head 87's 080 unsubscribe number (BCA01, contracts/v1/block-call.schema.json).
// The whole mutation surface - the claim, the release, the PIN rotation, the custom numbers - is
// operator-audience, because a claim allocates a carrier resource somebody pays for per number
// and per minute and who pays is an undecided user decision. A member client therefore has
// exactly one method: the read of the number its own workspace already holds.
//
// NO PIN, EVER. The declared response carries the number, its state and its source and nothing
// else, and `HeldBlockCallNumber` has no field a PIN or a PIN version could land in. That is not
// only prose: the projection below refuses an unknown field, so a server that started answering
// a PIN would be a protocol failure here rather than a secret this client quietly forwarded.
//
// A workspace that holds no number is not an empty answer. The route refuses it with
// block_call_no_assigned_number, and a policy the deployment has not decided is refused with
// block_call_policy_undecided; both reach the caller as themselves through MsgmcpError.

/** The two states the assignment lifecycle declares. There is no third one. */
export type BlockCallNumberState = "ASSIGNED" | "RELEASED";
/**
 * SYNTHETIC is a number drawn from the local fixture pool: evidence of our side of the
 * lifecycle only, never evidence that a carrier allocated it or that an IVR would answer.
 */
export type BlockCallNumberSource = "SYNTHETIC" | "PROVIDER";

/** The member read. Three fields, and deliberately no fourth. */
export interface HeldBlockCallNumber {
  readonly number: string;
  readonly state: BlockCallNumberState;
  readonly source: BlockCallNumberSource;
}

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
// The pattern is the provider's own declaration in the contract, reused rather than loosened.
const numberShape = /^080[0-9]{5,10}$/;
const states: Record<string, true> = { ASSIGNED: true, RELEASED: true };
const sources: Record<string, true> = { SYNTHETIC: true, PROVIDER: true };

export function heldBlockCallNumber(value: unknown): HeldBlockCallNumber {
  const fields = exact(value, ["number", "state", "source"]);
  if (
    typeof fields.number !== "string" ||
    !numberShape.test(fields.number) ||
    states[fields.state as string] !== true ||
    sources[fields.source as string] !== true
  )
    fail();
  return {
    number: fields.number as string,
    state: fields.state as BlockCallNumberState,
    source: fields.source as BlockCallNumberSource,
  };
}

/**
 * MemberBlockCall reads the 080 number the caller's own workspace holds. It is a bodyless GET
 * with no parameters: a member may only ask about its own workspace, and there is nothing to
 * narrow. Everything that would change the assignment is an operator route and is absent here.
 */
export class MemberBlockCall {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // BCA01
  async heldNumber(options: RequestOptions = {}): Promise<HeldBlockCallNumber> {
    return heldBlockCallNumber(
      await this.#transport.request(
        this.#transport.v1("/block-call-assignment"),
        "GET",
        200,
        options,
      ),
    );
  }
}
