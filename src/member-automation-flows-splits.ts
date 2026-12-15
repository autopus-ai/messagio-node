import { exact } from "./member-projections.js";
import { bounded, instant, oneOf, refuse } from "./member-crm-shape.js";
import { workflowID } from "./member-automation-flows-shape.js";

// Head 166's workflow funnel (AFL22) and split-node A/B tests (AFL23-AFL25), projected onto
// their declared members (crm-plus.schema.json workflow_funnel, split_tests, split_test).
export type AutomationFunnelStepKind =
  | "condition" | "wait" | "send" | "stop" | "split" | "wait_event" | "update_profile" | "webhook" | "unknown";
export type AutomationFunnelStep = { node_id: string; kind: AutomationFunnelStepKind; reached: number };
export type AutomationFunnelVersion = {
  version: number;
  entered: number;
  completed: number;
  goal_reached: number;
  steps: AutomationFunnelStep[];
};
// The runs created in the last days days, per version, and how many recorded a step at each node.
export type AutomationWorkflowFunnel = {
  object: "workflow_funnel";
  workflow_id: string;
  days: number;
  from: string;
  to: string;
  versions: AutomationFunnelVersion[];
};
export type AutomationFunnelQuery = { days?: number };

export type AutomationSplitGoal = "workflow_goal" | "conversion";
export type AutomationSplitArm = { branch: number; entered: number; reached: number; rate: number };
export type AutomationSplitDecision = {
  kind: "auto" | "manual";
  decided_at: string;
  decided_by: string;
  rollout_branch: number;
  winner: number | null;
  reason: string;
  test: "pearson_chi_square";
  alpha: number;
  degrees_of_freedom: number | null;
  statistic: number | null;
  p_value: number | null;
  significant: boolean | null;
  arms: AutomationSplitArm[];
};
// The A/B test of one split node of a published version; after the decision every later run
// takes rollout_branch and runs already assigned keep their branch.
export type AutomationSplitTest = {
  object: "split_test";
  workflow_id: string;
  version: number;
  node_id: string;
  goal: AutomationSplitGoal;
  goal_id: string | null;
  branches: number;
  decide_after_hours: number;
  min_per_branch: number | null;
  fallback_branch: number;
  started_at: string;
  decide_at: string;
  phase: "testing" | "decided";
  decision: AutomationSplitDecision | null;
  arms: AutomationSplitArm[];
};
export type AutomationSplitTestList = { object: "split_tests"; workflow_id: string; tests: AutomationSplitTest[] };
// A null member takes the server's default (72 hours, branch 0) or no minimum.
export type AutomationSplitTestInput = {
  goal: AutomationSplitGoal;
  goal_id?: string | null;
  decide_after_hours?: number | null;
  min_per_branch?: number | null;
  fallback_branch?: number | null;
};
export type AutomationSplitDecisionInput = { branch: number };

export const splitNodeID = /^[a-z][a-z0-9_]{0,31}$/;
export const conversionGoalID = /^cgl_[0-9a-f]{32}$/;
const count = (value: unknown) => bounded(value, 0, Number.MAX_SAFE_INTEGER);
const ratio = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
const finiteOrNull = (value: unknown) => value === null || (typeof value === "number" && Number.isFinite(value));
const branch = (value: unknown) => bounded(value, 0, 3);
const stepKind = oneOf([
  "condition", "wait", "send", "stop", "split", "wait_event", "update_profile", "webhook", "unknown",
] as const);
export const splitGoal = oneOf(["workflow_goal", "conversion"] as const);
const id = (value: unknown) => typeof value === "string" && workflowID.test(value);

function step(value: unknown): AutomationFunnelStep {
  const row = exact(value, ["node_id", "kind", "reached"]);
  refuse(typeof row.node_id === "string" && row.node_id.length >= 1 && row.node_id.length <= 32);
  refuse(stepKind(row.kind) && count(row.reached));
  return row as unknown as AutomationFunnelStep;
}
function funnelVersion(value: unknown): AutomationFunnelVersion {
  const row = exact(value, ["version", "entered", "completed", "goal_reached", "steps"]);
  refuse(bounded(row.version, 1, Number.MAX_SAFE_INTEGER) && count(row.entered) && count(row.completed));
  refuse(count(row.goal_reached) && Array.isArray(row.steps));
  return { ...(row as unknown as AutomationFunnelVersion), steps: (row.steps as unknown[]).map(step) };
}
export function workflowFunnel(value: unknown, workflowId: string): AutomationWorkflowFunnel {
  const row = exact(value, ["object", "workflow_id", "days", "from", "to", "versions"]);
  refuse(row.object === "workflow_funnel" && row.workflow_id === workflowId && bounded(row.days, 1, 90));
  refuse(instant(row.from) && instant(row.to) && Array.isArray(row.versions));
  return { ...(row as unknown as AutomationWorkflowFunnel), versions: (row.versions as unknown[]).map(funnelVersion) };
}

function arm(value: unknown): AutomationSplitArm {
  const row = exact(value, ["branch", "entered", "reached", "rate"]);
  refuse(branch(row.branch) && count(row.entered) && count(row.reached) && ratio(row.rate));
  return row as unknown as AutomationSplitArm;
}
function arms(value: unknown): AutomationSplitArm[] {
  refuse(Array.isArray(value) && value.length <= 4);
  return value.map(arm);
}
const decisionFields = [
  "kind", "decided_at", "decided_by", "rollout_branch", "winner", "reason", "test", "alpha",
  "degrees_of_freedom", "statistic", "p_value", "significant", "arms",
];
function decision(value: unknown): AutomationSplitDecision | null {
  if (value === null) return null;
  const row = exact(value, decisionFields);
  refuse((row.kind === "auto" || row.kind === "manual") && instant(row.decided_at));
  refuse(typeof row.decided_by === "string" && row.decided_by.length >= 1 && row.decided_by.length <= 128);
  refuse(branch(row.rollout_branch) && (row.winner === null || branch(row.winner)));
  refuse(typeof row.reason === "string" && row.reason.length <= 64 && row.test === "pearson_chi_square");
  refuse(typeof row.alpha === "number" && Number.isFinite(row.alpha));
  refuse(row.degrees_of_freedom === null || Number.isSafeInteger(row.degrees_of_freedom));
  refuse(finiteOrNull(row.statistic) && (row.p_value === null || ratio(row.p_value)));
  refuse(row.significant === null || typeof row.significant === "boolean");
  return { ...(row as unknown as AutomationSplitDecision), arms: arms(row.arms) };
}
const testFields = [
  "object", "workflow_id", "version", "node_id", "goal", "goal_id", "branches", "decide_after_hours",
  "min_per_branch", "fallback_branch", "started_at", "decide_at", "phase", "decision", "arms",
];
export function splitTest(value: unknown): AutomationSplitTest {
  const row = exact(value, testFields);
  refuse(row.object === "split_test" && id(row.workflow_id) && bounded(row.version, 1, 10000));
  refuse(typeof row.node_id === "string" && splitNodeID.test(row.node_id) && splitGoal(row.goal));
  refuse(row.goal_id === null || (typeof row.goal_id === "string" && conversionGoalID.test(row.goal_id)));
  refuse(bounded(row.branches, 2, 4) && bounded(row.decide_after_hours, 1, 720));
  refuse(row.min_per_branch === null || bounded(row.min_per_branch, 1, 1000000));
  refuse(branch(row.fallback_branch) && instant(row.started_at) && instant(row.decide_at));
  refuse(row.phase === "testing" || row.phase === "decided");
  return { ...(row as unknown as AutomationSplitTest), decision: decision(row.decision), arms: arms(row.arms) };
}
export function splitTestList(value: unknown, workflowId: string): AutomationSplitTestList {
  const row = exact(value, ["object", "workflow_id", "tests"]);
  refuse(row.object === "split_tests" && row.workflow_id === workflowId);
  refuse(Array.isArray(row.tests) && row.tests.length <= 50);
  return { object: "split_tests", workflow_id: workflowId, tests: (row.tests as unknown[]).map(splitTest) };
}
