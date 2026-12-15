import { MsgmcpError } from "./errors.js";
import { exact, version } from "./member-projections.js";
import { instant, instantOrNull } from "./member-crm-shape.js";
import { nodeID, workflowID } from "./member-automation-flows-shape.js";
import type {
  AutomationActivationPage,
  AutomationActivationRequest,
  AutomationFlowPreview,
  AutomationFlowPreviewChecks,
  AutomationFlowPreviewStep,
} from "./member-automation-flows-plus-types.js";

// Head 119's AFL13 dry run and AFL14-AFL16 activation requests, projected onto their declared
// members (contract.md §3b). An answer outside them is a protocol failure, never a repaired value.
function refuse(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}
const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
const digest = (value: unknown) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const code = (value: unknown) => typeof value === "string" && /^[a-z][a-z0-9_.]{0,63}$/.test(value);
const visible = (value: unknown) => typeof value === "string" && /^[!-~]{1,128}$/.test(value);
const visibleOrNull = (value: unknown) => value === null || visible(value);
const profileID = /^prf_[0-9a-f]{32}$/;
export const requestID = /^aar_[0-9a-f]{32}$/;
export const requestStates = ["PENDING", "APPROVED", "REJECTED", "EXPIRED", "SUPERSEDED"] as const;
const reasons = ["advertising", "audience", "webhook", "policy"];
const bases = ["segment", "event_30d", "date_30d", "schedule"];
const results =
  /^(condition_true|condition_false|branch_[0-3]|would_wait|would_send|would_skip|would_defer|would_update|would_call|would_stop|profile_not_found)$/;
const checkValues: Record<string, readonly string[]> = {
  consent: ["granted", "denied", "unknown", "not_required"],
  recipient: ["present", "missing"],
  frequency: ["off", "ok", "capped"],
  quiet_hours: ["off", "outside", "inside_defer", "inside_skip"],
};

function issue(value: unknown): AutomationFlowPreview["issues"][number] {
  const row = exact(value, ["path", "reason"], ["node_id", "field"]);
  refuse(typeof row.path === "string" && row.path.length <= 256 && code(row.reason));
  refuse(row.node_id === undefined || (typeof row.node_id === "string" && nodeID.test(row.node_id)));
  refuse(row.field === undefined || (typeof row.field === "string" && row.field.length <= 256));
  return row as AutomationFlowPreview["issues"][number];
}
function checks(value: unknown): AutomationFlowPreviewChecks {
  const row = exact(value, Object.keys(checkValues));
  for (const [key, allowed] of Object.entries(checkValues)) refuse(allowed.includes(row[key] as string));
  return row as AutomationFlowPreviewChecks;
}
function step(value: unknown): AutomationFlowPreviewStep {
  const row = exact(value, ["node_id", "kind", "result"], ["channel", "checks"]);
  // An unknown sample profile answers one step with an empty node id.
  refuse(row.node_id === "" || (typeof row.node_id === "string" && nodeID.test(row.node_id)));
  refuse(code(row.kind) && typeof row.result === "string" && results.test(row.result));
  refuse(row.channel === undefined || (typeof row.channel === "string" && /^[A-Z]{2,16}$/.test(row.channel)));
  const answer: AutomationFlowPreviewStep = { node_id: row.node_id, kind: row.kind as string, result: row.result };
  if (row.channel !== undefined) answer.channel = row.channel;
  if (row.checks !== undefined) answer.checks = checks(row.checks);
  return answer;
}
function sample(value: unknown): AutomationFlowPreview["samples"][number] {
  const row = exact(value, ["profile_id", "path"]);
  refuse(typeof row.profile_id === "string" && profileID.test(row.profile_id));
  refuse(Array.isArray(row.path) && row.path.length <= 20);
  return { profile_id: row.profile_id, path: row.path.map(step) };
}

export function preview(value: unknown): AutomationFlowPreview {
  const row = exact(value, ["draft_digest", "valid", "issues", "audience", "cost", "samples", "risk"]);
  refuse(digest(row.draft_digest) && typeof row.valid === "boolean");
  refuse(Array.isArray(row.issues) && row.issues.length <= 20);
  refuse(Array.isArray(row.samples) && row.samples.length <= 5);
  const audience = exact(row.audience, ["basis", "estimate", "frequency_capped", "no_recipient"]);
  refuse(bases.includes(audience.basis as string));
  refuse(count(audience.estimate) && count(audience.frequency_capped) && count(audience.no_recipient));
  const cost = exact(row.cost, ["per_run_max_krw", "daily_cap_krw"]);
  refuse(count(cost.per_run_max_krw) && count(cost.daily_cap_krw));
  const risk = exact(row.risk, ["advertising", "webhook", "audience_over_threshold"]);
  refuse(Object.values(risk).every((flag) => typeof flag === "boolean"));
  return {
    draft_digest: row.draft_digest as string,
    valid: row.valid,
    issues: row.issues.map(issue),
    audience: audience as AutomationFlowPreview["audience"],
    cost: cost as AutomationFlowPreview["cost"],
    samples: row.samples.map(sample),
    risk: risk as AutomationFlowPreview["risk"],
  };
}

const requestFields = [
  "id",
  "workflow_id",
  "workflow_name",
  "draft_digest",
  "reasons",
  "audience_estimate",
  "requested_by",
  "state",
  "note",
  "created_at",
  "expires_at",
  "decided_by",
  "decided_at",
  "published_version",
];
export function activationRequest(value: unknown): AutomationActivationRequest {
  const row = exact(value, requestFields);
  refuse(typeof row.id === "string" && requestID.test(row.id));
  refuse(typeof row.workflow_id === "string" && workflowID.test(row.workflow_id));
  refuse(typeof row.workflow_name === "string" && row.workflow_name.length <= 100 && digest(row.draft_digest));
  refuse(Array.isArray(row.reasons) && row.reasons.every((one) => reasons.includes(one as string)));
  refuse(row.audience_estimate === null || count(row.audience_estimate));
  const by = exact(row.requested_by, ["client_id", "client_name", "account_id"]);
  refuse(visible(by.client_id) && visible(by.account_id));
  refuse(by.client_name === null || (typeof by.client_name === "string" && by.client_name.length <= 200));
  refuse(requestStates.includes(row.state as AutomationActivationRequest["state"]));
  refuse(row.note === null || (typeof row.note === "string" && row.note.length <= 500));
  refuse(instant(row.created_at) && instant(row.expires_at) && instantOrNull(row.decided_at));
  refuse(visibleOrNull(row.decided_by) && (row.published_version === null || version(row.published_version)));
  return {
    ...(row as unknown as AutomationActivationRequest),
    reasons: [...(row.reasons as AutomationActivationRequest["reasons"])],
    requested_by: by as AutomationActivationRequest["requested_by"],
  };
}
export function activationPage(value: unknown): AutomationActivationPage {
  const row = exact(value, ["requests", "next_cursor"]);
  refuse(Array.isArray(row.requests) && row.requests.length <= 100);
  refuse(row.next_cursor === "" || (typeof row.next_cursor === "string" && requestID.test(row.next_cursor)));
  return { requests: row.requests.map(activationRequest), next_cursor: row.next_cursor as string };
}
