import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { cursor, exact, identifier, instant, version } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";

// Bounds are the contract's own (reservation-split.schema.json $defs); nothing here invents a
// business value, so an omitted optional stays absent from the request.
const maximumOrdinal = 52;
const maximumBatchSize = 1000;
const maximumInterval = 1440;
const maximumCount = 1000;
const maximumRecipients = 1000;
const maximumText = 65536;
const maximumVariables = 16;
const maximumVariableText = 512;
const maximumLimit = 100;
const requestedTypes = ["SMS", "LMS", "AUTO"] as const;
const classifications = ["TRANSACTIONAL", "ADVERTISEMENT"] as const;
const groupStates = ["ACTIVE", "CANCELLED"] as const;
const batchStates = ["WAITING", "DISPATCHED", "CANCELLED"] as const;
const recipientPattern = /^\+[1-9][0-9]{7,14}$/;
const variablePattern = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

export type ReservationSplitRequestedType = (typeof requestedTypes)[number];
export type ReservationSplitClassification = (typeof classifications)[number];
export type ReservationSplitGroupState = (typeof groupStates)[number];
export type ReservationSplitBatchState = (typeof batchStates)[number];

export interface ReservationSplitRecipient {
  recipient: string;
  variables?: Record<string, string>;
}
export interface ReservationSplitCreateInput {
  sender_id: string;
  requested_type: ReservationSplitRequestedType;
  mode: "NORMAL";
  classification: ReservationSplitClassification;
  title?: string;
  body: string;
  recipients: readonly ReservationSplitRecipient[];
  batch_size: number;
  interval_minutes: number;
  first_at: string;
}
export interface ReservationSplitMutationInput {
  expected_version: number;
}
export interface ReservationSplitQuery {
  limit?: number;
  cursor?: string;
}
export interface ReservationSplitBatch {
  ordinal: number;
  scheduled_at: string;
  target_count: number;
  state: ReservationSplitBatchState;
  reservation_id?: string;
  version: number;
}
export interface ReservationSplitGroup {
  group_id: string;
  requested_type: ReservationSplitRequestedType;
  classification: ReservationSplitClassification;
  batch_size: number;
  interval_minutes: number;
  total_count: number;
  batch_count: number;
  first_at: string;
  state: ReservationSplitGroupState;
  version: number;
  waiting_batches?: number;
  batches?: ReservationSplitBatch[];
}
export interface ReservationSplitGroupPage {
  groups: ReservationSplitGroup[];
  next_cursor?: string;
}

// sound is the protocol guard for a projected value: a field the client cannot fully describe
// is refused, never coerced and never defaulted.
function sound(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}
const bounded = (value: unknown, min: number, max: number): boolean =>
  Number.isInteger(value) && Number(value) >= min && Number(value) <= max;
const member = <T extends string>(
  allowed: readonly T[],
  value: unknown,
): value is T => typeof value === "string" && allowed.includes(value as T);
const text = (value: unknown, max: number, min = 0): boolean =>
  typeof value === "string" && value.length >= min && value.length <= max;

function recipientBody(value: ReservationSplitRecipient): ReservationSplitRecipient {
  check(!!value && typeof value === "object");
  check(Object.keys(value).every((k) => k === "recipient" || k === "variables"));
  check(typeof value.recipient === "string");
  check(recipientPattern.test(value.recipient));
  if (value.variables === undefined) return { recipient: value.recipient };
  const names = Object.keys(value.variables);
  check(names.length <= maximumVariables);
  for (const name of names)
    check(
      variablePattern.test(name) &&
        text(value.variables[name], maximumVariableText),
    );
  return { recipient: value.recipient, variables: { ...value.variables } };
}

function createBody(input: ReservationSplitCreateInput): string {
  check(!!input && typeof input === "object");
  check(identifier(input.sender_id));
  check(member(requestedTypes, input.requested_type));
  check(input.mode === "NORMAL");
  check(member(classifications, input.classification));
  check(input.title === undefined || text(input.title, maximumText));
  check(text(input.body, maximumText, 1));
  check(Array.isArray(input.recipients));
  check(
    input.recipients.length >= 1 &&
      input.recipients.length <= maximumRecipients,
  );
  check(bounded(input.batch_size, 1, maximumBatchSize));
  check(bounded(input.interval_minutes, 0, maximumInterval));
  check(instant(input.first_at));
  return JSON.stringify({
    sender_id: input.sender_id,
    requested_type: input.requested_type,
    mode: input.mode,
    classification: input.classification,
    ...(input.title === undefined ? {} : { title: input.title }),
    body: input.body,
    recipients: input.recipients.map(recipientBody),
    batch_size: input.batch_size,
    interval_minutes: input.interval_minutes,
    first_at: input.first_at,
  });
}

// Every split mutation carries the caller's expected version: the client never reads the group
// first to discover one.
function mutationBody(input: ReservationSplitMutationInput): string {
  check(!!input && typeof input === "object");
  check(Object.keys(input).every((key) => key === "expected_version"));
  check(version(input.expected_version));
  return JSON.stringify({ expected_version: input.expected_version });
}

// exact() has already closed the key set, so once every present value is validated the row is
// the projection: copying it cannot smuggle an undescribed field.
function batchOf(value: unknown): ReservationSplitBatch {
  const row = exact(
    value,
    ["ordinal", "scheduled_at", "target_count", "state", "version"],
    ["reservation_id"],
  );
  sound(bounded(row.ordinal, 1, maximumOrdinal));
  sound(instant(row.scheduled_at));
  sound(bounded(row.target_count, 1, maximumCount));
  sound(member(batchStates, row.state));
  sound(version(row.version));
  if (Object.hasOwn(row, "reservation_id")) sound(identifier(row.reservation_id));
  return { ...row } as unknown as ReservationSplitBatch;
}

export function reservationSplitGroup(value: unknown): ReservationSplitGroup {
  const row = exact(
    value,
    ["group_id", "requested_type", "classification", "batch_size",
      "interval_minutes", "total_count", "batch_count", "first_at",
      "state", "version"],
    ["waiting_batches", "batches"],
  );
  sound(identifier(row.group_id));
  sound(member(requestedTypes, row.requested_type));
  sound(member(classifications, row.classification));
  sound(bounded(row.batch_size, 1, maximumBatchSize));
  sound(bounded(row.interval_minutes, 0, maximumInterval));
  sound(bounded(row.total_count, 1, maximumCount));
  sound(bounded(row.batch_count, 1, maximumOrdinal));
  sound(instant(row.first_at));
  sound(member(groupStates, row.state));
  sound(version(row.version));
  if (Object.hasOwn(row, "waiting_batches"))
    sound(bounded(row.waiting_batches, 0, maximumOrdinal));
  const group = { ...row } as unknown as ReservationSplitGroup;
  if (Object.hasOwn(row, "batches")) {
    sound(Array.isArray(row.batches) && row.batches.length <= maximumOrdinal);
    group.batches = (row.batches as unknown[]).map(batchOf);
  }
  return group;
}

function pageOf(value: unknown): ReservationSplitGroupPage {
  const row = exact(value, ["groups"], ["next_cursor"]);
  sound(Array.isArray(row.groups) && row.groups.length <= maximumLimit);
  if (Object.hasOwn(row, "next_cursor")) sound(cursor(row.next_cursor));
  const page = { ...row } as unknown as ReservationSplitGroupPage;
  page.groups = (row.groups as unknown[]).map(reservationSplitGroup);
  return page;
}

// MemberReservationSplitGroups covers SPL01-SPL05: the caller's own split dispatch groups and
// the batch-level cancel that addresses one ordinal as a path segment.
export class MemberReservationSplitGroups {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  #root(suffix = ""): string {
    return this.#transport.v1("/reservation-split-groups" + suffix);
  }
  async #post(
    path: string,
    body: string,
    status: number,
    options: SendOptions,
  ): Promise<ReservationSplitGroup> {
    // SPL01, SPL04 and SPL05 declare Idempotency-Key: the key is the caller's and required.
    check(visible(options?.idempotencyKey, 128));
    const answer = await this.#transport.request(
      path,
      "POST",
      status,
      options,
      body,
      options.idempotencyKey,
    );
    return reservationSplitGroup(answer);
  }
  async create(
    input: ReservationSplitCreateInput,
    options: SendOptions,
  ): Promise<ReservationSplitGroup> {
    return this.#post(this.#root(), createBody(input), 201, options);
  }
  async list(
    query: ReservationSplitQuery = {},
    options: RequestOptions = {},
  ): Promise<ReservationSplitGroupPage> {
    check(!!query && typeof query === "object");
    check(Object.keys(query).every((k) => k === "limit" || k === "cursor"));
    if (query.cursor !== undefined) check(cursor(query.cursor));
    const search = queryString({
      limit: limitOf(query.limit, maximumLimit),
      cursor: query.cursor,
    });
    const answer = await this.#transport.request(
      this.#root(search),
      "GET",
      200,
      options,
    );
    return pageOf(answer);
  }
  async get(
    groupID: string,
    options: RequestOptions = {},
  ): Promise<ReservationSplitGroup> {
    const path = this.#root("/" + segment(groupID));
    return reservationSplitGroup(
      await this.#transport.request(path, "GET", 200, options),
    );
  }
  async cancel(
    groupID: string,
    input: ReservationSplitMutationInput,
    options: SendOptions,
  ): Promise<ReservationSplitGroup> {
    const path = this.#root("/" + segment(groupID) + "/cancel");
    return this.#post(path, mutationBody(input), 200, options);
  }
  // The batch ordinal is a path segment bounded by the contract, never a query parameter.
  async cancelBatch(
    groupID: string,
    ordinal: number,
    input: ReservationSplitMutationInput,
    options: SendOptions,
  ): Promise<ReservationSplitGroup> {
    check(bounded(ordinal, 1, maximumOrdinal));
    const path = this.#root(
      "/" + segment(groupID) + "/batches/" + String(ordinal) + "/cancel",
    );
    return this.#post(path, mutationBody(input), 200, options);
  }
}
