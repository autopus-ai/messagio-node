// Head 119's automation shapes (contract.md §1, §3 and §3b): the new node kinds, the goal and
// policy members of a definition, the head-119 stats, the dry run (AFL13) and the console queue of
// agent activation requests (AFL14-AFL16).
import type { AutomationFilter, AutomationVariable } from "./member-automation-flows-types.js";

// Park the run until the event arrives (continue at on_event) or the timeout passes (on_timeout);
// an absent successor ends the run there.
export type AutomationWaitEvent = {
  event_name: string;
  where?: AutomationFilter[];
  timeout_seconds: number;
  on_event?: string;
  on_timeout?: string;
};
// At least one member is set; tags_add and tags_remove are disjoint tag ids, ten at most each.
export type AutomationUpdateProfile = {
  tags_add?: string[];
  tags_remove?: string[];
  attributes?: Record<string, AutomationVariable>;
};
// One automation.webhook event to the named endpoint; the run never branches on delivery.
export type AutomationWebhook = {
  endpoint_id: string;
  body?: Record<string, AutomationVariable>;
  include?: ("profile_id" | "external_id" | "event")[];
};
export type AutomationGoal = { event_name: string; where?: AutomationFilter[]; window_days?: number };
// quiet_hours start and end are HH:MM on the Korean clock.
export type AutomationPolicy = {
  entry?: { mode: "always" | "once" | "once_per_period"; period_days?: number };
  quiet_hours?: { start: string; end: string; action?: "defer" | "skip" };
  frequency_cap?: { max: number; window: "day" | "week" | "rolling_hours"; hours?: number };
  on_capped?: "skip" | "defer";
};

// The head-119 workflow figures over the runs of the last 30 days and today's suppressed entries.
export type AutomationPlusStats = {
  entered_30d?: number;
  suppressed_today?: number;
  goal_reached_30d?: number;
  conversion_rate_30d?: number;
  goal_revenue_krw_30d?: number;
  capped_30d?: number;
  quiet_deferred_30d?: number;
  quiet_skipped_30d?: number;
  webhook_failed_30d?: number;
};

// AFL13's body: the draft (default) or the live version, and up to five sample profiles.
export type AutomationFlowPreviewInput = { source?: "draft" | "live"; sample_profile_ids?: string[] };
export type AutomationFlowPreviewIssue = { node_id?: string; path: string; reason: string; field?: string };
export type AutomationFlowPreviewChecks = {
  consent: "granted" | "denied" | "unknown" | "not_required";
  recipient: "present" | "missing";
  frequency: "off" | "ok" | "capped";
  quiet_hours: "off" | "outside" | "inside_defer" | "inside_skip";
};
export type AutomationFlowPreviewStep = {
  node_id: string;
  kind: string;
  result: string;
  channel?: string;
  checks?: AutomationFlowPreviewChecks;
};
// A dry run: nothing is sent, written or held. valid false answers one issue, zero audience and
// no samples. The member answer never carries the remote MCP's preview_id.
export type AutomationFlowPreview = {
  draft_digest: string;
  valid: boolean;
  issues: AutomationFlowPreviewIssue[];
  audience: {
    basis: "segment" | "event_30d" | "date_30d" | "schedule";
    estimate: number;
    frequency_capped: number;
    no_recipient: number;
  };
  cost: { per_run_max_krw: number; daily_cap_krw: number };
  samples: { profile_id: string; path: AutomationFlowPreviewStep[] }[];
  risk: { advertising: boolean; webhook: boolean; audience_over_threshold: boolean };
};

export type AutomationActivationState = "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "SUPERSEDED";
export type AutomationActivationReason = "advertising" | "audience" | "webhook" | "policy";
// An agent's request to activate a workflow draft, queued by the remote MCP for a person.
export type AutomationActivationRequest = {
  id: string;
  workflow_id: string;
  workflow_name: string;
  draft_digest: string;
  reasons: AutomationActivationReason[];
  audience_estimate: number | null;
  requested_by: { client_id: string; client_name: string | null; account_id: string };
  state: AutomationActivationState;
  note: string | null;
  created_at: string;
  expires_at: string;
  decided_by: string | null;
  decided_at: string | null;
  published_version: number | null;
};
// next_cursor is "" on the last page.
export type AutomationActivationPage = { requests: AutomationActivationRequest[]; next_cursor: string };
export type AutomationActivationQuery = {
  state?: AutomationActivationState;
  workflow_id?: string;
  cursor?: string;
  limit?: number;
};
