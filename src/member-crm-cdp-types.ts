// Head 108's member customer-data rows (CRM14-CRM31): ingest keys, identity-token secrets, the
// attribute and event-name registries, the event explorer, one profile and the workspace
// settings. Keys, secrets, profile export and erasure and the settings write are OWNER/ADMIN.

export type CrmIngestKeyKind = "SECRET" | "PUBLISHABLE";
export interface CrmIngestKey {
  id: string;
  kind: CrmIngestKeyKind;
  name: string;
  // Only a publishable key has one; it is not a secret and it only writes events.
  publishable_key: string | null;
  state: "ACTIVE" | "REVOKED";
  allowed_origins: string[];
  allowed_app_ids: string[];
  rate_per_sec: number;
  burst: number;
  last_used_at: string | null;
  version: number;
  created_at: string;
}
export interface CrmIngestKeyList {
  keys: CrmIngestKey[];
}
export interface CrmIngestKeyCreateInput {
  kind: CrmIngestKeyKind;
  name: string;
  allowed_origins?: string[];
  allowed_app_ids?: string[];
  rate_per_sec?: number;
  burst?: number;
}
export interface CrmIngestKeyPatchInput {
  expected_version: number;
  name?: string;
  allowed_origins?: string[];
  allowed_app_ids?: string[];
  rate_per_sec?: number;
  burst?: number;
}
// The secret is answered once, on creation of a SECRET key, and is null for a publishable key.
// No read returns it again; a lost secret is replaced by revoking the key and creating another.
export interface CrmIngestKeyCreated {
  key: CrmIngestKey;
  secret: string | null;
}

export interface CrmIdentitySecret {
  kid: string;
  state: "ACTIVE" | "RETIRING" | "REVOKED";
  created_at: string;
  updated_at: string;
}
export interface CrmIdentitySecretList {
  secrets: CrmIdentitySecret[];
}
// Shown once. The previous ACTIVE secret keeps verifying as RETIRING until it is revoked.
export interface CrmIdentitySecretCreated {
  kid: string;
  secret: string;
}

export type CrmAttributeType = "STRING" | "NUMBER" | "BOOL" | "DATE";
export type CrmPiiClass = "NONE" | "PERSONAL";
export interface CrmAttribute {
  key: string;
  type: CrmAttributeType;
  pii_class: CrmPiiClass;
  state: "ACTIVE" | "ARCHIVED";
  // The console label and note; null when none is set.
  display_name: string | null;
  description: string | null;
  created_source: "CONSOLE" | "AUTO";
  version: number;
  created_at: string;
}
export interface CrmAttributeList {
  attributes: CrmAttribute[];
}
export interface CrmAttributeCreateInput {
  key: string;
  type: CrmAttributeType;
  pii_class?: CrmPiiClass;
  display_name?: string;
  description?: string;
}
// The key and type are immutable. An empty display_name or description clears it.
export interface CrmAttributePatchInput {
  expected_version: number;
  state?: "ACTIVE" | "ARCHIVED";
  pii_class?: CrmPiiClass;
  display_name?: string;
  description?: string;
}

export type CrmPropertyType = "STRING" | "NUMBER" | "BOOL";
// The name is immutable: events, rollups, segment conditions and automation triggers refer to
// it, so a rename would silently change what they mean. display_name is the console label.
export interface CrmEventName {
  id: number;
  name: string;
  state: "ACTIVE" | "BLOCKED";
  display_name: string | null;
  description: string | null;
  // INGEST when a secret-key event registered it, CONSOLE when a member did (CRM36).
  registered_source: "INGEST" | "CONSOLE";
  property_schema: Record<string, CrmPropertyType>;
  version: number;
  first_seen_at: string;
  last_seen_at: string;
}
export interface CrmEventNameList {
  event_names: CrmEventName[];
}
// Changing a registered property's type is 409 crm_property_in_use while a stored event carries
// it; adding or removing a property is always allowed. An empty label clears it.
export interface CrmEventNamePatchInput {
  expected_version: number;
  state?: "ACTIVE" | "BLOCKED";
  display_name?: string;
  description?: string;
  property_schema?: Record<string, CrmPropertyType>;
}

export type CrmEventSource =
  | "server"
  | "browser"
  | "ios"
  | "android"
  | "commerce"
  | "form"
  | "automation";
export interface CrmEventQuery {
  limit?: number;
  name_id?: number;
  source?: CrmEventSource;
  profile_id?: string;
}
export interface CrmEvent {
  id: string;
  event_id: string;
  name_id: number;
  name: string;
  profile_id: string;
  source: string;
  properties: Record<string, unknown>;
  context: Record<string, unknown>;
  occurred_at: string;
  received_at: string;
}
export interface CrmEventList {
  events: CrmEvent[];
}

export type CrmConsentState = "GRANTED" | "DENIED" | "UNKNOWN";
export interface CrmProfile {
  id: string;
  contact_id: string | null;
  has_external_id: boolean;
  state: "ACTIVE" | "ERASING";
  consent: {
    analytics: CrmConsentState;
    marketing: CrmConsentState;
    marketing_at: string | null;
    source: string | null;
  };
  first_seen_at: string;
  last_seen_at: string;
  // A PERSONAL attribute is answered as the string "masked"; only the export carries values.
  attributes: Record<string, unknown>;
  aliases: string[];
  version: number;
}
export interface CrmProfileExport {
  profile: CrmProfile;
  external_id: string | null;
  attributes: Record<string, unknown>;
  events: CrmEvent[];
  exported_at: string;
}
export interface CrmProfileErasure {
  state: "ERASING";
}

export interface CrmSettings {
  schema_mode: "AUTO" | "STRICT";
  // The effective retention: the member's choice capped by retention_months_max.
  event_retention_months: number;
  // The operator's maximum; a patch above it is refused.
  retention_months_max: number;
  monthly_event_quota: number;
  // New profiles a month. When either quota is spent, ingest answers 429 crm_quota_exceeded.
  monthly_profile_quota: number;
  version: number;
  usage: { month: string; events: number; profiles: number };
}
// Settings start at version 0 before the first write, so a first edit names 0.
export interface CrmSettingsPatchInput {
  expected_version: number;
  schema_mode?: "AUTO" | "STRICT";
  event_retention_months?: number;
}
