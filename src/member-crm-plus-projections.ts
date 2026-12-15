import { exact } from "./member-projections.js";
import { bounded, instant, instantOrNull, oneOf, profileID, refuse, tagID } from "./member-crm-shape.js";
import { tagColor } from "./member-crm-projections.js";
import type {
  CrmAgentSettings,
  CrmConversionGoal,
  CrmConversionGoalList,
  CrmFrequencyCounters,
  CrmFrequencyPolicy,
  CrmFrequencyRule,
  CrmFrequencyStanding,
  CrmProfileTag,
  CrmProfileTagLink,
  CrmProfileTagList,
  CrmTagProfilesResult,
  CrmTouch,
  CrmTouchPage,
} from "./member-crm-plus-types.js";

// Head 119's CRM plus answers, projected onto their declared members (contract.md §3b).
export const touchChannels = ["sms", "lms", "mms", "alimtalk", "brand", "rcs", "email", "push"] as const;
export const touchChannel = oneOf(touchChannels);
export const frequencyWindow = oneOf(["day", "week", "rolling_hours"] as const);
export const tagSource = oneOf(["console", "automation", "import", "mcp", "api"] as const);
export const goalSources = oneOf(["crm", "all"] as const);
export const goalID = /^cgl_[0-9a-f]{32}$/;
export const eventName = /^[a-z][a-z0-9_.:]{0,63}$/;
const sourceKind = oneOf([
  "API",
  "CONSOLE",
  "MCP",
  "RESERVATION",
  "ALIMTALK_GROUP",
  "BRAND_GROUP",
  "RCS_GROUP",
  "EMAIL_BROADCAST",
  "PUSH_BROADCAST",
  "AUTOMATION",
  "PUSH_FALLBACK",
] as const);
const count = (value: unknown) => bounded(value, 0, Number.MAX_SAFE_INTEGER);
// A first read of a policy or of agent settings answers version 0.
const versionOrZero = count;
const visibleOrNull = (value: unknown) => value === null || (typeof value === "string" && /^[!-~]{1,256}$/.test(value));
const day = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

function profileTag(value: unknown): CrmProfileTag {
  const row = exact(value, ["tag_id", "name", "color", "created_at"], ["source", "via_contact"]);
  refuse(typeof row.tag_id === "string" && tagID.test(row.tag_id));
  refuse(typeof row.name === "string" && tagColor(row.color) && instant(row.created_at));
  refuse(row.source === undefined || tagSource(row.source));
  refuse(row.via_contact === undefined || typeof row.via_contact === "boolean");
  return row as unknown as CrmProfileTag;
}
export function profileTagList(value: unknown): CrmProfileTagList {
  const row = exact(value, ["tags"]);
  refuse(Array.isArray(row.tags));
  return { tags: row.tags.map(profileTag) };
}

export function profileTagLink(value: unknown, tagId: string): CrmProfileTagLink {
  const row = exact(
    value,
    ["profile_id", "tag_id", "state", "source", "version", "created_at", "updated_at"],
    ["created_by_account_id"],
  );
  // The link names the canonical profile, which may differ from an alias the caller addressed.
  refuse(typeof row.profile_id === "string" && profileID.test(row.profile_id) && row.tag_id === tagId);
  refuse((row.state === "ACTIVE" || row.state === "REMOVED") && tagSource(row.source));
  refuse(row.created_by_account_id === undefined || visibleOrNull(row.created_by_account_id));
  refuse(bounded(row.version, 1, Number.MAX_SAFE_INTEGER) && instant(row.created_at) && instant(row.updated_at));
  return row as unknown as CrmProfileTagLink;
}

export function tagProfilesResult(value: unknown): CrmTagProfilesResult {
  const row = exact(value, ["applied", "unchanged", "not_found"]);
  refuse(count(row.applied) && count(row.unchanged));
  refuse(Array.isArray(row.not_found) && row.not_found.every((id) => typeof id === "string" && id.length <= 64));
  return { applied: row.applied as number, unchanged: row.unchanged as number, not_found: [...(row.not_found as string[])] };
}

function rule(value: unknown): CrmFrequencyRule {
  const row = exact(value, ["channels", "max", "window"], ["hours"]);
  refuse(Array.isArray(row.channels) && row.channels.every((one) => one === "all" || touchChannel(one)));
  refuse(bounded(row.max, 1, 100) && frequencyWindow(row.window));
  refuse(row.hours === undefined || bounded(row.hours, 1, 168));
  return { ...row, channels: [...(row.channels as string[])] } as CrmFrequencyRule;
}
function counters(value: unknown): CrmFrequencyCounters {
  const row = exact(value, ["day", "advertising_touches", "capped"]);
  refuse(day(row.day));
  const touches = row.advertising_touches;
  refuse(!!touches && typeof touches === "object" && !Array.isArray(touches));
  refuse(Object.entries(touches as object).every(([key, one]) => touchChannel(key) && count(one)));
  const capped = exact(row.capped, ["automation", "push_broadcast", "email_broadcast"]);
  refuse(count(capped.automation) && count(capped.push_broadcast) && count(capped.email_broadcast));
  return {
    day: row.day as string,
    advertising_touches: { ...(touches as Record<string, number>) },
    capped: capped as CrmFrequencyCounters["capped"],
  };
}
export function frequencyPolicy(value: unknown): CrmFrequencyPolicy {
  const row = exact(value, ["enabled", "rules", "apply_to_api", "version"], ["counters"]);
  refuse(typeof row.enabled === "boolean" && typeof row.apply_to_api === "boolean" && versionOrZero(row.version));
  refuse(Array.isArray(row.rules) && row.rules.length <= 8);
  const policy: CrmFrequencyPolicy = {
    enabled: row.enabled,
    rules: row.rules.map(rule),
    apply_to_api: row.apply_to_api,
    version: row.version as number,
  };
  if (row.counters !== undefined) policy.counters = counters(row.counters);
  return policy;
}

function touch(value: unknown): CrmTouch {
  const row = exact(value, [
    "touched_at",
    "channel",
    "advertisement",
    "source_kind",
    "source_id",
    "workflow_id",
    "message_id",
  ]);
  refuse(instant(row.touched_at) && touchChannel(row.channel) && typeof row.advertisement === "boolean");
  refuse(sourceKind(row.source_kind));
  refuse(visibleOrNull(row.source_id) && visibleOrNull(row.workflow_id) && visibleOrNull(row.message_id));
  return row as unknown as CrmTouch;
}
function standing(value: unknown): CrmFrequencyStanding {
  const row = exact(value, ["capped", "rules"]);
  refuse(typeof row.capped === "boolean" && Array.isArray(row.rules));
  const rules = row.rules.map((entry) => {
    const one = exact(entry, ["index", "count", "max", "window", "resets_at"]);
    refuse(count(one.index) && count(one.count) && bounded(one.max, 1, 100));
    refuse(frequencyWindow(one.window) && instantOrNull(one.resets_at));
    return one as unknown as CrmFrequencyStanding["rules"][number];
  });
  return { capped: row.capped, rules };
}
export function touchPage(value: unknown): CrmTouchPage {
  const row = exact(value, ["touches", "next_cursor"], ["frequency"]);
  refuse(Array.isArray(row.touches) && row.touches.length <= 100);
  refuse(typeof row.next_cursor === "string" && /^[A-Za-z0-9_=.:-]{0,512}$/.test(row.next_cursor));
  const page: CrmTouchPage = { touches: row.touches.map(touch), next_cursor: row.next_cursor };
  if (row.frequency !== undefined) page.frequency = standing(row.frequency);
  return page;
}

const goalFields = [
  "id",
  "event_name",
  "name_id",
  "window_days",
  "revenue_property",
  "currency_property",
  "sources",
  "state",
  "version",
  "created_at",
  "updated_at",
];
const property = /^[a-z][a-z0-9_]{0,63}$/;
export function conversionGoal(value: unknown): CrmConversionGoal {
  const row = exact(value, goalFields);
  refuse(typeof row.id === "string" && goalID.test(row.id));
  refuse(typeof row.event_name === "string" && eventName.test(row.event_name) && bounded(row.name_id, 1, 1000000));
  refuse(bounded(row.window_days, 1, 30) && goalSources(row.sources));
  refuse([row.revenue_property, row.currency_property].every((one) => typeof one === "string" && property.test(one)));
  refuse((row.state === "ACTIVE" || row.state === "ARCHIVED") && bounded(row.version, 1, Number.MAX_SAFE_INTEGER));
  refuse(instant(row.created_at) && instant(row.updated_at));
  return row as unknown as CrmConversionGoal;
}
export function conversionGoalList(value: unknown): CrmConversionGoalList {
  const row = exact(value, ["goals"]);
  refuse(Array.isArray(row.goals));
  return { goals: row.goals.map(conversionGoal) };
}

export const approvalModes = oneOf(["risky", "always"] as const);
// agentLimits are the column checks of crm_agent_settings.
export const agentLimits: Record<string, number> = {
  approval_audience_threshold: 100000,
  daily_activation_cap: 100,
  daily_profile_write_cap: 1000000,
  daily_definition_write_cap: 1000,
};
export function agentSettings(value: unknown): CrmAgentSettings {
  const row = exact(value, ["activation_requires_approval", ...Object.keys(agentLimits), "version"]);
  refuse(approvalModes(row.activation_requires_approval) && versionOrZero(row.version));
  for (const [key, maximum] of Object.entries(agentLimits)) refuse(bounded(row[key], 0, maximum));
  return row as unknown as CrmAgentSettings;
}
