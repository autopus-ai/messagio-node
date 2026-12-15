import { exact } from "./member-projections.js";
import {
  attributeKey,
  bounded,
  instant,
  instantOrNull,
  keyID,
  kidPattern,
  listOf,
  named,
  oneOf,
  profileID,
  record,
  refuse,
  stamped,
  stringList,
} from "./member-crm-shape.js";
import type {
  CrmAttribute,
  CrmAttributeList,
  CrmEvent,
  CrmEventList,
  CrmEventName,
  CrmEventNameList,
  CrmIdentitySecret,
  CrmIdentitySecretCreated,
  CrmIdentitySecretList,
  CrmIngestKey,
  CrmIngestKeyCreated,
  CrmIngestKeyList,
  CrmProfile,
  CrmProfileErasure,
  CrmProfileExport,
  CrmSettings,
} from "./member-crm-cdp-types.js";

const keyFields = ["id", "kind", "name", "publishable_key", "state", "allowed_origins", "allowed_app_ids",
  "rate_per_sec", "burst", "last_used_at", "version", "created_at"];
export const eventNamePattern = /^[a-z][a-z0-9_.:]{0,63}$/;
export const propertyTypes = oneOf(["STRING", "NUMBER", "BOOL"] as const);
const consentState = oneOf(["GRANTED", "DENIED", "UNKNOWN"] as const);
export const eventSources = ["server", "browser", "ios", "android", "commerce", "form", "automation"] as const;

export function ingestKey(value: unknown): CrmIngestKey {
  const row = exact(value, keyFields);
  refuse(typeof row.id === "string" && keyID.test(row.id));
  refuse((row.kind === "SECRET" || row.kind === "PUBLISHABLE") && named(row.name));
  // Only a publishable key carries its public id, and it is the same id as the row's.
  refuse(row.kind === "PUBLISHABLE" ? row.publishable_key === "pk_" + row.id : row.publishable_key === null);
  refuse(row.state === "ACTIVE" || row.state === "REVOKED");
  refuse(stringList(row.allowed_origins, 20) && stringList(row.allowed_app_ids, 20));
  refuse(bounded(row.rate_per_sec, 1, 500) && bounded(row.burst, 1, 500));
  refuse(instantOrNull(row.last_used_at));
  stamped(row, ["created_at"]);
  return row as unknown as CrmIngestKey;
}
export const ingestKeyList = (value: unknown): CrmIngestKeyList =>
  listOf(value, "keys", ingestKey) as unknown as CrmIngestKeyList;
export function ingestKeyCreated(value: unknown): CrmIngestKeyCreated {
  const row = exact(value, ["key", "secret"]);
  const key = ingestKey(row.key);
  refuse(
    key.kind === "SECRET"
      ? typeof row.secret === "string" && new RegExp(`^msk_ev_${key.id}\\.[A-Za-z0-9_-]{43}$`).test(row.secret)
      : row.secret === null,
  );
  return { key, secret: row.secret as string | null };
}

export function identitySecret(value: unknown): CrmIdentitySecret {
  const row = exact(value, ["kid", "state", "created_at", "updated_at"]);
  refuse(typeof row.kid === "string" && kidPattern.test(row.kid));
  refuse(oneOf(["ACTIVE", "RETIRING", "REVOKED"] as const)(row.state));
  refuse(instant(row.created_at) && instant(row.updated_at));
  return row as unknown as CrmIdentitySecret;
}
export const identitySecretList = (value: unknown): CrmIdentitySecretList =>
  listOf(value, "secrets", identitySecret) as unknown as CrmIdentitySecretList;
export function identitySecretCreated(value: unknown): CrmIdentitySecretCreated {
  const row = exact(value, ["kid", "secret"]);
  refuse(typeof row.kid === "string" && kidPattern.test(row.kid));
  refuse(typeof row.secret === "string" && /^msk_id_[A-Za-z0-9_-]{43}$/.test(row.secret));
  return row as unknown as CrmIdentitySecretCreated;
}

export function attribute(value: unknown): CrmAttribute {
  const row = exact(value, ["key", "type", "pii_class", "state", "display_name", "description", "created_source",
    "version", "created_at"]);
  refuse(typeof row.key === "string" && attributeKey.test(row.key));
  refuse(labelOrNull(row.display_name, 64) && labelOrNull(row.description, 500));
  refuse(oneOf(["STRING", "NUMBER", "BOOL", "DATE"] as const)(row.type));
  refuse((row.pii_class === "NONE" || row.pii_class === "PERSONAL") && (row.state === "ACTIVE" || row.state === "ARCHIVED"));
  refuse(row.created_source === "CONSOLE" || row.created_source === "AUTO");
  stamped(row, ["created_at"]);
  return row as unknown as CrmAttribute;
}
export const attributeList = (value: unknown): CrmAttributeList =>
  listOf(value, "attributes", attribute) as unknown as CrmAttributeList;

// A stored label is text of at most maximum code points, or null when none is set.
const labelOrNull = (value: unknown, maximum: number) =>
  value === null || (typeof value === "string" && [...value].length >= 1 && [...value].length <= maximum);

export const propertySchema = (value: unknown): value is Record<string, string> =>
  record(value) &&
  Object.keys(value).length <= 20 &&
  Object.entries(value).every(([key, type]) => /^[A-Za-z0-9_.:-]{1,64}$/.test(key) && propertyTypes(type));
export function eventName(value: unknown): CrmEventName {
  const row = exact(value, ["id", "name", "state", "display_name", "description", "registered_source",
    "property_schema", "version", "first_seen_at", "last_seen_at"]);
  refuse(bounded(row.id, 1, 500) && typeof row.name === "string" && eventNamePattern.test(row.name));
  refuse(labelOrNull(row.display_name, 64) && labelOrNull(row.description, 500));
  refuse(row.registered_source === "INGEST" || row.registered_source === "CONSOLE");
  refuse((row.state === "ACTIVE" || row.state === "BLOCKED") && propertySchema(row.property_schema));
  stamped(row, ["first_seen_at", "last_seen_at"]);
  return row as unknown as CrmEventName;
}
export const eventNameList = (value: unknown): CrmEventNameList =>
  listOf(value, "event_names", eventName) as unknown as CrmEventNameList;

export function event(value: unknown): CrmEvent {
  const row = exact(value, ["id", "event_id", "name_id", "name", "profile_id", "source", "properties", "context",
    "occurred_at", "received_at"]);
  refuse(typeof row.id === "string" && /^[0-9a-f-]{36}$/.test(row.id));
  refuse(typeof row.event_id === "string" && Number.isSafeInteger(row.name_id) && typeof row.name === "string");
  refuse(typeof row.profile_id === "string" && typeof row.source === "string");
  refuse(record(row.properties) && record(row.context));
  refuse(instant(row.occurred_at) && instant(row.received_at));
  return row as unknown as CrmEvent;
}
export function eventList(value: unknown, limit = 200): CrmEventList {
  const list = listOf(value, "events", event) as unknown as CrmEventList;
  refuse(list.events.length <= limit);
  return list;
}

export function profile(value: unknown, id?: string): CrmProfile {
  const row = exact(value, ["id", "contact_id", "has_external_id", "state", "consent", "first_seen_at",
    "last_seen_at", "attributes", "aliases", "version"]);
  refuse(typeof row.id === "string" && profileID.test(row.id));
  // A read may resolve an alias to its canonical profile, so the answered id is not pinned
  // to the requested one; an alias answered must then list the requested id.
  refuse(id === undefined || row.id === id || (Array.isArray(row.aliases) && row.aliases.includes(id)));
  refuse(row.contact_id === null || typeof row.contact_id === "string");
  refuse(typeof row.has_external_id === "boolean" && (row.state === "ACTIVE" || row.state === "ERASING"));
  const consent = exact(row.consent, ["analytics", "marketing", "marketing_at", "source"]);
  refuse(consentState(consent.analytics) && consentState(consent.marketing));
  refuse(instantOrNull(consent.marketing_at) && (consent.source === null || typeof consent.source === "string"));
  refuse(record(row.attributes) && Array.isArray(row.aliases) && row.aliases.every((alias) => typeof alias === "string"));
  stamped(row, ["first_seen_at", "last_seen_at"]);
  return row as unknown as CrmProfile;
}
export function profileExport(value: unknown, id: string): CrmProfileExport {
  const row = exact(value, ["profile", "external_id", "attributes", "events", "exported_at"]);
  const read = profile(row.profile, id);
  refuse(row.external_id === null || typeof row.external_id === "string");
  refuse(record(row.attributes) && Array.isArray(row.events) && row.events.length <= 1000);
  refuse(instant(row.exported_at));
  return { ...(row as unknown as CrmProfileExport), profile: read, events: (row.events as unknown[]).map(event) };
}
export function profileErasure(value: unknown): CrmProfileErasure {
  const row = exact(value, ["state"]);
  refuse(row.state === "ERASING");
  return { state: "ERASING" };
}

export function settings(value: unknown): CrmSettings {
  const row = exact(value, ["schema_mode", "event_retention_months", "retention_months_max", "monthly_event_quota",
    "monthly_profile_quota", "version", "usage"]);
  refuse((row.schema_mode === "AUTO" || row.schema_mode === "STRICT") && bounded(row.event_retention_months, 1, 25));
  refuse(bounded(row.retention_months_max, 1, 25) && Number(row.event_retention_months) <= Number(row.retention_months_max));
  refuse(bounded(row.monthly_event_quota, 1, Number.MAX_SAFE_INTEGER) && bounded(row.version, 0, Number.MAX_SAFE_INTEGER));
  refuse(bounded(row.monthly_profile_quota, 1, Number.MAX_SAFE_INTEGER));
  const usage = exact(row.usage, ["month", "events", "profiles"]);
  refuse(typeof usage.month === "string" && /^[0-9]{4}-[0-9]{2}$/.test(usage.month));
  refuse(bounded(usage.events, 0, Number.MAX_SAFE_INTEGER) && bounded(usage.profiles, 0, Number.MAX_SAFE_INTEGER));
  return row as unknown as CrmSettings;
}
