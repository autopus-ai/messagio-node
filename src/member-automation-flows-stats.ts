import { MsgmcpError } from "./errors.js";
import { exact, instant } from "./member-projections.js";
import { nodeID } from "./member-automation-flows-shape.js";
import type { AutomationWorkflowStats } from "./member-automation-flows-types.js";

function refuse(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}
const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
// Head 119's counts, answered only where head 119 is installed beside conversion_rate_30d (a
// ratio) and goal_revenue_krw_30d (a KRW sum).
const plusCounts = [
  "entered_30d",
  "suppressed_today",
  "goal_reached_30d",
  "capped_30d",
  "quiet_deferred_30d",
  "quiet_skipped_30d",
  "webhook_failed_30d",
];
const triggerErrors = ["segment_unavailable", "audience_too_large", "occurrence_missed", "evaluation_failed"];

// stats projects the single-workflow read's figures for the current Korean day: sends, the
// quoted cost (KRW minor units), refused runs, runs per split branch, and a scheduled trigger's
// last evaluation, plus the head-119 goal, policy and webhook figures of the last 30 days.
export function stats(value: unknown): AutomationWorkflowStats {
  const row = exact(
    value,
    ["kst_day", "sends_today", "spent_minor_today", "runs_refused_today", "split_branches"],
    ["trigger", ...plusCounts, "conversion_rate_30d", "goal_revenue_krw_30d"],
  );
  refuse(typeof row.kst_day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.kst_day));
  refuse(count(row.sends_today) && count(row.spent_minor_today) && count(row.runs_refused_today));
  refuse(Array.isArray(row.split_branches));
  refuse(plusCounts.every((key) => row[key] === undefined || count(row[key])));
  refuse(row.goal_revenue_krw_30d === undefined || Number.isSafeInteger(row.goal_revenue_krw_30d));
  const rate = row.conversion_rate_30d;
  refuse(rate === undefined || (typeof rate === "number" && Number.isFinite(rate) && rate >= 0 && rate <= 1));
  const branches = row.split_branches.map((entry) => {
    const one = exact(entry, ["version", "node_id", "branch", "runs"]);
    refuse(Number.isSafeInteger(one.version) && Number(one.version) >= 1);
    refuse(typeof one.node_id === "string" && nodeID.test(one.node_id));
    refuse(Number.isSafeInteger(one.branch) && Number(one.branch) >= 0 && Number(one.branch) <= 3 && count(one.runs));
    return { ...one } as AutomationWorkflowStats["split_branches"][number];
  });
  const answer: AutomationWorkflowStats = { ...(row as AutomationWorkflowStats), split_branches: branches };
  if (row.trigger !== undefined) {
    const trigger = exact(row.trigger, ["next_due_at", "last_evaluated_at", "last_error_code", "evaluations"]);
    refuse(instant(trigger.next_due_at));
    refuse(trigger.last_evaluated_at === null || instant(trigger.last_evaluated_at));
    refuse(trigger.last_error_code === null || triggerErrors.includes(trigger.last_error_code as string));
    refuse(count(trigger.evaluations));
    answer.trigger = { ...trigger } as AutomationWorkflowStats["trigger"];
  }
  return answer;
}
