import { closed, exact } from "./member-projections.js";
import { bounded, refuse, segmentID } from "./member-crm-shape.js";

// Head 166's CRM insight reads (crm-plus.schema.json): the order.paid repurchase cohort (CRM75),
// one segment's daily size history (CRM76) and every active segment's week-over-week size (CRM77).
export type CrmRepurchaseCell = { offset: number; buyers: number; rate: number };
export type CrmRepurchaseCohortRow = { month: string; buyers: number; repurchase: CrmRepurchaseCell[] };
// tracked is false when the workspace never received order.paid.
export type CrmRepurchaseCohort = {
  object: "repurchase_cohort";
  event: "order.paid";
  months: number;
  tracked: boolean;
  as_of_month: string;
  cohorts: CrmRepurchaseCohortRow[];
};
export type CrmRepurchaseCohortQuery = { months?: number };
// capped is true when the segment selected more than 1,000,000 contacts (size is then 1,000,000).
export type CrmSegmentSizeDay = { day: string; size: number; capped: boolean };
export type CrmSegmentSizeHistory = { object: "segment_size_history"; segment_id: string; days: CrmSegmentSizeDay[] };
export type CrmSegmentSizeHistoryQuery = { days?: number };
// previous, since_day and change are null when no size was recorded that day or either is capped.
export type CrmSegmentSizeChange = {
  segment_id: string;
  day: string;
  size: number;
  capped: boolean;
  previous: number | null;
  since_day: string | null;
  change: number | null;
};
export type CrmSegmentSizeChanges = { object: "segment_size_changes"; segments: CrmSegmentSizeChange[] };

const count = (value: unknown) => bounded(value, 0, Number.MAX_SAFE_INTEGER);
const month = (value: unknown) => typeof value === "string" && /^[0-9]{4}-[0-9]{2}$/.test(value);
const day = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const segment = (value: unknown) => typeof value === "string" && segmentID.test(value);

function cell(value: unknown): CrmRepurchaseCell {
  const row = exact(value, ["offset", "buyers", "rate"]);
  refuse(bounded(row.offset, 1, 11) && count(row.buyers));
  refuse(typeof row.rate === "number" && row.rate >= 0 && row.rate <= 1);
  return row as unknown as CrmRepurchaseCell;
}
function cohort(value: unknown): CrmRepurchaseCohortRow {
  const row = exact(value, ["month", "buyers", "repurchase"]);
  refuse(month(row.month) && count(row.buyers));
  refuse(Array.isArray(row.repurchase) && row.repurchase.length <= 11);
  return { month: row.month as string, buyers: row.buyers as number, repurchase: (row.repurchase as unknown[]).map(cell) };
}
export function repurchaseCohort(value: unknown): CrmRepurchaseCohort {
  const row = exact(value, ["object", "event", "months", "tracked", "as_of_month", "cohorts"]);
  refuse(row.object === "repurchase_cohort" && row.event === "order.paid" && bounded(row.months, 1, 12));
  refuse(typeof row.tracked === "boolean" && month(row.as_of_month));
  refuse(Array.isArray(row.cohorts) && row.cohorts.length <= 12);
  return { ...(row as unknown as CrmRepurchaseCohort), cohorts: (row.cohorts as unknown[]).map(cohort) };
}

function sizeDay(value: unknown): CrmSegmentSizeDay {
  const row = exact(value, ["day", "size", "capped"]);
  refuse(day(row.day) && count(row.size) && typeof row.capped === "boolean");
  return row as unknown as CrmSegmentSizeDay;
}
export function segmentSizeHistory(value: unknown, segmentId: string): CrmSegmentSizeHistory {
  const row = exact(value, ["object", "segment_id", "days"]);
  refuse(row.object === "segment_size_history" && row.segment_id === segmentId);
  refuse(Array.isArray(row.days) && row.days.length <= 90);
  return { object: "segment_size_history", segment_id: segmentId, days: (row.days as unknown[]).map(sizeDay) };
}

function sizeChange(value: unknown): CrmSegmentSizeChange {
  const row = exact(value, ["segment_id", "day", "size", "capped", "previous", "since_day", "change"]);
  refuse(segment(row.segment_id) && day(row.day) && count(row.size) && typeof row.capped === "boolean");
  refuse(row.previous === null || count(row.previous));
  refuse(row.since_day === null || day(row.since_day));
  refuse(row.change === null || Number.isSafeInteger(row.change));
  return row as unknown as CrmSegmentSizeChange;
}
export function segmentSizeChanges(value: unknown): CrmSegmentSizeChanges {
  const row = exact(value, ["object", "segments"]);
  refuse(row.object === "segment_size_changes" && Array.isArray(row.segments));
  return { object: "segment_size_changes", segments: (row.segments as unknown[]).map(sizeChange) };
}

export type CrmBehaviorQuery = { event_id: number; step_id: number; goal_id: number; hours: 24 | 168 };
type ReturnDay = { eligible: number; returned: number };
export type CrmBehaviorReport = {
  through: string;
  profiles: number;
  events: number;
  active_1: number;
  active_7: number;
  active_30: number;
  eligible: number;
  advanced: number;
  converted: number;
  d1: ReturnDay;
  d7: ReturnDay;
  d30: ReturnDay;
};

export function behaviorReport(value: unknown): CrmBehaviorReport {
  const keys = ["profiles", "events", "active_1", "active_7", "active_30", "eligible", "advanced", "converted"];
  const row = closed(value, ["through", ...keys, "d1", "d7", "d30"]);
  refuse(day(row.through) && Number.isFinite(Date.parse(row.through)) && new Date(row.through).toISOString().slice(0, 10) === row.through);
  refuse(keys.every((key) => count(row[key])));
  const r = row as unknown as CrmBehaviorReport;
  refuse(r.events >= r.profiles && r.active_1 <= r.active_7 && r.active_7 <= r.active_30 && r.active_30 <= r.profiles);
  refuse(r.converted <= r.advanced && r.advanced <= r.eligible && r.eligible <= r.profiles);
  let max = r.profiles;
  for (const entry of [r.d1, r.d7, r.d30]) {
    const pair = closed(entry, ["eligible", "returned"]);
    refuse(bounded(pair.eligible, 0, max) && bounded(pair.returned, 0, pair.eligible));
    max = entry.eligible;
  }
  return { ...r, d1: { ...r.d1 }, d7: { ...r.d7 }, d30: { ...r.d30 } };
}

const moneyKeys = ["orders", "buyers", "repeat_buyers", "revenue_krw", "attributed_krw", "intervals", "interval_seconds", "excluded"] as const;
const growthKeys = ["new_30", "previous_30", "purchased_new", "inactive"] as const;
export type CrmGrowthSummary = Record<typeof growthKeys[number], number> & {
  through: string;
  revenue: { tracked: boolean } & Record<typeof moneyKeys[number], number>;
};
export type CrmPathPoint = { event_id: number; profiles: number };
export type CrmEventPaths = { through: string; profiles: number; before: CrmPathPoint[]; after: CrmPathPoint[] };

function reportDay(value: unknown): string {
  refuse(day(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
  return value as string;
}
export function growthSummary(value: unknown): CrmGrowthSummary {
  const row = closed(value, ["through", ...growthKeys, "revenue"]);
  const revenue = closed(row.revenue, ["tracked", ...moneyKeys]);
  refuse(growthKeys.every(k => count(row[k])) && moneyKeys.every(k => count(revenue[k])));
  const r = revenue as CrmGrowthSummary["revenue"];
  const summary = row as unknown as CrmGrowthSummary;
  refuse(summary.purchased_new <= summary.new_30 && typeof r.tracked === "boolean");
  refuse(r.tracked || moneyKeys.every(k => r[k] === 0));
  refuse(r.orders - r.buyers === r.intervals && r.repeat_buyers <= Math.min(r.buyers, r.intervals));
  refuse(r.attributed_krw <= r.revenue_krw && (r.intervals > 0 || r.interval_seconds === 0));
  return { ...summary, through: reportDay(row.through), revenue: r };
}
function side(points: unknown, total: number): CrmPathPoint[] {
  refuse(Array.isArray(points) && points.length <= 5);
  const seen = new Set<number>();
  let sum = 0;
  return (points as unknown[]).map(entry => {
    const point = closed(entry, ["event_id", "profiles"]) as CrmPathPoint;
    refuse(bounded(point.event_id, 1, 500) && bounded(point.profiles, 1, total));
    sum += point.profiles;
    refuse(!seen.has(point.event_id) && sum <= total);
    seen.add(point.event_id);
    return point;
  });
}
export function eventPaths(value: unknown): CrmEventPaths {
  const row = closed(value, ["through", "profiles", "before", "after"]);
  refuse(count(row.profiles));
  const profiles = row.profiles as number;
  return { through: reportDay(row.through), profiles, before: side(row.before, profiles), after: side(row.after, profiles) };
}
