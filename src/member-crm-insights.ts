import { exact } from "./member-projections.js";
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
