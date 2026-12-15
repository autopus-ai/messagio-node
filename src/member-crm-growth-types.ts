// Head 108's growth rows (CRM37-CRM50 of contracts/v1/crm-growth.schema.json): engagement
// scoring rules, settings and the per-profile preview, web forms and their submissions, and the
// campaign performance dashboard.
import type { CrmGrowthStyle } from "./generated/types.js";

export type CrmScoreScalar = string | number | boolean;
export type CrmScoreCondition = {
  prop?: string;
  op?: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "exists";
  value?: CrmScoreScalar;
};
export type CrmScoreRule = {
  id: string;
  kind: "EVENT" | "ATTRIBUTE";
  name_id: number | null;
  attribute_key: string | null;
  condition: CrmScoreCondition;
  points: number;
  state: "ACTIVE" | "ARCHIVED";
  version: number;
  created_at: string;
  updated_at: string;
};
export type CrmScoreRuleList = { rules: CrmScoreRule[] };
export type CrmScoreRuleCreateInput = {
  kind: "EVENT" | "ATTRIBUTE";
  name_id?: number;
  attribute_key?: string;
  condition?: CrmScoreCondition;
  points: number;
};
export type CrmScoreRulePatchInput = {
  expected_version: number;
  condition?: CrmScoreCondition;
  points?: number;
  state?: "ACTIVE" | "ARCHIVED";
};
export type CrmScoreSettingsValues = { decay_points: number; decay_days: number; floor: number; ceiling: number };
export type CrmScoreSettings = CrmScoreSettingsValues & { version: number };
export type CrmScoreSettingsPatchInput = Partial<CrmScoreSettingsValues> & { expected_version: number };
export type CrmScorePreview = {
  profile_id: string;
  score: number;
  score_updated_at: string | null;
  recomputed: number;
  events_considered: number;
  truncated: boolean;
  settings: CrmScoreSettingsValues;
  rules: { rule_id: string; kind: "EVENT" | "ATTRIBUTE"; matches: number; points: number }[];
};

export type CrmFormFieldType = "text" | "email" | "phone" | "number" | "date" | "select" | "checkbox";
export type CrmFormField = {
  key: string;
  label: string;
  type: CrmFormFieldType;
  // The condition names an earlier select option or checkbox ("true" or "false").
  page_break?: boolean;
  show_if?: { key: string; value: string };
  banner_before?: { url: string; alt: string };
  required?: boolean;
  options?: string[];
  // A form can never name an external id: anyone may fill it. "email" maps an email field to the
  // profile's email address: at most one per form, no attribute, never personal.
  maps_to: "phone" | "email" | "attribute" | "none";
  attribute?: string;
  personal?: boolean;
};
// "marketing" is the phone channel's marketing consent and "email_marketing" the email channel's;
// a form holds at most one of each.
export type CrmConsentPurpose = "marketing" | "email_marketing" | "analytics" | "terms" | "privacy";
export type CrmFormConsent = { key: string; purpose: CrmConsentPurpose; text: string; topic_ids?: string[]; version: number; required: boolean };
export type CrmFormConsentInput = Omit<CrmFormConsent, "version" | "required"> & { required?: boolean };
export type CrmFormState = "ACTIVE" | "PAUSED" | "ARCHIVED";
// A form's or on-site message's look (head 178 for forms). Colors are six-digit hex; radius 0-24 px.
export type CrmStyle = {
  accent?: string;
  accent_text?: string;
  background?: string;
  text?: string;
  radius?: number;
  button?: "filled" | "outline";
  logo_url?: string;
};
// Mirror the generated wire style while keeping member inputs mutable.
export type CrmFormStyle = { -readonly [Key in keyof CrmGrowthStyle]: CrmGrowthStyle[Key] };
export type CrmForm = {
  id: string;
  public_id: string;
  name: string;
  fields: CrmFormField[];
  consents: CrmFormConsent[];
  allowed_origins: string[];
  turnstile_required: boolean;
  // Present from head 178 when the form has a look.
  style?: CrmFormStyle;
  state: CrmFormState;
  submit_path: string;
  version: number;
  created_at: string;
  updated_at: string;
};
// form_style is present (true) when the deployment's form style (head 178) is on.
export type CrmFormList = { forms: CrmForm[]; email_capture: boolean; form_style?: boolean };
export type CrmFormCreateInput = {
  name: string;
  fields: CrmFormField[];
  consents?: CrmFormConsentInput[];
  allowed_origins?: string[];
  turnstile_required?: boolean;
  // Head 178: the form's whole look; {} clears it.
  style?: CrmFormStyle;
};
export type CrmFormPatchInput = Partial<CrmFormCreateInput> & { expected_version: number; state?: CrmFormState };
export type CrmConsentEvidence = { key: string; purpose: CrmConsentPurpose; version: number; text: string; checked: boolean };
export type CrmFormSubmission = {
  id: string;
  form_version: number;
  state: "RECEIVED" | "LINKED" | "REJECTED";
  reason_code: string | null;
  profile_id: string | null;
  contact_id: string | null;
  // A number that already belonged to a contact (existing_contact_match): linked to nothing until
  // an OWNER or ADMIN links or dismisses it (CRM51).
  match_contact_id: string | null;
  match_state: CrmFormMatchState;
  // Another profile already holds the submitted email address: linked to nothing until an OWNER or
  // ADMIN links or dismisses it (CRM51 with target "email"). Profiles are never merged.
  email_match_profile_id: string | null;
  email_match_state: CrmFormMatchState;
  values: Record<string, CrmScoreScalar>;
  masked: boolean;
  consents: CrmConsentEvidence[];
  // The marketing box (phone channel) was checked: evidence only, granted by the double opt-in
  // confirmation.
  marketing_requested: boolean;
  confirmation: CrmFormConfirmation | null;
  // The email_marketing box was checked: evidence only. The confirmation email's link verifies the
  // address and grants its email marketing consent.
  email_marketing_requested: boolean;
  email_confirmation: CrmFormConfirmation | null;
  origin: string | null;
  client_address: string | null;
  submitted_at: string;
};
export type CrmFormMatchState = "NONE" | "PENDING" | "LINKED" | "DISMISSED";
export type CrmFormConfirmation = {
  state: "PENDING" | "SENT" | "EXPIRED" | "CONFIRMED";
  // no_default_sender is the phone path's and no_sending_domain the email path's; suppressed is an
  // address that unsubscribed before, which gets no confirmation email.
  reason_code: "no_default_sender" | "throttled" | "send_unavailable" | "no_sending_domain" | "suppressed" |
    "challenge_unconfigured" | "hourly_cap" | null;
  expires_at: string;
  confirmed_at: string | null;
};
// target names the pending match decided: "contact" (the default) the phone's, "email" the email match.
export type CrmFormSubmissionReview = { resolution: "LINK" | "DISMISS"; target?: "contact" | "email" };
export type CrmFormSubmissionPage = { submissions: CrmFormSubmission[]; next_cursor: string | null };
export type CrmFormSubmissionQuery = { cursor?: string };

// RCS_GROUP, EMAIL_BROADCAST and PUSH_BROADCAST are head 119 (CRM plus).
export type CrmCampaignKind = "RESERVATION" | "ALIMTALK_GROUP" | "BRAND_GROUP" | "AUTOMATION" | "RCS_GROUP" |
  "EMAIL_BROADCAST" | "PUSH_BROADCAST";
export type CrmCampaignQuery = {
  kind?: CrmCampaignKind;
  from?: string;
  to?: string;
  conversion_name_id?: number;
  // Head 119: the stored conversions of a conversion goal (cgl_…), never with conversion_name_id.
  goal_id?: string;
  window_days?: number;
  limit?: number;
};
export type CrmCampaign = {
  kind: CrmCampaignKind;
  source_id: string;
  workflow_version: number | null;
  node_id: string | null;
  dispatch_kind: "SCHEDULED" | "IMMEDIATE" | null;
  channel: string | null;
  created_at: string;
  sent: number;
  accepted: number;
  delivered: number;
  failed: number;
  clicks: number;
  unique_clicks: number;
  // Email and push sends where the channel measures them.
  opened?: number;
  clicked?: number;
  conversions: number | null;
  // goal_id only (head 119). conversion_rate is a fraction per sent ordinal.
  converters?: number;
  revenue_krw?: number;
  revenue_per_send_krw?: number;
  conversion_rate?: number;
  other_currency_conversions?: number;
};
export type CrmCampaignChannelSummary = { channel: string; sends: number; conversions: number; revenue_krw: number };
export type CrmCampaignSummary = {
  by_channel: CrmCampaignChannelSummary[];
  goal_events: number;
  attributed: number;
  unattributed: number;
};
export type CrmCampaignReport = {
  campaigns: CrmCampaign[];
  from: string;
  to: string;
  conversion_name_id: number | null;
  // Head 119; absent from older servers.
  goal_id?: string | null;
  window_days: number;
  attribution: "last_touch";
  summary?: CrmCampaignSummary;
};
