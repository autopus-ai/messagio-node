import { MemberTransport } from "./member-transport.js";
import { exact, identifier, instant, version } from "./member-projections.js";
import { queryString, limitOf } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import {
  classifications,
  createBody,
  mutationBody,
  types,
} from "./member-reservations-body.js";
import type {
  ReservationContent,
  ReservationCreateInput,
  ReservationDetail,
  ReservationDetailQuery,
  ReservationHeader,
  ReservationItem,
  ReservationListQuery,
  ReservationMutationInput,
  ReservationPage,
  ReservationRescheduleInput,
  ReservationScheduleBounds,
} from "./member-reservations-types.js";
export type * from "./member-reservations-types.js";

const states: readonly string[] = ["WAITING", "DISPATCHING", "COMPLETED", "CANCELLED", "FAILED", "PARTIAL"];
const itemStates: readonly string[] = ["PENDING", "ACCEPTED", "FAILED", "CANCELLED"];
const deliveryStates: readonly string[] = ["accepted", "dispatching", "provider_accepted", "sent", "delivered", "failed", "delivery_unknown"];
const failureCodes: readonly string[] = ["schedule_expired", "authority_invalid", "invalid_data", "sender_not_approved", "recipient_suppressed", "policy_denied", "insufficient_funds", "retry_exhausted", "content_blocked", "content_hold_failed"];
const headerRequired: readonly string[] = ["reservation_id", "state", "version", "requested_type", "classification", "scheduled_at", "due_at", "created_at", "pii_state", "total_count", "pending_count", "accepted_count", "failed_count", "cancelled_count"];

const counted = (value: unknown, least: number): value is number =>
  Number.isInteger(value) && Number(value) >= least && Number(value) <= 1000;
const token = (value: unknown): value is string => visible(value, 512);
// refuse turns a value-level contract breach into the same protocol failure the closed
// projection raises for an unknown or missing field.
const refuse = (): never => exact(undefined, ["reservation"]) as never;

function headerOf(value: Record<string, unknown>): ReservationHeader {
  const ok =
    identifier(value.reservation_id) &&
    states.includes(value.state as string) &&
    version(value.version) &&
    types.includes(value.requested_type as string) &&
    classifications.includes(value.classification as string) &&
    instant(value.scheduled_at) &&
    instant(value.due_at) &&
    instant(value.created_at) &&
    (value.terminal_at === undefined || instant(value.terminal_at)) &&
    (value.pii_state === "LIVE" || value.pii_state === "ERASED") &&
    counted(value.total_count, 1) &&
    counted(value.pending_count, 0) &&
    counted(value.accepted_count, 0) &&
    counted(value.failed_count, 0) &&
    counted(value.cancelled_count, 0);
  // A header the client cannot fully describe is refused rather than partially trusted.
  if (!ok) refuse();
  return value as unknown as ReservationHeader;
}
function header(value: unknown): ReservationHeader {
  return headerOf(exact(value, headerRequired, ["terminal_at"]));
}
function item(value: unknown): ReservationItem {
  const fields = exact(value, ["ordinal", "state"], [
    "recipient_mask",
    "message_id",
    "delivery_state",
    "failure_code",
  ]);
  const ok =
    Number.isInteger(fields.ordinal) &&
    Number(fields.ordinal) >= 1 &&
    Number(fields.ordinal) <= 1000 &&
    itemStates.includes(fields.state as string) &&
    (fields.recipient_mask === undefined ||
      (typeof fields.recipient_mask === "string" &&
        /^\*{8}[0-9]{4}$/.test(fields.recipient_mask))) &&
    (fields.message_id === undefined || identifier(fields.message_id)) &&
    (fields.delivery_state === undefined ||
      deliveryStates.includes(fields.delivery_state as string)) &&
    (fields.failure_code === undefined ||
      failureCodes.includes(fields.failure_code as string));
  if (!ok) refuse();
  return fields as unknown as ReservationItem;
}
function content(value: unknown): ReservationContent {
  const fields = exact(value, ["sender_id", "body"], ["title"]);
  const ok =
    identifier(fields.sender_id) &&
    typeof fields.body === "string" &&
    (fields.title === undefined || typeof fields.title === "string");
  if (!ok) refuse();
  return fields as unknown as ReservationContent;
}
function detail(value: unknown): ReservationDetail {
  const fields = exact(value, [...headerRequired, "items"], [
    "terminal_at",
    "items_next_cursor",
    "content",
  ]);
  // projection-lint: validate-only (the header members are scalars of fields itself)
  headerOf(fields);
  if (!Array.isArray(fields.items) || fields.items.length > 100)
    refuse();
  const items = (fields.items as unknown[]).map(item);
  if (fields.items_next_cursor !== undefined && !token(fields.items_next_cursor))
    refuse();
  if (fields.content !== undefined) fields.content = content(fields.content);
  return { ...(fields as unknown as ReservationDetail), items };
}
// The advertised bounds are plain integers and one timezone-qualified wall-clock window. The
// client projects them as declared and reinterprets nothing: no instant, no local conversion.
const clock = (value: unknown): value is string =>
  typeof value === "string" && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value);
function scheduleBounds(value: unknown): ReservationScheduleBounds {
  const fields = exact(value, [
    "minimum_lead_ms",
    "maximum_horizon_ms",
    "change_deadline_ms",
    "expiry_ms",
    "maximum_split_batches",
    "split_default_batch_size",
    "split_default_interval_minutes",
    "night_window",
  ]);
  const least: Record<string, number> = {
    minimum_lead_ms: 0,
    maximum_horizon_ms: 1,
    change_deadline_ms: 0,
    expiry_ms: 1,
    maximum_split_batches: 1,
    split_default_batch_size: 1,
    split_default_interval_minutes: 0,
  };
  for (const [key, floor] of Object.entries(least))
    if (!Number.isSafeInteger(fields[key]) || Number(fields[key]) < floor)
      refuse();
  const window = exact(fields.night_window, ["timezone", "start", "end"]);
  if (
    typeof window.timezone !== "string" ||
    window.timezone.length === 0 ||
    !clock(window.start) ||
    !clock(window.end)
  )
    refuse();
  return fields as unknown as ReservationScheduleBounds;
}
function page(value: unknown): ReservationPage {
  const fields = exact(value, ["reservations", "schedule_bounds"], [
    "next_cursor",
  ]);
  if (!Array.isArray(fields.reservations) || fields.reservations.length > 100)
    refuse();
  if (fields.next_cursor !== undefined && !token(fields.next_cursor))
    refuse();
  const reservations = (fields.reservations as unknown[]).map(header);
  const schedule_bounds = scheduleBounds(fields.schedule_bounds);
  return fields.next_cursor === undefined
    ? { reservations, schedule_bounds }
    : {
        reservations,
        schedule_bounds,
        next_cursor: fields.next_cursor as string,
      };
}
export class MemberReservations {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // RSV01: the caller owns the idempotency key. The route answers 201 on first acceptance and
  // 200 on an exact replay, so both declared statuses are accepted; nothing is retried here.
  async create(
    input: ReservationCreateInput,
    options: SendOptions,
  ): Promise<ReservationHeader> {
    check(visible(options?.idempotencyKey, 128));
    return header(
      await this.#transport.request(
        this.#transport.v1("/reservations"),
        "POST",
        [201, 200],
        options,
        createBody(input),
        options?.idempotencyKey,
        1048576,
      ),
    );
  }
  // RSV02
  async list(
    query: ReservationListQuery = {},
    options: RequestOptions = {},
  ): Promise<ReservationPage> {
    check(!!query && typeof query === "object");
    if (query.cursor !== undefined) check(token(query.cursor));
    if (query.state !== undefined) check(states.includes(query.state));
    const suffix = queryString({
      limit: limitOf(query.limit, 100),
      cursor: query.cursor,
      state: query.state,
    });
    return page(
      await this.#transport.request(
        this.#transport.v1("/reservations" + suffix),
        "GET",
        200,
        options,
      ),
    );
  }
  // RSV03
  async get(
    reservationID: string,
    query: ReservationDetailQuery = {},
    options: RequestOptions = {},
  ): Promise<ReservationDetail> {
    check(!!query && typeof query === "object");
    if (query.item_cursor !== undefined) check(token(query.item_cursor));
    const suffix = queryString({
      item_limit: limitOf(query.item_limit, 100),
      item_cursor: query.item_cursor,
    });
    return detail(
      await this.#transport.request(
        this.#transport.v1("/reservations/" + segment(reservationID) + suffix),
        "GET",
        200,
        options,
      ),
    );
  }
  // RSV04: the caller's expected version is sent verbatim; no read-modify-write happens here.
  async cancel(
    reservationID: string,
    input: ReservationMutationInput,
    options: SendOptions,
  ): Promise<ReservationHeader> {
    return this.#mutate(reservationID, "cancel", 200, input, options);
  }
  // RSV05: dispatch-now is accepted, not delivered. It declares 202 on first acceptance and
  // 200 on an exact replay.
  async dispatchNow(
    reservationID: string,
    input: ReservationMutationInput,
    options: SendOptions,
  ): Promise<ReservationHeader> {
    return this.#mutate(reservationID, "dispatch-now", [202, 200], input, options);
  }
  // RSV06
  async reschedule(
    reservationID: string,
    input: ReservationRescheduleInput,
    options: SendOptions,
  ): Promise<ReservationHeader> {
    check(!!input && typeof input === "object");
    // These routes declare Idempotency-Key, so its presence is this family's contract.
    check(visible(options?.idempotencyKey, 128));
    check(version(input.expected_version));
    check(instant(input.scheduled_at));
    return header(
      await this.#transport.request(
        this.#transport.v1(
          "/reservations/" + segment(reservationID) + "/reschedule",
        ),
        "POST",
        200,
        options,
        JSON.stringify({
          expected_version: input.expected_version,
          scheduled_at: input.scheduled_at,
        }),
        options?.idempotencyKey,
      ),
    );
  }
  async #mutate(
    reservationID: string,
    action: string,
    expected: number | readonly number[],
    input: ReservationMutationInput,
    options: SendOptions,
  ): Promise<ReservationHeader> {
    check(visible(options?.idempotencyKey, 128));
    return header(
      await this.#transport.request(
        this.#transport.v1(
          "/reservations/" + segment(reservationID) + "/" + action,
        ),
        "POST",
        expected,
        options,
        mutationBody(input),
        options?.idempotencyKey,
      ),
    );
  }
}
