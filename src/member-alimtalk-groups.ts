import { MemberTransport } from "./member-transport.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import { closed } from "./member-message-groups-types.js";
import { fail } from "./member-alimtalk-shape.js";
import { detail, page, receipt, summary } from "./member-alimtalk-group-types.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  AlimtalkGroupCreateInput,
  AlimtalkGroupDetail,
  AlimtalkGroupDetailQuery,
  AlimtalkGroupListQuery,
  AlimtalkGroupPage,
  AlimtalkGroupReceipt,
  AlimtalkGroupSummary,
} from "./member-alimtalk-group-types.js";

export type {
  AlimtalkFallbackInput,
  AlimtalkGroupCounts,
  AlimtalkGroupCreateInput,
  AlimtalkGroupDetail,
  AlimtalkGroupDetailQuery,
  AlimtalkGroupFallbackCounts,
  AlimtalkGroupListQuery,
  AlimtalkGroupMessage,
  AlimtalkGroupPage,
  AlimtalkGroupReceipt,
  AlimtalkGroupRecipientInput,
  AlimtalkGroupStatus,
  AlimtalkGroupSummary,
} from "./member-alimtalk-group-types.js";

// The declared bounds of the group routes, restated so an obviously invalid request is refused
// before it is sent. The send window of scheduled_at is the server clock's, so only its framing
// is checked here.
const maximumRecipients = 1000;
const listLimit = 100;
const detailLimit = 100;
const maximumBodyBytes = 4 << 20;
// A full page of groups or messages, each at its declared maxima, is larger than the envelope
// default; the ceiling is the page's own, never a promise of a shorter answer.
const maximumResponseBytes = 1 << 20;
const phone = /^\+8210[0-9]{8}$/;

function recipient(value: unknown): Record<string, unknown> {
  const row = closed(value, ["recipient"], ["variables"]);
  check(typeof row.recipient === "string" && phone.test(row.recipient));
  const out: Record<string, unknown> = { recipient: row.recipient };
  if (row.variables !== undefined) {
    const variables = row.variables as Record<string, unknown>;
    check(!!variables && typeof variables === "object" && !Array.isArray(variables));
    const names = Object.keys(variables);
    check(names.length <= 32);
    check(names.every((name) => typeof variables[name] === "string" && (variables[name] as string).length <= 4000));
    out.variables = variables;
  }
  return out;
}

// fallback carries the explicit SMS/LMS substitute. Its byte limits apply after substitution
// per recipient, so only the declared framing is checked here.
function fallback(value: unknown): Record<string, unknown> {
  const row = closed(value, ["type", "body"], ["title"]);
  check(row.type === "SMS" || row.type === "LMS");
  check(row.title === undefined || (row.type === "LMS" && typeof row.title === "string"));
  check(typeof row.body === "string" && row.body.length >= 1);
  return row.title === undefined
    ? { type: row.type, body: row.body }
    : { type: row.type, title: row.title, body: row.body };
}

// body serialises the group in the contract's field order; the whole body, in recipient order,
// is bound into the caller's Idempotency-Key digest by the server, so nothing is reordered.
function body(input: AlimtalkGroupCreateInput): Record<string, unknown> {
  const row = closed(
    input,
    ["template_id", "expected_template_version", "callback_sender_id"],
    ["recipients", "audience_snapshot_id", "fallback", "scheduled_at"],
  );
  check(visible(row.template_id, 128) && visible(row.callback_sender_id, 128));
  check(Number.isSafeInteger(row.expected_template_version) && (row.expected_template_version as number) >= 1);
  // Exactly one of the two audiences is named; neither is ever chosen for the caller.
  check((row.recipients === undefined) !== (row.audience_snapshot_id === undefined));
  const out: Record<string, unknown> = {
    template_id: row.template_id,
    expected_template_version: row.expected_template_version,
    callback_sender_id: row.callback_sender_id,
  };
  if (row.recipients !== undefined) {
    const recipients = row.recipients as unknown[];
    check(Array.isArray(recipients) && recipients.length >= 1 && recipients.length <= maximumRecipients);
    out.recipients = recipients.map(recipient);
    const numbers = new Set(recipients.map((entry) => (entry as { recipient: string }).recipient));
    check(numbers.size === recipients.length);
  } else {
    check(visible(row.audience_snapshot_id, 128));
    out.audience_snapshot_id = row.audience_snapshot_id;
  }
  if (row.fallback !== undefined) out.fallback = fallback(row.fallback);
  if (row.scheduled_at !== undefined) {
    const at = row.scheduled_at;
    check(typeof at === "string" && at.length <= 64 && Number.isFinite(Date.parse(at)));
    out.scheduled_at = at;
  }
  return out;
}

// MemberAlimtalkGroups speaks the head-98 Alimtalk message groups: create a bulk or scheduled
// group, list and read groups, and cancel a scheduled group. The create carries the caller's own
// idempotency key and is never retried; the cancel is naturally idempotent and carries none.
export class MemberAlimtalkGroups {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async create(
    input: AlimtalkGroupCreateInput,
    options: SendOptions,
  ): Promise<AlimtalkGroupReceipt> {
    check(visible(options?.idempotencyKey, 128));
    // An exact replay of the caller's key answers the recorded receipt with the same 202 and
    // replayed set; it is never a second group.
    return receipt(
      await this.#transport.request(
        this.#base(),
        "POST",
        202,
        options,
        JSON.stringify(body(input)),
        options.idempotencyKey,
        maximumBodyBytes,
      ),
    );
  }
  async list(
    query: AlimtalkGroupListQuery = {},
    options: RequestOptions = {},
  ): Promise<AlimtalkGroupPage> {
    const row = closed(query, [], ["limit", "after_id"]);
    if (row.after_id !== undefined) check(visible(row.after_id, 128));
    const limit = limitOf(row.limit, listLimit);
    const suffix = queryString({ limit, after_id: row.after_id as string | undefined });
    return page(
      await this.#transport.request(
        this.#base() + suffix,
        "GET",
        200,
        options,
        undefined,
        undefined,
        undefined,
        maximumResponseBytes,
      ),
      limit ?? listLimit,
    );
  }
  async get(
    groupID: string,
    query: AlimtalkGroupDetailQuery = {},
    options: RequestOptions = {},
  ): Promise<AlimtalkGroupDetail> {
    const id = segment(groupID);
    const row = closed(query, [], ["limit", "after_ordinal"]);
    const after = row.after_ordinal;
    check(after === undefined || (Number.isInteger(after) && (after as number) >= 1 && (after as number) <= maximumRecipients));
    const limit = limitOf(row.limit, detailLimit);
    const suffix = queryString({ limit, after_ordinal: after as number | undefined });
    return detail(
      await this.#transport.request(
        this.#base() + "/" + id + suffix,
        "GET",
        200,
        options,
        undefined,
        undefined,
        undefined,
        maximumResponseBytes,
      ),
      groupID,
      limit ?? detailLimit,
    );
  }
  // cancel withdraws every message of a scheduled group that is still scheduled; messages
  // already released keep going. 409 not_cancelable for an immediate group.
  async cancel(
    groupID: string,
    options: RequestOptions = {},
  ): Promise<AlimtalkGroupSummary> {
    const id = segment(groupID);
    const answer = summary(
      await this.#transport.request(this.#base() + "/" + id + "/cancel", "POST", 200, options),
    );
    // The cancel answers the group it was addressed to, never another.
    return answer.group_id === groupID ? answer : fail();
  }
  #base(): string {
    return this.#transport.v1("/kakao/alimtalk/message-groups");
  }
}
