import { MsgmcpError } from "./errors.js";
import { exact } from "./member-projections.js";

// The member half of the settlement family: the monthly statements of the caller's own
// workspace, and the expiry schedule of its purchased balance.
//
// Every amount is an integer count of whole KRW. No amount is ever parsed as a float, scaled,
// rounded or summed into a figure the server did not state. The one arithmetic this client
// performs is a check, not a derivation: the closing balance must equal the opening balance
// plus the period's own movements, on both buckets. A statement that does not balance is a
// protocol failure, because a reader cannot tell which of the two sides to trust.
//
// The operator side of this family - the per-period read, the close and the reopen - is not
// here. A member reads what an operator caused; it never causes it. The reopening records
// themselves are an operator read, so a member sees the unlock only as the state and the
// reopen count its own statement carries.

/** OPEN is still accruing, CLOSED is final, REOPENED was unlocked after a close. */
export type SettlementPeriodState = "OPEN" | "CLOSED" | "REOPENED";
/** Who closed the period. Absent while it is still open. */
export type SettlementCloseActor = "SCHEDULER" | "OPERATOR";

export interface SettlementPeriod {
  workspace_id: string;
  period_year: number;
  period_month: number;
  state: SettlementPeriodState;
  opening_purchased_krw: number;
  opening_granted_krw: number;
  payments_krw: number;
  grants_krw: number;
  usage_purchased_krw: number;
  usage_granted_krw: number;
  refunds_krw: number;
  /** Retained fee. The net plus this fee is the gross that left the wallet. */
  refund_fees_krw: number;
  expiry_purchased_krw: number;
  expiry_granted_krw: number;
  closing_purchased_krw: number;
  closing_granted_krw: number;
  /** How many times this period has been unlocked after a close. Zero for most periods. */
  reopen_count: number;
  version: number;
  closed_at?: string;
  closed_actor?: SettlementCloseActor;
  /** Present only when an operator, rather than the scheduler, closed the period. */
  closed_by?: string;
}

export interface PurchasedExpiryLot {
  id: string;
  charge_ref: string;
  amount_krw: number;
  remaining_krw: number;
  charged_at: string;
  expires_at: string;
  /** The one notice, sent thirty days before the lot dies. */
  pre_expiry_notice_sent: boolean;
}

export interface PurchasedExpirySchedule {
  workspace_id: string;
  /**
   * The spendable purchased balance. It counts unexpired lots only, so it is deliberately not
   * the sum of the remaining lots below: a lot whose instant has passed but which the sweep
   * has not retired yet is still listed and is already excluded from this figure.
   */
  purchased_balance_krw: number;
  expiry_years: 5;
  notice_lead_days: 30;
  /** The soonest instant a listed lot dies. Absent when every listed lot has passed it. */
  next_expiry_at?: string;
  /** Soonest death first: the order the balance will be spent in. */
  lots: PurchasedExpiryLot[];
}

const fail = (): never => {
  throw new MsgmcpError("protocol");
};
const states = ["OPEN", "CLOSED", "REOPENED"];
// amount keeps money an integer. A non-integer, a string amount or an unsafe magnitude is
// refused rather than coerced: a rounded statement is a wrong statement.
const amount = (value: unknown, minimum = 0): number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value >= minimum
    ? value
    : fail();
const instant = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value));
const text = (value: unknown, maximum: number): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= maximum;

const periodFields = [
  "workspace_id",
  "period_year",
  "period_month",
  "state",
  "opening_purchased_krw",
  "opening_granted_krw",
  "payments_krw",
  "grants_krw",
  "usage_purchased_krw",
  "usage_granted_krw",
  "refunds_krw",
  "refund_fees_krw",
  "expiry_purchased_krw",
  "expiry_granted_krw",
  "closing_purchased_krw",
  "closing_granted_krw",
  "reopen_count",
  "version",
];

export function settlementPeriod(value: unknown): SettlementPeriod {
  const row = exact(value, periodFields, [
    "closed_at",
    "closed_actor",
    "closed_by",
  ]);
  if (
    !text(row.workspace_id, 128) ||
    typeof row.state !== "string" ||
    !states.includes(row.state) ||
    !Number.isSafeInteger(row.period_year) ||
    (row.period_year as number) < 2000 ||
    (row.period_year as number) > 2999 ||
    !Number.isSafeInteger(row.period_month) ||
    (row.period_month as number) < 1 ||
    (row.period_month as number) > 12
  )
    return fail();
  const period: SettlementPeriod = {
    workspace_id: row.workspace_id,
    period_year: row.period_year as number,
    period_month: row.period_month as number,
    state: row.state as SettlementPeriodState,
    // A balance may be negative in principle; a movement is a magnitude and never is.
    opening_purchased_krw: amount(row.opening_purchased_krw, -Infinity),
    opening_granted_krw: amount(row.opening_granted_krw, -Infinity),
    payments_krw: amount(row.payments_krw),
    grants_krw: amount(row.grants_krw),
    usage_purchased_krw: amount(row.usage_purchased_krw),
    usage_granted_krw: amount(row.usage_granted_krw),
    refunds_krw: amount(row.refunds_krw),
    refund_fees_krw: amount(row.refund_fees_krw),
    expiry_purchased_krw: amount(row.expiry_purchased_krw),
    expiry_granted_krw: amount(row.expiry_granted_krw),
    closing_purchased_krw: amount(row.closing_purchased_krw, -Infinity),
    closing_granted_krw: amount(row.closing_granted_krw, -Infinity),
    reopen_count: amount(row.reopen_count),
    version: amount(row.version, 1),
  };
  // The purchased bucket loses the refund net and the retained fee separately, because the
  // gross that left the wallet is the two together.
  if (
    period.closing_purchased_krw !==
      period.opening_purchased_krw +
        period.payments_krw -
        period.usage_purchased_krw -
        period.refunds_krw -
        period.refund_fees_krw -
        period.expiry_purchased_krw ||
    period.closing_granted_krw !==
      period.opening_granted_krw +
        period.grants_krw -
        period.usage_granted_krw -
        period.expiry_granted_krw
  )
    return fail();
  // A reopened period has been closed at least once, and a close is dated by whoever made it.
  if (period.state === "REOPENED" && period.reopen_count < 1) return fail();
  if (period.state === "OPEN" && period.reopen_count !== 0) return fail();
  const closed = Object.hasOwn(row, "closed_at");
  if (closed !== Object.hasOwn(row, "closed_actor")) return fail();
  if (closed) {
    if (
      !instant(row.closed_at) ||
      (row.closed_actor !== "SCHEDULER" && row.closed_actor !== "OPERATOR") ||
      period.state === "OPEN"
    )
      return fail();
    period.closed_at = row.closed_at;
    period.closed_actor = row.closed_actor;
  }
  if (Object.hasOwn(row, "closed_by")) {
    // The closing operator is named only where an operator did the closing.
    if (!text(row.closed_by, 128) || row.closed_actor !== "OPERATOR")
      return fail();
    period.closed_by = row.closed_by;
  }
  return period;
}

export function purchasedExpirySchedule(
  value: unknown,
): PurchasedExpirySchedule {
  const row = exact(
    value,
    [
      "workspace_id",
      "purchased_balance_krw",
      "expiry_years",
      "notice_lead_days",
      "lots",
    ],
    ["next_expiry_at"],
  );
  if (
    !text(row.workspace_id, 128) ||
    row.expiry_years !== 5 ||
    row.notice_lead_days !== 30 ||
    !Array.isArray(row.lots) ||
    row.lots.length > 500
  )
    return fail();
  let previous = -Infinity;
  const lots = row.lots.map((entry) => {
    const lot = exact(entry, [
      "id",
      "charge_ref",
      "amount_krw",
      "remaining_krw",
      "charged_at",
      "expires_at",
      "pre_expiry_notice_sent",
    ]);
    if (
      !text(lot.id, 128) ||
      !text(lot.charge_ref, 128) ||
      !instant(lot.charged_at) ||
      !instant(lot.expires_at) ||
      typeof lot.pre_expiry_notice_sent !== "boolean"
    )
      return fail();
    const projected: PurchasedExpiryLot = {
      id: lot.id,
      charge_ref: lot.charge_ref,
      amount_krw: amount(lot.amount_krw, 1),
      // A listed lot still has something left; a spent lot is not listed at all.
      remaining_krw: amount(lot.remaining_krw, 1),
      charged_at: lot.charged_at,
      expires_at: lot.expires_at,
      pre_expiry_notice_sent: lot.pre_expiry_notice_sent,
    };
    // Spend order is the death order, and a lot never holds more than was charged.
    const expires = Date.parse(projected.expires_at);
    if (
      projected.remaining_krw > projected.amount_krw ||
      Date.parse(projected.charged_at) >= expires ||
      expires < previous
    )
      return fail();
    previous = expires;
    return projected;
  });
  const schedule: PurchasedExpirySchedule = {
    workspace_id: row.workspace_id,
    purchased_balance_krw: amount(row.purchased_balance_krw),
    expiry_years: 5,
    notice_lead_days: 30,
    lots,
  };
  if (Object.hasOwn(row, "next_expiry_at")) {
    // The stated instant is one of the listed lots', never a figure of this client's own.
    if (
      !instant(row.next_expiry_at) ||
      !lots.some((lot) => lot.expires_at === row.next_expiry_at)
    )
      return fail();
    schedule.next_expiry_at = row.next_expiry_at;
  }
  return schedule;
}

export function settlementPeriods(value: unknown): SettlementPeriod[] {
  if (!Array.isArray(value) || value.length > 120) return fail();
  return value.map((row) => settlementPeriod(row));
}
