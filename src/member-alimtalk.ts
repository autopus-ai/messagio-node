import { MemberTransport } from "./member-transport.js";
import { exact } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment } from "./validation.js";
import {
  canonical,
  fail,
  masked,
  messageID,
  optionals,
  status,
  visibleID,
} from "./member-alimtalk-shape.js";
import type { AlimtalkFallback, AlimtalkStatus } from "./member-alimtalk-shape.js";
import type { RequestOptions } from "./types.js";

export type {
  AlimtalkFallback,
  AlimtalkFallbackState,
  AlimtalkFallbackType,
  AlimtalkStatus,
} from "./member-alimtalk-shape.js";

// The declared bounds of the Alimtalk message history read. They are the server's, restated so
// an obviously invalid request is refused before it is sent; nothing is defaulted.
const pageLimit = 100;
const rangeDays = 31;
const day = 86400000;

// The window is half-open: from is inclusive, to is exclusive, and both are the caller's own
// instants. Neither bound is widened, rounded or defaulted here.
export interface AlimtalkMessageQuery {
  from: string;
  to: string;
  status?: AlimtalkStatus;
  limit?: number;
  after_id?: string;
}
export interface AlimtalkMessage {
  message_id: string;
  status: AlimtalkStatus;
  // The last four digits of the recipient, masked by the server. The full number is never
  // carried by this read.
  recipient_mask: string;
  accepted_at: string;
  fallback?: AlimtalkFallback;
  scheduled_at?: string;
  failure_reason?: string;
}
// The answer of the single-message cancel: the message as it now stands, always canceled.
export interface AlimtalkMessageAnswer {
  message_id: string;
  status: AlimtalkStatus;
  recipient_mask: string;
  replayed: boolean;
  fallback?: AlimtalkFallback;
  scheduled_at?: string;
  failure_reason?: string;
}
export interface AlimtalkMessagePage {
  messages: AlimtalkMessage[];
  // Present only when a further page exists; pages are not a frozen export.
  next_after_id?: string;
}

function message(value: unknown): AlimtalkMessage {
  const row = exact(
    value,
    ["message_id", "status", "recipient_mask", "accepted_at"],
    ["fallback", "scheduled_at", "failure_reason"],
  );
  if (
    !messageID(row.message_id) ||
    !status(row.status) ||
    !masked(row.recipient_mask) ||
    !canonical(row.accepted_at)
  )
    return fail();
  return {
    message_id: row.message_id,
    status: row.status,
    recipient_mask: row.recipient_mask,
    accepted_at: row.accepted_at,
    ...optionals(row),
  };
}
function answer(value: unknown, id: string): AlimtalkMessageAnswer {
  const row = exact(
    value,
    ["message_id", "status", "recipient_mask", "replayed"],
    ["fallback", "scheduled_at", "failure_reason"],
  );
  // The cancel answers the message it was addressed to, and only ever as canceled.
  if (
    !visibleID(row.message_id) ||
    row.message_id !== id ||
    row.status !== "canceled" ||
    !masked(row.recipient_mask) ||
    typeof row.replayed !== "boolean"
  )
    return fail();
  return {
    message_id: row.message_id,
    status: row.status,
    recipient_mask: row.recipient_mask,
    replayed: row.replayed,
    ...optionals(row),
  };
}
function messagePage(
  value: unknown,
  query: AlimtalkMessageQuery,
): AlimtalkMessagePage {
  const root = exact(value, ["messages"], ["next_after_id"]);
  if (
    !Array.isArray(root.messages) ||
    root.messages.length > (query.limit ?? pageLimit) ||
    (Object.hasOwn(root, "next_after_id") && !messageID(root.next_after_id))
  )
    return fail();
  const messages = root.messages.map(message);
  // The page is declared ascending by message id, and the cursor is the last id returned.
  for (let index = 1; index < messages.length; index += 1)
    if (messages[index - 1].message_id >= messages[index].message_id)
      return fail();
  if (
    Object.hasOwn(root, "next_after_id") &&
    (messages.length === 0 ||
      messages[messages.length - 1].message_id !== root.next_after_id)
  )
    return fail();
  return {
    messages,
    ...(Object.hasOwn(root, "next_after_id")
      ? { next_after_id: root.next_after_id as string }
      : {}),
  };
}

// MemberAlimtalkMessages speaks the member Alimtalk message history read and the cancel of one
// scheduled message. The window is required by the route, so the caller always states it: this
// client never substitutes "today" or any other range of its own.
export class MemberAlimtalkMessages {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async list(
    query: AlimtalkMessageQuery,
    options: RequestOptions = {},
  ): Promise<AlimtalkMessagePage> {
    check(!!query && typeof query === "object" && !Array.isArray(query));
    check(
      Object.keys(query).every((key) =>
        ["from", "to", "status", "limit", "after_id"].includes(key),
      ),
    );
    check(canonical(query.from) && canonical(query.to));
    const span = Date.parse(query.to) - Date.parse(query.from);
    // The route declares a maximum window of 31 days over a half-open range, so an inverted
    // or oversized window is refused here rather than sent to be rejected.
    check(span > 0 && span <= rangeDays * day);
    if (query.status !== undefined)
      check(status(query.status));
    if (query.after_id !== undefined)
      check(
        typeof query.after_id === "string" &&
          /^[!-~]{1,128}$/.test(query.after_id),
      );
    const suffix = queryString({
      from: query.from,
      to: query.to,
      status: query.status,
      limit: limitOf(query.limit, pageLimit),
      after_id: query.after_id,
    });
    return messagePage(
      await this.#transport.request(
        this.#transport.v1("/kakao/alimtalk/messages") + suffix,
        "GET",
        200,
        options,
      ),
      query,
    );
  }
  // cancel withdraws one scheduled message while it is still scheduled. The route carries no
  // body and no Idempotency-Key: it is naturally idempotent, answering the canceled message
  // again once canceled, and 409 not_cancelable once released.
  async cancel(
    messageID: string,
    options: RequestOptions = {},
  ): Promise<AlimtalkMessageAnswer> {
    const id = segment(messageID);
    return answer(
      await this.#transport.request(
        this.#transport.v1("/kakao/alimtalk/messages/" + id + "/cancel"),
        "POST",
        200,
        options,
      ),
      messageID,
    );
  }
}
