import { check } from "./validation.js";

// The request rules the single send (RCS01) and the group send (RCS02) share. A template send
// names the messagebase and its product code and carries variables; the server renders the
// body from the approved template, so a template send never carries a body of its own. A
// free-text send carries the body and neither the template pair nor variables.

export type RcsClassification = "TRANSACTIONAL" | "ADVERTISEMENT";
/** Template variables keyed by the template's declared string parameter names. */
export type RcsVariables = Record<string, string>;

export interface RcsComposition {
  sender_id: string;
  brand_id: string;
  classification: RcsClassification;
  /** Free-text body. Required without messagebase_id and refused with it. */
  body?: string;
  messagebase_id?: string;
  product_code?: string;
}

/**
 * The explicit SMS/LMS substitute (대체문자, head 110). It is sent as its own, separately billed
 * message only once the RCS message is confirmed not delivered (a FAILED provider report, a
 * provider refusal, or an attempt proven never made), never on an unknown outcome. Title and
 * body may use the send's #{variables}; sender_id defaults to the RCS sender.
 */
export interface RcsFallback {
  type: "SMS" | "LMS";
  sender_id?: string;
  /** LMS only. */
  title?: string;
  body: string;
}

export const token = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 128 && /^[!-~]+$/.test(value);
export const recipientPattern = /^\+[1-9][0-9]{7,14}$/;

export function checkRecipient(value: unknown): asserts value is string {
  check(typeof value === "string" && recipientPattern.test(value));
}

// checkVariables bounds the variable map the route accepts: at most 32 declared names, each a
// short identifier, each value a well-formed string of at most 1000 characters.
export function checkVariables(value: unknown): asserts value is RcsVariables {
  check(value && typeof value === "object" && !Array.isArray(value));
  const entries = Object.entries(value as Record<string, unknown>);
  check(entries.length <= 32);
  for (const [name, text] of entries)
    check(
      /^[A-Za-z0-9_.-]{1,64}$/.test(name) &&
        typeof text === "string" &&
        text.length <= 1000 &&
        text.isWellFormed(),
    );
}

// checkFallback bounds the fallback the routes accept and copies its declared keys only. The
// rendered text is checked against the SMS/LMS rules by the server, per recipient.
export function checkFallback(value: unknown): RcsFallback {
  check(value && typeof value === "object" && !Array.isArray(value));
  const input = value as Record<string, unknown>;
  check(Object.keys(input).every((key) => ["type", "sender_id", "title", "body"].includes(key)));
  check(input.type === "SMS" || input.type === "LMS");
  check(
    typeof input.body === "string" &&
      input.body.length >= 1 &&
      input.body.length <= 8000 &&
      input.body.isWellFormed(),
  );
  const row: RcsFallback = { type: input.type as RcsFallback["type"], body: input.body };
  if (input.sender_id !== undefined) {
    check(token(input.sender_id));
    row.sender_id = input.sender_id;
  }
  if (input.title !== undefined) {
    check(
      input.type === "LMS" &&
        typeof input.title === "string" &&
        input.title.length <= 256 &&
        input.title.isWellFormed(),
    );
    row.title = input.title;
  }
  return row;
}

// composition checks the shared fields and returns them in declared order, nothing defaulted.
export function composition(input: RcsComposition): Record<string, string> {
  check(input && typeof input === "object");
  check(token(input.sender_id) && token(input.brand_id));
  check(
    input.classification === "TRANSACTIONAL" ||
      input.classification === "ADVERTISEMENT",
  );
  // The template pair is all or nothing, exactly as the route declares it.
  check(
    (input.messagebase_id === undefined) === (input.product_code === undefined),
  );
  const template = input.messagebase_id !== undefined;
  if (template)
    check(
      token(input.messagebase_id) &&
        typeof input.product_code === "string" &&
        input.product_code.length >= 1 &&
        input.product_code.length <= 32 &&
        /^[A-Za-z0-9_.-]+$/.test(input.product_code),
    );
  // The server renders a template send, so a caller-written body would be a second source of
  // the text; a free-text send has no other source.
  check(
    template
      ? input.body === undefined
      : typeof input.body === "string" &&
          input.body.length >= 1 &&
          input.body.length <= 2000 &&
          input.body.isWellFormed(),
  );
  const row: Record<string, string> = {
    sender_id: input.sender_id,
    brand_id: input.brand_id,
    classification: input.classification,
  };
  if (template) {
    row.messagebase_id = input.messagebase_id as string;
    row.product_code = input.product_code as string;
  } else row.body = input.body as string;
  return row;
}
