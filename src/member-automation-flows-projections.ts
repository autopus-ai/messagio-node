import { MsgmcpError } from "./errors.js";
import { exact, instant, version } from "./member-projections.js";
import { copy, isDefinition, isDraft, nodeID, runID, workflowID } from "./member-automation-flows-shape.js";
import { stats } from "./member-automation-flows-stats.js";
import type {
  AutomationPin,
  AutomationRun,
  AutomationRunPage,
  AutomationStep,
  AutomationVersion,
  AutomationWorkflow,
  AutomationWorkflowList,
} from "./member-automation-flows-types.js";

// A response this client cannot fully describe is a protocol failure, never a repaired value.
function refuse(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}

export const runStates = ["received", "waiting", "running", "completed", "failed", "unknown", "cancelled"] as const;
const stepStates = ["running", "completed", "accepted", "failed", "unknown", "cancelled"];
const kinds = ["condition", "wait", "send", "stop", "split", "wait_event", "update_profile", "webhook"];
const outcomes = ["then", "else", "branch_0", "branch_1", "branch_2", "branch_3", "event", "timeout"];
const deliveries = ["pending", "sent", "refused", "unknown", "expired"];
const sources = ["server", "commerce", "browser", "ios", "android", "form", "date_attribute", "segment_entry", "segment_exit", "schedule", "attribute_change"];
const channels = ["ALIMTALK", "BRAND", "RCS", "SMS", "EMAIL", "PUSH"];
const reason = /^[a-z_]{1,48}$/;
const visible = /^[!-~]{1,128}$/;
const profileID = /^prf_([0-9a-f]{32}|\*{4}[0-9a-f]{4})$/;
const bounded = (value: unknown, minimum: number, maximum: number) =>
  Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
const capOrNull = (value: unknown) => value === null || version(value);
const instantOrNull = (value: unknown) => value === null || instant(value);
const matchOrNull = (value: unknown, pattern: RegExp) =>
  value === null || (typeof value === "string" && pattern.test(value));

const workflowFields = [
  "id",
  "name",
  "state",
  "draft_definition",
  "row_version",
  "live_version",
  "daily_cost_cap_minor",
  "daily_send_cap",
  "per_subject_runs_24h",
  "created_at",
  "updated_at",
  "paused_at",
];

export function workflow(value: unknown): AutomationWorkflow {
  const row = exact(value, workflowFields, ["stats"]);
  refuse(typeof row.id === "string" && workflowID.test(row.id));
  refuse(typeof row.name === "string" && row.name.length >= 1 && row.name.length <= 100);
  refuse(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"].includes(row.state as string));
  refuse(isDraft(row.draft_definition));
  refuse(version(row.row_version) && capOrNull(row.live_version));
  // Both caps are always set; the cost cap is KRW minor units (100 = 1 KRW).
  refuse(bounded(row.daily_cost_cap_minor, 1, 100000000000) && bounded(row.daily_send_cap, 1, 1000000));
  refuse(bounded(row.per_subject_runs_24h, 1, 100));
  refuse(instant(row.created_at) && instant(row.updated_at) && instantOrNull(row.paused_at));
  const { stats: figures, ...rest } = row;
  const answer = copy(rest) as AutomationWorkflow;
  if (figures !== undefined) answer.stats = stats(figures);
  return answer;
}

export function workflowList(value: unknown): AutomationWorkflowList {
  const row = exact(value, ["workflows"], ["next_cursor"]);
  refuse(Array.isArray(row.workflows) && row.workflows.length <= 100);
  const list: AutomationWorkflowList = { workflows: row.workflows.map(workflow) };
  if (row.next_cursor !== undefined) {
    refuse(typeof row.next_cursor === "string" && workflowID.test(row.next_cursor));
    list.next_cursor = row.next_cursor;
  }
  return list;
}

function pin(value: unknown): AutomationPin {
  const row = exact(value, ["advertising"], ["template_version", "variables"]);
  refuse(typeof row.advertising === "boolean");
  refuse(row.template_version === undefined || version(row.template_version));
  refuse(
    row.variables === undefined ||
      (Array.isArray(row.variables) &&
        row.variables.every((name) => typeof name === "string" && /^[A-Za-z0-9_]{1,64}$/.test(name))),
  );
  return copy(row) as AutomationPin;
}

export function automationVersion(value: unknown): AutomationVersion {
  const row = exact(value, [
    "workflow_id",
    "version",
    "definition",
    "digest",
    "pins",
    "publisher_account_id",
    "published_at",
  ]);
  refuse(typeof row.workflow_id === "string" && workflowID.test(row.workflow_id));
  refuse(version(row.version) && isDefinition(row.definition));
  refuse(typeof row.digest === "string" && /^[0-9a-f]{64}$/.test(row.digest));
  refuse(row.pins && typeof row.pins === "object" && !Array.isArray(row.pins));
  const pins: Record<string, AutomationPin> = {};
  for (const [key, entry] of Object.entries(row.pins as Record<string, unknown>)) pins[key] = pin(entry);
  refuse(typeof row.publisher_account_id === "string" && visible.test(row.publisher_account_id));
  refuse(instant(row.published_at));
  return { ...(copy(row) as AutomationVersion), pins };
}

function step(value: unknown): AutomationStep {
  const row = exact(value, [
    "ordinal",
    "node_id",
    "kind",
    "state",
    "outcome",
    "reason_code",
    "channel",
    "message_id",
    "idempotency_key",
    "quoted_cost_minor",
    "delivery",
    "attempts",
    "next_attempt_at",
    "last_error_code",
    "created_at",
    "updated_at",
  ]);
  refuse(bounded(row.ordinal, 1, 20) && typeof row.node_id === "string" && nodeID.test(row.node_id));
  refuse(kinds.includes(row.kind as string) && stepStates.includes(row.state as string));
  refuse(row.outcome === null || outcomes.includes(row.outcome as string));
  refuse(row.delivery === null || deliveries.includes(row.delivery as string));
  refuse(matchOrNull(row.reason_code, reason) && matchOrNull(row.last_error_code, reason));
  refuse(row.channel === null || channels.includes(row.channel as string));
  refuse(matchOrNull(row.message_id, visible) && matchOrNull(row.idempotency_key, /^auto_[a-z2-7]{26}$/));
  refuse(row.quoted_cost_minor === null || bounded(row.quoted_cost_minor, 0, Number.MAX_SAFE_INTEGER));
  refuse(bounded(row.attempts, 0, 5) && instantOrNull(row.next_attempt_at));
  refuse(instant(row.created_at) && instant(row.updated_at));
  return { ...row } as AutomationStep;
}

export function run(value: unknown): AutomationRun {
  const row = exact(
    value,
    [
      "id",
      "workflow_id",
      "trigger_source",
      "version",
      "state",
      "reason_code",
      "cursor_node",
      "executed_nodes",
      "sends",
      "next_due_at",
      "event_id",
      "profile_id",
      "created_at",
      "updated_at",
      "terminal_at",
    ],
    ["steps"],
  );
  refuse(typeof row.id === "string" && runID.test(row.id));
  refuse(typeof row.workflow_id === "string" && workflowID.test(row.workflow_id));
  refuse(version(row.version) && runStates.includes(row.state as AutomationRun["state"]));
  refuse(sources.includes(row.trigger_source as string));
  refuse(matchOrNull(row.reason_code, reason) && matchOrNull(row.cursor_node, nodeID));
  refuse(bounded(row.executed_nodes, 0, 20) && bounded(row.sends, 0, 3));
  refuse(instantOrNull(row.next_due_at) && (row.event_id === null || typeof row.event_id === "string"));
  refuse(typeof row.profile_id === "string" && profileID.test(row.profile_id));
  refuse(instant(row.created_at) && instant(row.updated_at) && instantOrNull(row.terminal_at));
  const answer = { ...row } as AutomationRun;
  if (row.steps !== undefined) {
    refuse(Array.isArray(row.steps) && row.steps.length <= 20);
    answer.steps = row.steps.map(step);
  }
  return answer;
}

export function runPage(value: unknown): AutomationRunPage {
  const row = exact(value, ["runs"], ["next_cursor"]);
  refuse(Array.isArray(row.runs) && row.runs.length <= 100);
  const page: AutomationRunPage = { runs: row.runs.map(run) };
  if (row.next_cursor !== undefined) {
    refuse(typeof row.next_cursor === "string" && runID.test(row.next_cursor));
    page.next_cursor = row.next_cursor;
  }
  return page;
}
