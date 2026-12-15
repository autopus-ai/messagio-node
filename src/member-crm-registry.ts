import { exact } from "./member-projections.js";
import { attributeKey, bounded, fields, oneOf, patchFields, refuse, reservedAttributeKeys } from "./member-crm-shape.js";
import { eventNamePattern, propertySchema } from "./member-crm-cdp-projections.js";

// The registry writes of head 108 (CRM22, CRM23, CRM25, CRM36) and the usage report (CRM33).
// A console label follows the server's rule (crmmember.validLabel): printable text without a
// leading or trailing space, counted in code points; on a patch an empty string clears it.

// CRM33's answer: this month's usage and the effective limits, which are the operator's
// override or the platform default. Reaching a limit blocks ingest (429 crm_quota_exceeded, or
// profile_cap_reached per item); overage is never charged.
export interface CrmUsageCounts {
  // The current month, YYYY-MM.
  month: string;
  events: number;
  new_profiles: number;
  // Canonical (unmerged) profiles in total.
  profiles: number;
  // The monthly event counts inside the effective retention.
  retained_events: number;
  // retained_events x 600 + profiles x 1024.
  estimated_storage_bytes: number;
}
export interface CrmLimits {
  monthly_event_quota: number;
  monthly_new_profile_quota: number;
  profile_cap: number;
  retention_months: number;
  retention_months_max: number;
  storage_cap_bytes: number;
}
export interface CrmUsageReport {
  usage: CrmUsageCounts;
  limits: CrmLimits;
}
export interface CrmEventNameCreateInput {
  // Immutable once registered: events, rollups, segments and automation triggers refer to it.
  name: string;
  display_name?: string;
  description?: string;
  property_schema?: Record<string, "STRING" | "NUMBER" | "BOOL">;
}

const counter = (value: unknown) => bounded(value, 0, Number.MAX_SAFE_INTEGER);
const months = (value: unknown) => bounded(value, 1, 25);

// label is the console label rule; allowEmpty admits the patch's clearing empty string.
export function label(value: unknown, maximum: number, allowEmpty: boolean): value is string {
  if (typeof value !== "string" || value !== value.trim()) return false;
  const length = [...value].length;
  if (length > maximum || (length === 0 && !allowEmpty)) return false;
  return ![...value].some((character) => {
    const code = character.codePointAt(0)!;
    return code < 0x20 || code === 0x7f;
  });
}
const createLabels = {
  display_name: (value: unknown) => label(value, 64, false),
  description: (value: unknown) => label(value, 500, false),
};
const patchLabels = {
  display_name: (value: unknown) => label(value, 64, true),
  description: (value: unknown) => label(value, 500, true),
};
const piiClass = oneOf(["NONE", "PERSONAL"] as const);

// The ingest name rule: a lower-case start, then lower-case letters, digits, _ . and :, at most
// 64 characters, and no run of six digits (which would carry a phone number or an id).
export const registrableEventName = (value: unknown): value is string =>
  typeof value === "string" && eventNamePattern.test(value) && !/[0-9]{6}/.test(value);

export const attributeCreateBody = (input: unknown) =>
  fields(input, ["key", "type"], ["pii_class", "display_name", "description"], {
    key: (value) => typeof value === "string" && attributeKey.test(value) && !reservedAttributeKeys.includes(value),
    type: oneOf(["STRING", "NUMBER", "BOOL", "DATE"] as const),
    pii_class: piiClass,
    ...createLabels,
  });
export const attributePatchBody = (input: unknown) =>
  patchFields(input, ["state", "pii_class", "display_name", "description"], {
    state: oneOf(["ACTIVE", "ARCHIVED"] as const),
    pii_class: piiClass,
    ...patchLabels,
  });
export const eventNameCreateBody = (input: unknown) =>
  fields(input, ["name"], ["display_name", "description", "property_schema"], {
    name: registrableEventName,
    property_schema: propertySchema,
    ...createLabels,
  });
export const eventNamePatchBody = (input: unknown) =>
  patchFields(input, ["state", "display_name", "description", "property_schema"], {
    state: oneOf(["ACTIVE", "BLOCKED"] as const),
    property_schema: propertySchema,
    ...patchLabels,
  });

export function usageReport(value: unknown): CrmUsageReport {
  const row = exact(value, ["usage", "limits"]);
  const usage = exact(row.usage, ["month", "events", "new_profiles", "profiles", "retained_events",
    "estimated_storage_bytes"]);
  refuse(typeof usage.month === "string" && /^[0-9]{4}-[0-9]{2}$/.test(usage.month));
  refuse(counter(usage.events) && counter(usage.new_profiles) && counter(usage.profiles));
  refuse(counter(usage.retained_events) && counter(usage.estimated_storage_bytes));
  const limits = exact(row.limits, ["monthly_event_quota", "monthly_new_profile_quota", "profile_cap",
    "retention_months", "retention_months_max", "storage_cap_bytes"]);
  refuse(counter(limits.monthly_event_quota) && counter(limits.monthly_new_profile_quota));
  refuse(counter(limits.profile_cap) && counter(limits.storage_cap_bytes));
  // The effective retention is the member's choice capped by the operator maximum.
  refuse(months(limits.retention_months) && months(limits.retention_months_max));
  refuse((limits.retention_months as number) <= (limits.retention_months_max as number));
  return { usage, limits } as unknown as CrmUsageReport;
}
