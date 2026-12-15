import { MemberTransport, type MemberMethod } from "./member-transport.js";
import { limitOf, queryString } from "./member-query.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import {
  attributeKey,
  bounded,
  contactID,
  fields,
  keyID,
  kidPattern,
  named,
  oneOf,
  patchFields,
  profileID,
  refuse,
  stringList,
} from "./member-crm-shape.js";
import {
  attributeCreateBody,
  attributePatchBody,
  eventNameCreateBody,
  eventNamePatchBody,
  usageReport,
  type CrmEventNameCreateInput,
  type CrmUsageReport,
} from "./member-crm-registry.js";
import {
  attribute,
  attributeList,
  eventList,
  eventName,
  eventNameList,
  eventSources,
  identitySecretCreated,
  identitySecretList,
  ingestKey,
  ingestKeyCreated,
  ingestKeyList,
  profile,
  profileErasure,
  profileExport,
  settings,
} from "./member-crm-cdp-projections.js";
import { contactSendPage, sendCursor, type CrmContactSendPage, type CrmContactSendQuery } from "./member-crm-sends.js";
import type * as T from "./member-crm-cdp-types.js";
export type * from "./member-crm-cdp-types.js";
export type * from "./member-crm-sends.js";
export type { CrmEventNameCreateInput, CrmLimits, CrmUsageCounts, CrmUsageReport } from "./member-crm-registry.js";

const bodyBytes = 8192;
// A full explorer page, a profile with its attributes and an export of up to a thousand events
// can each exceed the transport's default answer ceiling, so those reads state their own.
const pageAnswerBytes = 1_048_576;
const exportAnswerBytes = 8_388_608;
const rate = (value: unknown) => bounded(value, 1, 500);
const keyChecks = {
  kind: oneOf(["SECRET", "PUBLISHABLE"] as const),
  name: (value: unknown) => named(value),
  allowed_origins: (value: unknown) => stringList(value, 20) && new Set(value).size === value.length,
  allowed_app_ids: (value: unknown) => stringList(value, 20) && new Set(value).size === value.length,
  rate_per_sec: rate,
  burst: rate,
};
const keyOptional = ["allowed_origins", "allowed_app_ids", "rate_per_sec", "burst"];

// MemberCrmData owns head 108's customer-data rows (CRM14-CRM33, CRM36). Only CRM36 declares an
// Idempotency-Key. A key or identity secret is answered once by its create or rotate; nothing
// else returns it, and nothing here stores it.
export class MemberCrmData {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // CRM14
  async listIngestKeys(options: RequestOptions = {}): Promise<T.CrmIngestKeyList> {
    return ingestKeyList(await this.#call("/ingest-keys", "GET", 200, options));
  }
  // CRM15 (OWNER/ADMIN). The secret of a SECRET key is in this answer only.
  async createIngestKey(input: T.CrmIngestKeyCreateInput, options: RequestOptions = {}): Promise<T.CrmIngestKeyCreated> {
    const body = fields(input, ["kind", "name"], keyOptional, keyChecks);
    return ingestKeyCreated(await this.#call("/ingest-keys", "POST", 201, options, body));
  }
  // CRM16 (OWNER/ADMIN)
  async updateIngestKey(id: string, input: T.CrmIngestKeyPatchInput, options: RequestOptions = {}): Promise<T.CrmIngestKey> {
    const body = patchFields(input, ["name", ...keyOptional], keyChecks);
    const answer = ingestKey(await this.#call(this.#key(id), "PATCH", 200, options, body));
    refuse(answer.id === id);
    return answer;
  }
  // CRM17 (OWNER/ADMIN). Revocation is terminal; the key stops authenticating at once.
  async revokeIngestKey(id: string, options: RequestOptions = {}): Promise<void> {
    await this.#call(this.#key(id), "DELETE", 204, options);
  }
  // CRM18
  async listIdentitySecrets(options: RequestOptions = {}): Promise<T.CrmIdentitySecretList> {
    return identitySecretList(await this.#call("/identity-secrets", "GET", 200, options));
  }
  // CRM19 (OWNER/ADMIN), bodyless. The previous ACTIVE secret keeps verifying as RETIRING.
  async rotateIdentitySecret(options: RequestOptions = {}): Promise<T.CrmIdentitySecretCreated> {
    return identitySecretCreated(await this.#call("/identity-secrets:rotate", "POST", 201, options));
  }
  // CRM20 (OWNER/ADMIN)
  async revokeIdentitySecret(kid: string, options: RequestOptions = {}): Promise<void> {
    check(typeof kid === "string" && kidPattern.test(kid));
    await this.#call("/identity-secrets/" + kid, "DELETE", 204, options);
  }
  // CRM21
  async listAttributes(options: RequestOptions = {}): Promise<T.CrmAttributeList> {
    return attributeList(await this.#call("/attributes", "GET", 200, options));
  }
  // CRM22. The reserved identity keys are refused here as the contract refuses them.
  async createAttribute(input: T.CrmAttributeCreateInput, options: RequestOptions = {}): Promise<T.CrmAttribute> {
    return attribute(await this.#call("/attributes", "POST", 201, options, attributeCreateBody(input)));
  }
  // CRM23. The key and type are immutable; an empty display_name or description clears it.
  async updateAttribute(key: string, input: T.CrmAttributePatchInput, options: RequestOptions = {}): Promise<T.CrmAttribute> {
    check(typeof key === "string" && attributeKey.test(key));
    const body = attributePatchBody(input);
    const answer = attribute(await this.#call("/attributes/" + key, "PATCH", 200, options, body));
    refuse(answer.key === key);
    return answer;
  }
  // CRM24
  async listEventNames(options: RequestOptions = {}): Promise<T.CrmEventNameList> {
    return eventNameList(await this.#call("/event-names", "GET", 200, options));
  }
  // CRM36. Registers a name ahead of ingest, so browsers and apps (whose publishable keys may
  // not register names) can send it. The name is immutable once registered; an existing name is
  // 409 crm_duplicate and the 500-name cap 409 crm_limit_reached. The caller's own key is required.
  async createEventName(input: CrmEventNameCreateInput, options: SendOptions): Promise<T.CrmEventName> {
    check(visible(options?.idempotencyKey, 128));
    const body = eventNameCreateBody(input);
    return eventName(await this.#call("/event-names", "POST", 201, options, body, undefined, options.idempotencyKey));
  }
  // CRM25. Blocking a name drops its future events at ingest; past events stay readable. A
  // registered property's type cannot change while a stored event carries it (409
  // crm_property_in_use), and the name itself cannot change: register a new one instead.
  async updateEventName(nameId: number, input: T.CrmEventNamePatchInput, options: RequestOptions = {}): Promise<T.CrmEventName> {
    check(bounded(nameId, 1, 500));
    const body = eventNamePatchBody(input);
    const answer = eventName(await this.#call("/event-names/" + nameId, "PATCH", 200, options, body));
    refuse(answer.id === nameId);
    return answer;
  }
  // CRM26. The newest events of the last thirty days; an omitted limit is the server's 50.
  async listEvents(query: T.CrmEventQuery = {}, options: RequestOptions = {}): Promise<T.CrmEventList> {
    const { limit, name_id, source, profile_id } = fields(query, [], ["limit", "name_id", "source", "profile_id"], {
      limit: (value) => limitOf(value, 200) !== undefined,
      name_id: (value) => bounded(value, 1, 500),
      source: oneOf(eventSources),
      profile_id: (value) => typeof value === "string" && profileID.test(value),
    }) as T.CrmEventQuery;
    const search = queryString({ limit, name_id, source, profile_id });
    const answer = await this.#call("/events" + search, "GET", 200, options, undefined, pageAnswerBytes);
    return eventList(answer, limit ?? 200);
  }
  // CRM27. A PERSONAL attribute is answered as "masked".
  async getProfile(id: string, options: RequestOptions = {}): Promise<T.CrmProfile> {
    return profile(await this.#call(this.#profile(id), "GET", 200, options, undefined, pageAnswerBytes), id);
  }
  // CRM28 (OWNER/ADMIN). The export opens the sealed values; treat the answer as personal data.
  async exportProfile(id: string, options: RequestOptions = {}): Promise<T.CrmProfileExport> {
    const path = this.#profile(id) + "/export";
    return profileExport(await this.#call(path, "GET", 200, options, undefined, exportAnswerBytes), id);
  }
  // CRM29 (OWNER/ADMIN). Erasure is accepted and runs in the background; it cannot be undone.
  async deleteProfile(id: string, options: RequestOptions = {}): Promise<T.CrmProfileErasure> {
    return profileErasure(await this.#call(this.#profile(id), "DELETE", 202, options));
  }
  // CRM30
  async getSettings(options: RequestOptions = {}): Promise<T.CrmSettings> {
    return settings(await this.#call("/settings", "GET", 200, options));
  }
  // CRM31 (OWNER/ADMIN). Settings begin at version 0, so the first edit names 0.
  async updateSettings(input: T.CrmSettingsPatchInput, options: RequestOptions = {}): Promise<T.CrmSettings> {
    const body = patchFields(input, ["schema_mode", "event_retention_months"], {
      schema_mode: oneOf(["AUTO", "STRICT"] as const),
      event_retention_months: (value) => bounded(value, 1, 25),
    }, 0);
    return settings(await this.#call("/settings", "PATCH", 200, options, body));
  }
  // CRM33. This month's usage against the effective limits. Reaching a limit blocks ingest and
  // is never charged; only an operator changes the limits.
  async getUsage(options: RequestOptions = {}): Promise<CrmUsageReport> {
    return usageReport(await this.#call("/usage", "GET", 200, options));
  }
  // CRM32. A contact's sends, newest first, 50 per page; pass next_cursor to read the next one.
  async listContactSends(
    contactId: string,
    query: CrmContactSendQuery = {},
    options: RequestOptions = {},
  ): Promise<CrmContactSendPage> {
    check(typeof contactId === "string" && contactID.test(contactId));
    const { cursor } = fields(query, [], ["cursor"], {
      cursor: (value) => typeof value === "string" && sendCursor.test(value),
    }) as CrmContactSendQuery;
    return contactSendPage(await this.#call(`/contacts/${contactId}/sends${queryString({ cursor })}`, "GET", 200, options));
  }
  #call(
    suffix: string,
    method: MemberMethod,
    expected: number,
    options: RequestOptions,
    body?: Record<string, unknown>,
    maximumResponseBytes?: number,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const path = this.#transport.v1("/crm" + suffix);
    const text = body === undefined ? undefined : JSON.stringify(body);
    return this.#transport.request(path, method, expected, options, text, idempotencyKey,
      text === undefined ? undefined : bodyBytes, maximumResponseBytes);
  }
  #key(id: string): string {
    check(typeof id === "string" && keyID.test(id));
    return "/ingest-keys/" + id;
  }
  // A profile is addressed by its own id or by an alias the server resolves, so only the
  // identifier shape is checked here and the server decides which profile it names.
  #profile(id: string): string {
    check(typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id));
    return "/profiles/" + id;
  }
}
