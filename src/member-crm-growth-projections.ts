import { exact } from "./member-projections.js";
import {
  attributeKey,
  bounded,
  instant,
  instantOrNull,
  listOf,
  named,
  oneOf,
  profileID,
  record,
  refuse,
  stamped,
  stringList,
  style,
} from "./member-crm-shape.js";
import type * as T from "./member-crm-growth-types.js";

export const ruleID = /^scr_[0-9a-f]{32}$/;
export const formID = /^frm_[0-9a-f]{32}$/;
export const publicFormID = /^pf_[0-9a-f]{32}$/;
export const submissionCursor = /^[A-Za-z0-9_-]{1,400}$/;
export const fieldTypes = ["text", "email", "phone", "number", "date", "select", "checkbox"] as const;
export const mappings = ["phone", "email", "attribute", "none"] as const;
export const purposes = ["marketing", "email_marketing", "analytics", "terms", "privacy"] as const;
export const campaignKinds = ["RESERVATION", "ALIMTALK_GROUP", "BRAND_GROUP", "AUTOMATION", "RCS_GROUP", "EMAIL_BROADCAST",
  "PUSH_BROADCAST"] as const;
export const goalID = /^cgl_[0-9a-f]{32}$/;
const scoreOps = oneOf(["eq", "neq", "gt", "gte", "lt", "lte", "exists"] as const);
const whole = (value: unknown, minimum = 0) => Number.isSafeInteger(value) && Number(value) >= minimum;
const integerOrNull = (value: unknown) => value === null || Number.isSafeInteger(value);
const textOrNull = (value: unknown) => value === null || typeof value === "string";
export const scalar = (value: unknown): value is T.CrmScoreScalar =>
  typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));

// A score condition: an optional property, an operator and a scalar (none for exists).
export function scoreCondition(value: unknown): value is T.CrmScoreCondition {
  if (!record(value)) return false;
  const keys = Object.keys(value);
  if (keys.some((key) => !["prop", "op", "value"].includes(key))) return false;
  if (keys.length === 0) return true;
  return (
    (value.prop === undefined || (typeof value.prop === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(value.prop))) &&
    scoreOps(value.op) &&
    (value.op === "exists" ? value.value === undefined : scalar(value.value))
  );
}
export const points = (value: unknown): value is number => bounded(value, -10000, 10000) && value !== 0;

export function scoreRule(value: unknown): T.CrmScoreRule {
  const row = exact(value, ["id", "kind", "name_id", "attribute_key", "condition", "points", "state", "version",
    "created_at", "updated_at"]);
  refuse(typeof row.id === "string" && ruleID.test(row.id));
  refuse(row.kind === "EVENT" ? bounded(row.name_id, 1, 500) && row.attribute_key === null
    : row.kind === "ATTRIBUTE" && row.name_id === null && typeof row.attribute_key === "string" && attributeKey.test(row.attribute_key));
  refuse(scoreCondition(row.condition) && points(row.points) && (row.state === "ACTIVE" || row.state === "ARCHIVED"));
  stamped(row, ["created_at", "updated_at"]);
  return row as unknown as T.CrmScoreRule;
}
export const scoreRuleList = (value: unknown): T.CrmScoreRuleList =>
  listOf(value, "rules", scoreRule) as unknown as T.CrmScoreRuleList;

function settingsValues(row: Record<string, unknown>): void {
  refuse(bounded(row.decay_points, 0, 100000) && bounded(row.decay_days, 1, 365));
  refuse(bounded(row.floor, -1000000, 1000000) && bounded(row.ceiling, -1000000, 1000000) && Number(row.floor) < Number(row.ceiling));
}
export function scoreSettings(value: unknown): T.CrmScoreSettings {
  const row = exact(value, ["decay_points", "decay_days", "floor", "ceiling", "version"]);
  settingsValues(row);
  refuse(whole(row.version));
  return row as unknown as T.CrmScoreSettings;
}
export function scorePreview(value: unknown): T.CrmScorePreview {
  const row = exact(value, ["profile_id", "score", "score_updated_at", "recomputed", "events_considered", "truncated",
    "settings", "rules"]);
  refuse(typeof row.profile_id === "string" && profileID.test(row.profile_id));
  refuse(Number.isSafeInteger(row.score) && Number.isSafeInteger(row.recomputed) && instantOrNull(row.score_updated_at));
  refuse(bounded(row.events_considered, 0, 5000) && typeof row.truncated === "boolean");
  row.settings = exact(row.settings, ["decay_points", "decay_days", "floor", "ceiling"]);
  settingsValues(row.settings as Record<string, unknown>);
  refuse(Array.isArray(row.rules));
  row.rules = (row.rules as unknown[]).map((rule) => {
    const entry = exact(rule, ["rule_id", "kind", "matches", "points"]);
    refuse(typeof entry.rule_id === "string" && ruleID.test(entry.rule_id) && (entry.kind === "EVENT" || entry.kind === "ATTRIBUTE"));
    refuse(whole(entry.matches) && Number.isSafeInteger(entry.points));
    return entry;
  });
  return row as unknown as T.CrmScorePreview;
}

export function formText(value: unknown, limit: number, multiline = false): boolean {
  return named(value, limit) && value.trim() === value &&
    !/\p{Cc}/u.test(multiline ? value.replaceAll("\n", "") : value);
}

function imageURL(value: unknown): boolean {
  if (typeof value !== "string" || new TextEncoder().encode(value).length > 512 ||
      !/^https:\/\/(?!\/)[^\s"'<>\\]+$/.test(value) || value.slice(8).split(/[/?#]/)[0].includes("@")) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

// The storage limit includes the spaces jsonb inserts after colons and commas.
function jsonbBytes(data: unknown): number {
  const spaces = (value: unknown): number => {
    if (!value || typeof value !== "object") return 0;
    const items: unknown[] = Object.values(value).filter((item) => item !== undefined);
    return Math.max(0, items.length * (Array.isArray(value) ? 1 : 2) - 1) +
      items.reduce<number>((sum, item) => sum + spaces(item), 0);
  };
  return new TextEncoder().encode(JSON.stringify(data)).length + spaces(data);
}

export function formStyle(value: unknown): boolean {
  if (!record(value)) return false;
  const { banner_url, banner_alt, thanks_title, thanks_message, ...look } = value;
  if (!style(look) || (look.logo_url !== undefined && !imageURL(look.logo_url)) ||
      (banner_url !== undefined && !imageURL(banner_url)) ||
      (banner_alt !== undefined && (banner_url === undefined || !formText(banner_alt, 100))) ||
      (thanks_title !== undefined && !formText(thanks_title, 64)) ||
      (thanks_message !== undefined && !formText(thanks_message, 300, true))) return false;
  return jsonbBytes(value) <= 1024;
}

function formField(value: unknown): value is T.CrmFormField {
  if (!record(value)) return false;
  const keys = Object.keys(value);
  const known = ["key", "label", "type", "required", "options", "maps_to", "attribute", "personal",
    "page_break", "show_if", "banner_before"];
  const { show_if, banner_before } = value;
  if (show_if !== undefined && (!record(show_if) || Object.keys(show_if).length !== 2 ||
      typeof show_if.key !== "string" || !attributeKey.test(show_if.key) || !formText(show_if.value, 64))) return false;
  if (banner_before !== undefined && (!record(banner_before) || Object.keys(banner_before).length !== 2 ||
      !imageURL(banner_before.url) || !formText(banner_before.alt, 100))) return false;
  if (value.page_break !== undefined && typeof value.page_break !== "boolean") return false;
  return (
    keys.every((key) => known.includes(key)) &&
    typeof value.key === "string" && attributeKey.test(value.key) && named(value.label) &&
    oneOf(fieldTypes)(value.type) && oneOf(mappings)(value.maps_to) &&
    // An email mapping is an email field with no attribute, never personal.
    (value.maps_to !== "email" || (value.type === "email" && value.attribute === undefined && value.personal !== true)) &&
    (value.required === undefined || typeof value.required === "boolean") &&
    (value.personal === undefined || typeof value.personal === "boolean") &&
    (value.options === undefined || (Array.isArray(value.options) && value.options.length <= 20 &&
      value.options.every((item) => named(item, 64)))) &&
    (value.attribute === undefined || (typeof value.attribute === "string" && attributeKey.test(value.attribute)))
  );
}
export function formFields(value: unknown): boolean {
  if (!Array.isArray(value) || !value.length || value.length > 20 || !value.every(formField) || value[0].page_break) return false;
  const earlier = new Map<string, T.CrmFormField>();
  for (const field of value) {
    if (earlier.has(field.key)) return false;
    if (field.show_if) {
      const source = earlier.get(field.show_if.key);
      const answer = field.show_if.value;
      if (source?.type === "checkbox" ? !["true", "false"].includes(answer)
        : source?.type !== "select" || !source.options?.includes(answer)) return false;
    }
    earlier.set(field.key, field);
  }
  // Required is always stored. The API omits the other flags when false.
  return jsonbBytes(value.map((field) => ({
    ...field, required: field.required ?? false, personal: field.personal || undefined,
    page_break: field.page_break || undefined, options: field.options?.length ? field.options : undefined,
  }))) <= 8192;
}
export function formConsent(value: unknown, input = false): boolean {
  if (!record(value)) return false;
  const known = ["key", "purpose", "text", "version", "required", "topic_ids"];
  const topics = value.topic_ids;
  if (topics !== undefined && ((value.purpose !== "marketing" && value.purpose !== "email_marketing") ||
      !Array.isArray(topics) || topics.length > 10 || new Set(topics).size !== topics.length ||
      !topics.every((id) => typeof id === "string" && /^top_[0-9a-f]{32}$/.test(id)))) return false;
  return (
    Object.keys(value).every((key) => known.includes(key)) &&
    typeof value.key === "string" && attributeKey.test(value.key) && oneOf(purposes)(value.purpose) &&
    named(value.text, 2000) &&
    (input ? value.version === undefined || Number.isSafeInteger(value.version) : whole(value.version, 1)) &&
    (input ? value.required === undefined || typeof value.required === "boolean" : typeof value.required === "boolean")
  );
}
export function form(value: unknown): T.CrmForm {
  const row = exact(value, ["id", "public_id", "name", "fields", "consents", "allowed_origins", "turnstile_required", "state",
    "submit_path", "version", "created_at", "updated_at"], ["style"]);
  refuse(row.style === undefined || formStyle(row.style));
  refuse(typeof row.id === "string" && formID.test(row.id) && typeof row.public_id === "string" && publicFormID.test(row.public_id));
  refuse(named(row.name) && formFields(row.fields));
  refuse(Array.isArray(row.consents) && row.consents.every((consent) => formConsent(consent)));
  refuse(stringList(row.allowed_origins, 20) && typeof row.turnstile_required === "boolean");
  refuse(oneOf(["ACTIVE", "PAUSED", "ARCHIVED"] as const)(row.state) && row.submit_path === `/v1/forms/${row.public_id}/submit`);
  stamped(row, ["created_at", "updated_at"]);
  return row as unknown as T.CrmForm;
}
export function formList(value: unknown): T.CrmFormList {
  const row = exact(value, ["forms", "email_capture"], ["form_style"]);
  refuse(typeof row.email_capture === "boolean" && (row.form_style === undefined || row.form_style === true));
  const forms = listOf({ forms: row.forms }, "forms", form) as unknown as { forms: T.CrmForm[] };
  return {
    forms: forms.forms,
    email_capture: row.email_capture as boolean,
    ...(row.form_style ? { form_style: true } : {}),
  };
}

const matchStates = oneOf(["NONE", "PENDING", "LINKED", "DISMISSED"] as const);
function confirmation(value: unknown): T.CrmFormConfirmation | null {
  if (value === null) return null;
  const row = exact(value, ["state", "reason_code", "expires_at", "confirmed_at"]);
  refuse(oneOf(["PENDING", "SENT", "EXPIRED", "CONFIRMED"] as const)(row.state) && instant(row.expires_at) &&
    (row.reason_code === null || oneOf(["no_default_sender", "throttled", "send_unavailable", "no_sending_domain", "suppressed", "challenge_unconfigured", "hourly_cap"] as const)(row.reason_code)) &&
    (row.confirmed_at === null || instant(row.confirmed_at)));
  return row as unknown as T.CrmFormConfirmation;
}
export function submission(value: unknown): T.CrmFormSubmission {
  const row = exact(value, ["id", "form_version", "state", "reason_code", "profile_id", "contact_id", "match_contact_id",
    "match_state", "email_match_profile_id", "email_match_state", "values", "masked", "consents", "marketing_requested",
    "confirmation", "email_marketing_requested", "email_confirmation", "origin", "client_address", "submitted_at"]);
  refuse(typeof row.id === "string" && /^fsb_[0-9a-f]{32}$/.test(row.id) && whole(row.form_version, 1));
  refuse(oneOf(["RECEIVED", "LINKED", "REJECTED"] as const)(row.state) && textOrNull(row.reason_code));
  refuse(textOrNull(row.profile_id) && textOrNull(row.contact_id) && textOrNull(row.origin) && instant(row.submitted_at));
  refuse(record(row.values) && Object.values(row.values).every(scalar) && typeof row.masked === "boolean");
  refuse(typeof row.marketing_requested === "boolean" && Array.isArray(row.consents));
  row.confirmation = confirmation(row.confirmation);
  refuse(typeof row.email_marketing_requested === "boolean");
  row.email_confirmation = confirmation(row.email_confirmation);
  refuse(textOrNull(row.email_match_profile_id) && matchStates(row.email_match_state));
  refuse(row.email_match_state !== "PENDING" || typeof row.email_match_profile_id === "string");
  refuse(textOrNull(row.match_contact_id) && matchStates(row.match_state));
  refuse(textOrNull(row.client_address) && (row.match_state !== "PENDING" || typeof row.match_contact_id === "string"));
  row.consents = (row.consents as unknown[]).map((consent) => {
    const entry = exact(consent, ["key", "purpose", "version", "text", "checked"]);
    refuse(oneOf(purposes)(entry.purpose) && whole(entry.version, 1) && typeof entry.text === "string" && typeof entry.checked === "boolean");
    return entry;
  });
  return row as unknown as T.CrmFormSubmission;
}
export function submissionPage(value: unknown): T.CrmFormSubmissionPage {
  const row = exact(value, ["submissions", "next_cursor"]);
  refuse(Array.isArray(row.submissions) && row.submissions.length <= 50);
  refuse(row.next_cursor === null || (typeof row.next_cursor === "string" && submissionCursor.test(row.next_cursor)));
  return { submissions: (row.submissions as unknown[]).map(submission), next_cursor: row.next_cursor as string | null };
}

function campaign(value: unknown): T.CrmCampaign {
  const row = exact(value, ["kind", "source_id", "workflow_version", "node_id", "dispatch_kind", "channel", "created_at", "sent",
    "accepted", "delivered", "failed", "clicks", "unique_clicks", "conversions"], ["opened", "clicked", "converters", "revenue_krw",
    "revenue_per_send_krw", "conversion_rate", "other_currency_conversions"]);
  refuse(oneOf(campaignKinds)(row.kind) && typeof row.source_id === "string" && integerOrNull(row.workflow_version));
  refuse(textOrNull(row.node_id) && (row.dispatch_kind === null || row.dispatch_kind === "SCHEDULED" || row.dispatch_kind === "IMMEDIATE"));
  refuse(textOrNull(row.channel) && instant(row.created_at) && (row.conversions === null || whole(row.conversions)));
  for (const key of ["sent", "accepted", "delivered", "failed", "clicks", "unique_clicks"]) refuse(whole(row[key]));
  for (const key of ["opened", "clicked", "converters", "other_currency_conversions"]) refuse(row[key] === undefined || whole(row[key]));
  for (const key of ["revenue_krw", "revenue_per_send_krw"]) refuse(row[key] === undefined || Number.isSafeInteger(row[key]));
  // A fraction of the sent ordinals, never an integer count.
  refuse(row.conversion_rate === undefined || (typeof row.conversion_rate === "number" && Number.isFinite(row.conversion_rate) &&
    row.conversion_rate >= 0));
  return row as unknown as T.CrmCampaign;
}
function campaignSummary(value: unknown): T.CrmCampaignSummary {
  const row = exact(value, ["by_channel", "goal_events", "attributed", "unattributed"]);
  refuse(Array.isArray(row.by_channel) && whole(row.goal_events) && whole(row.attributed) && whole(row.unattributed));
  const byChannel = (row.by_channel as unknown[]).map((item) => {
    const channel = exact(item, ["channel", "sends", "conversions", "revenue_krw"]);
    refuse(typeof channel.channel === "string" && whole(channel.sends) && whole(channel.conversions) &&
      Number.isSafeInteger(channel.revenue_krw));
    return channel as unknown as T.CrmCampaignChannelSummary;
  });
  return { ...(row as unknown as T.CrmCampaignSummary), by_channel: byChannel };
}
export function campaignReport(value: unknown): T.CrmCampaignReport {
  const row = exact(value, ["campaigns", "from", "to", "conversion_name_id", "window_days", "attribution"], ["goal_id", "summary"]);
  refuse(Array.isArray(row.campaigns) && row.campaigns.length <= 50 && instant(row.from) && instant(row.to));
  refuse((row.conversion_name_id === null || bounded(row.conversion_name_id, 1, 500)) && bounded(row.window_days, 1, 30));
  refuse(row.attribution === "last_touch");
  refuse(row.goal_id === undefined || row.goal_id === null || (typeof row.goal_id === "string" && goalID.test(row.goal_id)));
  const report = { ...(row as unknown as T.CrmCampaignReport), campaigns: (row.campaigns as unknown[]).map(campaign) };
  if (row.summary !== undefined) report.summary = campaignSummary(row.summary);
  return report;
}
