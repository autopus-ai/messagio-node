import { identifier, instant, version } from "./member-projections.js";
import { check } from "./validation.js";
import type {
  ReservationCreateInput,
  ReservationMutationInput,
  ReservationRecipient,
} from "./member-reservations-types.js";

// The request bodies the reservation client sends: each input is checked against the contract
// before it is serialised, so a malformed call fails locally instead of at the server.
export const types: readonly string[] = ["SMS", "LMS", "AUTO"];
export const classifications: readonly string[] = ["TRANSACTIONAL", "ADVERTISEMENT"];

function recipientOf(value: ReservationRecipient): Record<string, unknown> {
  check(!!value && typeof value === "object");
  check(typeof value.recipient === "string" && value.recipient.length >= 1);
  if (value.variables === undefined) return { recipient: value.recipient };
  check(
    !!value.variables &&
      typeof value.variables === "object" &&
      !Array.isArray(value.variables) &&
      Object.values(value.variables).every((entry) => typeof entry === "string"),
  );
  return { recipient: value.recipient, variables: value.variables };
}
export function createBody(input: ReservationCreateInput): string {
  check(!!input && typeof input === "object");
  check(identifier(input.sender_id));
  check(types.includes(input.requested_type));
  check(classifications.includes(input.classification));
  check(input.title === undefined || typeof input.title === "string");
  check(typeof input.body === "string" && input.body.length >= 1);
  check(instant(input.scheduled_at));
  const direct = input.recipients !== undefined;
  const audience = input.audience_snapshot_id !== undefined;
  check(direct !== audience);
  if (direct)
    check(
      Array.isArray(input.recipients) &&
        input.recipients.length >= 1 &&
        input.recipients.length <= 1000,
    );
  if (audience) check(identifier(input.audience_snapshot_id));
  // mode is a contract const, not a client-chosen business value.
  return JSON.stringify({
    sender_id: input.sender_id,
    requested_type: input.requested_type,
    mode: "NORMAL",
    classification: input.classification,
    title: input.title,
    body: input.body,
    scheduled_at: input.scheduled_at,
    recipients: direct ? input.recipients!.map(recipientOf) : undefined,
    audience_snapshot_id: input.audience_snapshot_id,
  });
}
export function mutationBody(input: ReservationMutationInput): string {
  check(!!input && typeof input === "object");
  check(version(input.expected_version));
  return JSON.stringify({ expected_version: input.expected_version });
}
