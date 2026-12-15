import type {
  AutomationGoal,
  AutomationPlusStats,
  AutomationPolicy,
  AutomationUpdateProfile,
  AutomationWaitEvent,
  AutomationWebhook,
} from "./member-automation-flows-plus-types.js";
export type * from "./member-automation-flows-plus-types.js";

// Head 109's automation flow shapes (contracts/v1/automation-flow.schema.json). The definition
// is the server's own graph: this client restates its outline so a caller is typed, and leaves
// the graph rules (no cycle, every node reachable, at most three sends on a path) to publish.

export type AutomationWorkflowState = "DRAFT" | "ACTIVE" | "PAUSED" | "ARCHIVED";
export type AutomationRunState =
  | "received"
  | "waiting"
  | "running"
  | "completed"
  | "failed"
  | "unknown"
  | "cancelled";
// accepted means accepted for delivery, never delivered.
export type AutomationStepState =
  | "running"
  | "completed"
  | "accepted"
  | "failed"
  | "unknown"
  | "cancelled";
export type AutomationTriggerSource =
  | "server"
  | "commerce"
  | "browser"
  | "ios"
  | "android"
  | "form"
  | "date_attribute"
  | "segment_entry"
  | "schedule"
  | "attribute_change";
// wait_event, update_profile and webhook are head 119's.
export type AutomationNodeKind =
  | "condition"
  | "wait"
  | "send"
  | "stop"
  | "split"
  | "wait_event"
  | "update_profile"
  | "webhook";
export type AutomationChannel = "ALIMTALK" | "BRAND" | "RCS" | "SMS" | "EMAIL" | "PUSH";
export type AutomationScalar = string | number | boolean;
export type AutomationOp = "eq" | "neq" | "in" | "gt" | "gte" | "lt" | "lte" | "exists";

export type AutomationPredicate = { op: AutomationOp; value?: AutomationScalar | AutomationScalar[] };
export type AutomationFilter = AutomationPredicate & { field: string };
export type AutomationTriggerKind =
  | "event"
  | "date_attribute"
  | "segment_entry"
  | "segment_exit"
  | "schedule"
  | "attribute_change";
// Exactly the members of the kind: event takes event_name and optional where; each other kind
// takes its own sub-object. allow_client_sources (event and attribute_change) lets browser and
// app sources start runs, and the workflow then takes variables only from profile attributes;
// allow_form_sources does the same for web form submissions.
export type AutomationTrigger = {
  kind: AutomationTriggerKind;
  event_name?: string;
  where?: AutomationFilter[];
  allow_client_sources?: boolean;
  allow_form_sources?: boolean;
  // at is HH:MM on the Korean clock.
  date_attribute?: { key: string; recurrence: "annual" | "once"; offset_days?: number; at: string };
  segment_entry?: { segment_id: string; interval_minutes: number };
  // Head 119: one run per profile that left the segment since the previous evaluation.
  segment_exit?: { segment_id: string; interval_minutes: number };
  schedule?: {
    segment_id: string;
    cadence: "daily" | "weekly";
    weekdays?: number[];
    at: string;
    max_audience: number;
  };
  attribute_change?: { key: string; from?: AutomationPredicate; to?: AutomationPredicate };
};
export type AutomationCondition = AutomationFilter & { then?: string; else?: string };
// Exactly one of field (event.name, properties.* or profile.attributes.*) and literal.
export type AutomationVariable = { field?: string; literal?: string };
// A phone channel sends to the profile's contact, EMAIL to its primary address (sender_id is the
// From address) and PUSH to its subscribed devices (sender_id is the push app id).
export type AutomationSend = {
  channel: AutomationChannel;
  sender_id: string;
  recipient: "profile_contact" | "profile_email" | "profile_devices";
  template_id?: string;
  template_version?: number;
  classification?: "TRANSACTIONAL" | "ADVERTISEMENT";
  title?: string;
  body?: string;
  brand_id?: string;
  messagebase_id?: string;
  product_code?: string;
  targeting?: "I" | "M" | "N";
  consent_reference?: string;
  variables?: Record<string, AutomationVariable>;
  // An RCS node's SMS/LMS substitute, an EMAIL node's display name and Reply-To, and a PUSH
  // node's content; their inner rules are proved by the server at publish.
  fallback?: Record<string, unknown>;
  from_name?: string;
  reply_to?: string;
  push?: Record<string, unknown>;
};
export type AutomationNode = {
  id: string;
  kind: AutomationNodeKind;
  next?: string;
  condition?: AutomationCondition;
  wait?: { duration_seconds: number };
  send?: AutomationSend;
  // A/B split: 2 to 4 branches whose percents sum to 100.
  split?: { branches: { percent: number; next?: string }[] };
  wait_event?: AutomationWaitEvent;
  update_profile?: AutomationUpdateProfile;
  webhook?: AutomationWebhook;
};
export type AutomationDefinition = {
  trigger: AutomationTrigger;
  start: string;
  nodes: AutomationNode[];
  goal?: AutomationGoal;
  policy?: AutomationPolicy;
};
// The lenient draft: the server stores any draft that decodes and proves it only at publish.
export type AutomationDraftDefinition = {
  trigger?: Record<string, unknown>;
  start?: string;
  nodes?: Record<string, unknown>[];
  goal?: Record<string, unknown>;
  policy?: Record<string, unknown>;
};

export type AutomationSplitBranchCount = { version: number; node_id: string; branch: number; runs: number };
// Today's figures on the Korean calendar; trigger is present for scheduled triggers only, and the
// head-119 members only where head 119 is installed.
export type AutomationWorkflowStats = AutomationPlusStats & {
  kst_day: string;
  sends_today: number;
  spent_minor_today: number;
  runs_refused_today: number;
  split_branches: AutomationSplitBranchCount[];
  trigger?: {
    next_due_at: string;
    last_evaluated_at: string | null;
    last_error_code: "segment_unavailable" | "audience_too_large" | "occurrence_missed" | "evaluation_failed" | null;
    evaluations: number;
  };
};
export type AutomationWorkflow = {
  id: string;
  name: string;
  state: AutomationWorkflowState;
  draft_definition: AutomationDraftDefinition;
  row_version: number;
  live_version: number | null;
  // KRW minor units at billing's scale 2: 100 = 1 KRW.
  daily_cost_cap_minor: number;
  daily_send_cap: number;
  per_subject_runs_24h: number;
  created_at: string;
  updated_at: string;
  paused_at: string | null;
  // Answered by the single-workflow read only.
  stats?: AutomationWorkflowStats;
};
export type AutomationWorkflowList = { workflows: AutomationWorkflow[]; next_cursor?: string };
export type AutomationWorkflowQuery = { cursor?: string; limit?: number };
// Absent caps take the defaults (5,000,000 minor = 50,000 KRW and 1,000 sends); a cap can be
// raised or lowered on a patch but never removed. An absent patch member is unchanged.
export type AutomationWorkflowCreateInput = {
  name: string;
  draft_definition: AutomationDraftDefinition;
  daily_cost_cap_minor?: number;
  daily_send_cap?: number;
  per_subject_runs_24h?: number;
};
export type AutomationWorkflowPatchInput = Partial<AutomationWorkflowCreateInput> & {
  expected_row_version: number;
};
export type AutomationTransitionInput = { expected_row_version: number };

export type AutomationPin = {
  template_version?: number;
  advertising: boolean;
  variables?: string[];
};
export type AutomationVersion = {
  workflow_id: string;
  version: number;
  definition: AutomationDefinition;
  digest: string;
  pins: Record<string, AutomationPin>;
  publisher_account_id: string;
  published_at: string;
};

// A VIEWER reads message_id and idempotency_key as null.
export type AutomationStep = {
  ordinal: number;
  node_id: string;
  kind: AutomationNodeKind;
  state: AutomationStepState;
  outcome: "then" | "else" | "branch_0" | "branch_1" | "branch_2" | "branch_3" | "event" | "timeout" | null;
  reason_code: string | null;
  channel: AutomationChannel | null;
  message_id: string | null;
  idempotency_key: string | null;
  quoted_cost_minor: number | null;
  // An RCS step's provider attempt made after commit; null for every other step.
  delivery: "pending" | "sent" | "refused" | "unknown" | "expired" | null;
  attempts: number;
  next_attempt_at: string | null;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
};
// A VIEWER reads event_id as null and a masked profile_id (prf_****xxxx).
export type AutomationRun = {
  id: string;
  workflow_id: string;
  version: number;
  trigger_source: AutomationTriggerSource;
  state: AutomationRunState;
  reason_code: string | null;
  cursor_node: string | null;
  executed_nodes: number;
  sends: number;
  next_due_at: string | null;
  event_id: string | null;
  profile_id: string;
  created_at: string;
  updated_at: string;
  terminal_at: string | null;
  steps?: AutomationStep[];
};
export type AutomationRunQuery = {
  workflow_id?: string;
  state?: AutomationRunState;
  cursor?: string;
  limit?: number;
};
export type AutomationRunPage = { runs: AutomationRun[]; next_cursor?: string };
