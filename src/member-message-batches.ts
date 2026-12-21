import { closed, composition, fail, matching, num, oneOf, project } from "./member-message-groups-types.js";
import type { MessageGroupComposition } from "./member-message-groups-types.js";
import type { MemberTransport } from "./member-transport.js";
import type { RequestOptions, SendOptions } from "./types.js";
import { check, visible } from "./validation.js";

export type MessageBatchCreateInput = MessageGroupComposition & { requested_type: "AUTO" } & (
  | { recipients: readonly string[]; recipient_list?: never }
  | { recipient_list: string; recipients?: never }
);

export interface MessageBatchResult {
  batch_id: string;
  state: "QUEUED" | "ACCEPTED" | "FAILED" | "PARTIAL";
  total_count: number;
  /** Recipients handed to the send queue, not confirmed deliveries. */
  accepted_count: number;
}

const batchID = /^[a-f0-9]{32}$/;
const mobile = /^\+8210[0-9]{8}$/;
const maximumList = 1_000_000;
const maximumDirect = 10_000;
const maximumBytes = 16 * 1024 * 1024;

// Validate the compact list in place. Splitting it would allocate a million
// substrings before the transport even serializes the request.
function batchBody(input: MessageBatchCreateInput): string {
  const row = closed(input,
    ["sender_id", "requested_type", "mode", "classification", "body"],
    ["title", "recipients", "recipient_list"],
  );
  const body = composition(row);
  check(body.requested_type === "AUTO");
  for (const text of [body.body, body.title]) {
    if (text !== undefined) {
      check(typeof text === "string" && !text.includes("#{") && new TextEncoder().encode(text).length <= 65_536);
    }
  }
  const { recipients, recipient_list: list } = row;
  check((recipients === undefined) !== (list === undefined));
  if (list !== undefined) {
    check(typeof list === "string" && list.length > 0 && list.length < maximumList * 14);
    check((list.length + 1) % 14 === 0);
    const entry = /\+8210[0-9]{8}(?:,|$)/y;
    while (entry.lastIndex < list.length) check(entry.test(list));
    body.recipient_list = list;
  } else {
    check(Array.isArray(recipients) && recipients.length > 0 && recipients.length <= maximumDirect);
    const numbers: string[] = [];
    for (let i = 0; i < recipients.length; i++) {
      const value = recipients[i];
      check(typeof value === "string" && mobile.test(value));
      numbers.push(value);
    }
    body.recipients = numbers;
  }
  return JSON.stringify(body);
}

function receipt(value: unknown, expectedID?: string): MessageBatchResult {
  const result = project<MessageBatchResult>(value, {
    batch_id: matching(batchID),
    state: oneOf(["QUEUED", "ACCEPTED", "FAILED", "PARTIAL"]),
    total_count: num(1, maximumList),
    accepted_count: num(0, maximumList),
  });
  if (expectedID !== undefined && expectedID !== result.batch_id) return fail();
  const { state, accepted_count: accepted, total_count: total } = result;
  if (accepted > total || (state === "ACCEPTED" && accepted !== total) ||
      (state === "FAILED" && accepted !== 0) ||
      (state === "PARTIAL" && (accepted === 0 || accepted === total))) return fail();
  return result;
}

export class MemberMessageBatches {
  readonly #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async create(input: MessageBatchCreateInput, options: SendOptions): Promise<MessageBatchResult> {
    const key = options?.idempotencyKey;
    check(visible(key, 128));
    return receipt(await this.#transport.request(
      this.#transport.v1("/message-batches"), "POST", [202, 200], options,
      batchBody(input), key, maximumBytes,
    ));
  }
  async get(id: string, options: RequestOptions = {}): Promise<MessageBatchResult> {
    check(typeof id === "string" && batchID.test(id));
    return receipt(await this.#transport.request(
      this.#transport.v1("/message-batches/" + id), "GET", 200, options,
    ), id);
  }
}
