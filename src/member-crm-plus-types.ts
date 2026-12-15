// Head 119's CRM plus member shapes (contract.md §3 and §3b): profile tags (CRM52-CRM55), the
// workspace frequency policy (CRM64/CRM65), a profile's touches (CRM70), conversion goals
// (CRM66-CRM69) and the remote MCP agents' guardrails (CRM71/CRM72).
import type { CrmTagColor } from "./member-crm-types.js";

export type CrmProfileTagSource = "console" | "automation" | "import" | "mcp" | "api";
// A tag only on the profile's linked contact carries no source and via_contact true.
export type CrmProfileTag = {
  tag_id: string;
  name: string;
  color: CrmTagColor;
  source?: CrmProfileTagSource;
  created_at: string;
  via_contact?: boolean;
};
export type CrmProfileTagList = { tags: CrmProfileTag[] };
// The crm_profile_tags row of the canonical profile (an alias resolves to it).
export type CrmProfileTagLink = {
  profile_id: string;
  tag_id: string;
  state: "ACTIVE" | "REMOVED";
  source: CrmProfileTagSource;
  created_by_account_id?: string;
  version: number;
  created_at: string;
  updated_at: string;
};
export type CrmTagProfilesInput = { action: "add" | "remove"; profile_ids: string[] };
// applied changed a profile, unchanged was already in the asked state (or a second id of one
// canonical profile), not_found names the absent, foreign or erasing ids.
export type CrmTagProfilesResult = { applied: number; unchanged: number; not_found: string[] };

export type CrmTouchChannel = "sms" | "lms" | "mms" | "alimtalk" | "brand" | "rcs" | "email" | "push";
export type CrmFrequencyWindow = "day" | "week" | "rolling_hours";
// channels is ["all"] alone or a subset of the touch channels; alimtalk is accepted but never counts.
export type CrmFrequencyRule = {
  channels: ("all" | CrmTouchChannel)[];
  max: number;
  window: CrmFrequencyWindow;
  hours?: number;
};
export type CrmFrequencyCounters = {
  day: string;
  advertising_touches: Record<string, number>;
  capped: { automation: number; push_broadcast: number; email_broadcast: number };
};
// A workspace without a policy reads disabled, no rules, at version 0.
export type CrmFrequencyPolicy = {
  enabled: boolean;
  rules: CrmFrequencyRule[];
  apply_to_api: boolean;
  version: number;
  counters?: CrmFrequencyCounters;
};
// version is the one read; 0 saves the first policy.
export type CrmFrequencyPolicyInput = {
  enabled: boolean;
  rules: CrmFrequencyRule[];
  apply_to_api: boolean;
  version: number;
};

export type CrmTouchSourceKind =
  | "API"
  | "CONSOLE"
  | "MCP"
  | "RESERVATION"
  | "ALIMTALK_GROUP"
  | "BRAND_GROUP"
  | "RCS_GROUP"
  | "EMAIL_BROADCAST"
  | "PUSH_BROADCAST"
  | "AUTOMATION"
  | "PUSH_FALLBACK";
export type CrmTouch = {
  touched_at: string;
  channel: CrmTouchChannel;
  advertisement: boolean;
  source_kind: CrmTouchSourceKind;
  source_id: string | null;
  workflow_id: string | null;
  message_id: string | null;
};
export type CrmFrequencyStanding = {
  capped: boolean;
  rules: { index: number; count: number; max: number; window: CrmFrequencyWindow; resets_at: string | null }[];
};
// next_cursor is "" on the last page; frequency is present while the policy is enabled.
export type CrmTouchPage = { touches: CrmTouch[]; next_cursor: string; frequency?: CrmFrequencyStanding };
export type CrmTouchQuery = { limit?: number; cursor?: string; channel?: CrmTouchChannel };

export type CrmGoalSources = "crm" | "all";
export type CrmConversionGoal = {
  id: string;
  event_name: string;
  name_id: number;
  window_days: number;
  revenue_property: string;
  currency_property: string;
  sources: CrmGoalSources;
  state: "ACTIVE" | "ARCHIVED";
  version: number;
  created_at: string;
  updated_at: string;
};
export type CrmConversionGoalList = { goals: CrmConversionGoal[] };
export type CrmConversionGoalCreateInput = {
  event_name: string;
  window_days?: number;
  revenue_property?: string;
  currency_property?: string;
  sources?: CrmGoalSources;
};
// A patch names the version it read and changes at least one member.
export type CrmConversionGoalPatchInput = Partial<CrmConversionGoalCreateInput> & {
  state?: "ACTIVE" | "ARCHIVED";
  version: number;
};

// The remote MCP agents' guardrails; a workspace without settings reads the defaults at version 0.
export type CrmAgentSettings = {
  activation_requires_approval: "risky" | "always";
  approval_audience_threshold: number;
  daily_activation_cap: number;
  daily_profile_write_cap: number;
  daily_definition_write_cap: number;
  version: number;
};
// Every member is required; version is the one read (0 saves the first row).
export type CrmAgentSettingsInput = CrmAgentSettings;
