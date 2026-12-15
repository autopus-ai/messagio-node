import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { cursor, exact, identifier, instant, version } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";

// Bounds are the contract's own (reservation-repeat.schema.json $defs); an omitted optional is
// simply not sent, so no cadence or flag is invented here.
const maximumOrdinal = 52;
const maximumInterval = 52;
const maximumCount = 52;
const maximumLimit = 100;
const units = ["DAY", "WEEK", "MONTH"] as const;
const planStates = ["ACTIVE", "CANCELLED"] as const;
const roundStates = ["WAITING", "DISPATCHED", "CANCELLED"] as const;

export type ReservationRepeatUnit = (typeof units)[number];
export type ReservationRepeatPlanState = (typeof planStates)[number];
export type ReservationRepeatRoundState = (typeof roundStates)[number];

export interface ReservationRepeatCreateInput {
  origin_reservation_id: string;
  unit: ReservationRepeatUnit;
  interval: number;
  count: number;
  deny_night?: boolean;
  first_at: string;
}
export interface ReservationRepeatMutationInput {
  expected_version: number;
}
export interface ReservationRepeatQuery {
  limit?: number;
  cursor?: string;
}
export interface ReservationRepeatRound {
  ordinal: number;
  scheduled_at: string;
  state: ReservationRepeatRoundState;
  reservation_id?: string;
  version: number;
}
export interface ReservationRepeatPlan {
  plan_id: string;
  origin_reservation_id: string;
  unit: ReservationRepeatUnit;
  interval: number;
  count: number;
  deny_night: boolean;
  first_at: string;
  state: ReservationRepeatPlanState;
  version: number;
  waiting_rounds?: number;
  rounds?: ReservationRepeatRound[];
}
export interface ReservationRepeatPlanPage {
  plans: ReservationRepeatPlan[];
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

function createBody(input: ReservationRepeatCreateInput): string {
  check(!!input && typeof input === "object");
  check(identifier(input.origin_reservation_id));
  check(member(units, input.unit));
  check(bounded(input.interval, 1, maximumInterval));
  check(bounded(input.count, 1, maximumCount));
  check(input.deny_night === undefined || typeof input.deny_night === "boolean");
  check(instant(input.first_at));
  const body: Record<string, unknown> = {
    origin_reservation_id: input.origin_reservation_id,
    unit: input.unit,
    interval: input.interval,
    count: input.count,
  };
  if (input.deny_night !== undefined) body.deny_night = input.deny_night;
  body.first_at = input.first_at;
  return JSON.stringify(body);
}

// Every repeat mutation carries the caller's expected version: the client never reads the plan
// first to discover one.
function mutationBody(input: ReservationRepeatMutationInput): string {
  check(!!input && typeof input === "object");
  check(Object.keys(input).every((key) => key === "expected_version"));
  check(version(input.expected_version));
  return JSON.stringify({ expected_version: input.expected_version });
}

// exact() has already closed the key set, so once every present value is validated the row is
// the projection: copying it cannot smuggle an undescribed field.
function roundOf(value: unknown): ReservationRepeatRound {
  const row = exact(
    value,
    ["ordinal", "scheduled_at", "state", "version"],
    ["reservation_id"],
  );
  sound(bounded(row.ordinal, 1, maximumOrdinal));
  sound(instant(row.scheduled_at));
  sound(member(roundStates, row.state));
  sound(version(row.version));
  if (Object.hasOwn(row, "reservation_id")) sound(identifier(row.reservation_id));
  return { ...row } as unknown as ReservationRepeatRound;
}

export function reservationRepeatPlan(value: unknown): ReservationRepeatPlan {
  const row = exact(
    value,
    ["plan_id", "origin_reservation_id", "unit", "interval", "count",
      "deny_night", "first_at", "state", "version"],
    ["waiting_rounds", "rounds"],
  );
  sound(identifier(row.plan_id));
  sound(identifier(row.origin_reservation_id));
  sound(member(units, row.unit));
  sound(bounded(row.interval, 1, maximumInterval));
  sound(bounded(row.count, 1, maximumCount));
  sound(typeof row.deny_night === "boolean");
  sound(instant(row.first_at));
  sound(member(planStates, row.state));
  sound(version(row.version));
  if (Object.hasOwn(row, "waiting_rounds"))
    sound(bounded(row.waiting_rounds, 0, maximumOrdinal));
  const plan = { ...row } as unknown as ReservationRepeatPlan;
  if (Object.hasOwn(row, "rounds")) {
    sound(Array.isArray(row.rounds) && row.rounds.length <= maximumOrdinal);
    plan.rounds = (row.rounds as unknown[]).map(roundOf);
  }
  return plan;
}

function pageOf(value: unknown): ReservationRepeatPlanPage {
  const row = exact(value, ["plans"], ["next_cursor"]);
  sound(Array.isArray(row.plans) && row.plans.length <= maximumLimit);
  if (Object.hasOwn(row, "next_cursor")) sound(cursor(row.next_cursor));
  const page = { ...row } as unknown as ReservationRepeatPlanPage;
  page.plans = (row.plans as unknown[]).map(reservationRepeatPlan);
  return page;
}

// MemberReservationRepeatPlans covers RPT01-RPT05: the caller's own repeat plans and the
// round-level cancel that addresses one ordinal as a path segment.
export class MemberReservationRepeatPlans {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  #root(suffix = ""): string {
    return this.#transport.v1("/reservation-repeat-plans" + suffix);
  }
  async #post(
    path: string,
    body: string,
    status: number,
    options: SendOptions,
  ): Promise<ReservationRepeatPlan> {
    // RPT01, RPT04 and RPT05 declare Idempotency-Key: the key is the caller's and required.
    check(visible(options?.idempotencyKey, 128));
    const answer = await this.#transport.request(
      path,
      "POST",
      status,
      options,
      body,
      options.idempotencyKey,
    );
    return reservationRepeatPlan(answer);
  }
  async create(
    input: ReservationRepeatCreateInput,
    options: SendOptions,
  ): Promise<ReservationRepeatPlan> {
    return this.#post(this.#root(), createBody(input), 201, options);
  }
  async list(
    query: ReservationRepeatQuery = {},
    options: RequestOptions = {},
  ): Promise<ReservationRepeatPlanPage> {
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
    planID: string,
    options: RequestOptions = {},
  ): Promise<ReservationRepeatPlan> {
    const path = this.#root("/" + segment(planID));
    return reservationRepeatPlan(
      await this.#transport.request(path, "GET", 200, options),
    );
  }
  async cancel(
    planID: string,
    input: ReservationRepeatMutationInput,
    options: SendOptions,
  ): Promise<ReservationRepeatPlan> {
    const path = this.#root("/" + segment(planID) + "/cancel");
    return this.#post(path, mutationBody(input), 200, options);
  }
  // The round ordinal is a path segment bounded by the contract, never a query parameter.
  async cancelRound(
    planID: string,
    ordinal: number,
    input: ReservationRepeatMutationInput,
    options: SendOptions,
  ): Promise<ReservationRepeatPlan> {
    check(bounded(ordinal, 1, maximumOrdinal));
    const path = this.#root(
      "/" + segment(planID) + "/rounds/" + String(ordinal) + "/cancel",
    );
    return this.#post(path, mutationBody(input), 200, options);
  }
}
