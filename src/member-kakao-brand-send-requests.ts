import { check, visible } from "./validation.js";
import { closed } from "./member-message-groups-types.js";
import type {
  BrandMessageGroupInput,
  BrandMessageSendInput,
} from "./member-kakao-brand-send-types.js";

// The declared request bounds of the head-105 brand send, restated so an obviously invalid
// request is refused before it is sent. Whether a template is approved, TEXT, and declares the
// named placeholders is the server's to answer.
const phone = /^\+8210[0-9]{8}$/;
const maximumRecipients = 1000;

function variables(value: unknown): Record<string, string> {
  check(!!value && typeof value === "object" && !Array.isArray(value));
  const row = value as Record<string, unknown>;
  const names = Object.keys(row);
  check(names.length <= 32 && names.every((name) => typeof row[name] === "string"));
  return row as Record<string, string>;
}

function recipient(value: unknown): Record<string, unknown> {
  const row = closed(value, ["recipient"], ["variables"]);
  check(typeof row.recipient === "string" && phone.test(row.recipient));
  return row.variables === undefined
    ? { recipient: row.recipient }
    : { recipient: row.recipient, variables: variables(row.variables) };
}

// head checks the fields both writes share and returns them in the contract's order.
function head(row: Record<string, unknown>): Record<string, unknown> {
  check(visible(row.template_id, 128) && visible(row.sender_id, 128));
  check(Number.isSafeInteger(row.expected_template_version) && (row.expected_template_version as number) >= 1);
  return {
    template_id: row.template_id,
    expected_template_version: row.expected_template_version,
    sender_id: row.sender_id,
  };
}

// tail checks the audience and fallback fields. A marketing audience (M or N) is refused here
// without a consent reference, because the server would refuse it anyway after a round trip.
function tail(row: Record<string, unknown>, out: Record<string, unknown>): Record<string, unknown> {
  check(row.targeting === "I" || row.targeting === "M" || row.targeting === "N");
  out.targeting = row.targeting;
  if (row.consent_reference !== undefined) {
    check(visible(row.consent_reference, 128));
    out.consent_reference = row.consent_reference;
  } else check(row.targeting === "I");
  if (row.fallback !== undefined) {
    check(typeof row.fallback === "boolean");
    out.fallback = row.fallback;
  }
  return out;
}

const shared = ["targeting"];
const optional = ["consent_reference", "fallback"];
const named = ["template_id", "expected_template_version", "sender_id"];

// sendBody serialises KBS01 in the contract's field order; the server binds the body into the
// caller's Idempotency-Key digest, so a replay must serialise identically.
export function sendBody(input: BrandMessageSendInput): string {
  const row = closed(input, [...named, "recipient", ...shared], ["variables", ...optional]);
  const out = head(row);
  check(typeof row.recipient === "string" && phone.test(row.recipient));
  out.recipient = row.recipient;
  if (row.variables !== undefined) out.variables = variables(row.variables);
  return JSON.stringify(tail(row, out));
}

// groupBody serialises KBS04. Exactly one audience is named and neither is chosen for the
// caller; recipients keep their order and must be unique.
export function groupBody(input: BrandMessageGroupInput): string {
  const row = closed(input, [...named, ...shared], ["recipients", "audience_snapshot_id", ...optional]);
  const out = head(row);
  check((row.recipients === undefined) !== (row.audience_snapshot_id === undefined));
  if (row.recipients !== undefined) {
    const list = row.recipients as unknown[];
    check(Array.isArray(list) && list.length >= 1 && list.length <= maximumRecipients);
    out.recipients = list.map(recipient);
    check(new Set(list.map((entry) => (entry as { recipient: string }).recipient)).size === list.length);
  } else {
    check(visible(row.audience_snapshot_id, 128));
    out.audience_snapshot_id = row.audience_snapshot_id;
  }
  return JSON.stringify(tail(row, out));
}
