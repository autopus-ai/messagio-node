import { MsgmcpError } from "./errors.js";
import { exact, identifier } from "./member-projections.js";
import { check } from "./validation.js";

// Head 88's variant assignment (MXP05 of contracts/v1/messaging-experiment.schema.json).
//
// THE ANSWER IS DERIVED, NEVER STORED, AND NEVER RANDOM. The arm is an HMAC-SHA256 of the
// experiment identifier, the experiment's own per-experiment salt and the recipient, so the same
// recipient always resolves to the same variant of the same experiment, and the same recipient
// resolves independently under a different experiment because the salt differs. Nothing is
// recorded, so there is no row that could disagree with the function.
//
// RETRYING CANNOT RESHUFFLE IT. A caller that dislikes the answer gets the same answer: there is
// no seed to pass, no attempt counter and no `random` field anywhere in this type, because there
// is nothing here to re-roll.
//
// THE RECIPIENT IS POSTED, NEVER QUERIED. A phone number in a URL is a phone number in every
// access log between here and the caller, so the row declares a 256-byte body instead.

/**
 * The arm one recipient belongs to. `deterministic` is the contract's own constant `true`: it is
 * projected rather than assumed, so a server that stopped deriving the arm would be refused here.
 */
export interface MessagingExperimentAssignment {
  readonly experiment_id: string;
  readonly variant_id: string;
  readonly label: string;
  readonly deterministic: true;
}

export function messagingExperimentAssignment(
  value: unknown,
): MessagingExperimentAssignment {
  const fields = exact(value, [
    "experiment_id",
    "variant_id",
    "label",
    "deterministic",
  ]);
  if (
    !identifier(fields.experiment_id) ||
    !identifier(fields.variant_id) ||
    typeof fields.label !== "string" ||
    fields.label.length < 1 ||
    fields.label.length > 80 ||
    fields.deterministic !== true
  )
    throw new MsgmcpError("protocol");
  return {
    experiment_id: fields.experiment_id,
    variant_id: fields.variant_id,
    label: fields.label,
    deterministic: true,
  };
}

/** The declared 256-byte body: the recipient, and nothing that could perturb the derivation. */
export function assignmentBody(recipient: string): string {
  check(
    typeof recipient === "string" &&
      recipient.length >= 1 &&
      recipient.length <= 128,
  );
  return JSON.stringify({ recipient });
}
