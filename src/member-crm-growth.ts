import { MemberTransport, type MemberMethod } from "./member-transport.js";
import { limitOf, queryString } from "./member-query.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import { attributeKey, reservedAttributeKeys, bounded, fields, instant, named, oneOf, patchFields, refuse, stringList } from "./member-crm-shape.js";
import {
  campaignKinds,
  campaignReport,
  goalID,
  form,
  formConsent,
  formFields,
  formText,
  formStyle,
  formID,
  formList,
  points,
  ruleID,
  scoreCondition,
  scorePreview,
  scoreRule,
  scoreRuleList,
  scoreSettings,
  submission,
  submissionCursor,
  submissionPage,
} from "./member-crm-growth-projections.js";
import type * as T from "./member-crm-growth-types.js";
export type * from "./member-crm-growth-types.js";

const submissionPattern = /^fsb_[0-9a-f]{32}$/;

const bodyBytes = 8192;
const formBodyBytes = 32768;
const settingsChecks = {
  decay_points: (value: unknown) => bounded(value, 0, 100000),
  decay_days: (value: unknown) => bounded(value, 1, 365),
  floor: (value: unknown) => bounded(value, -1000000, 1000000),
  ceiling: (value: unknown) => bounded(value, -1000000, 1000000),
};
const formChecks = {
  name: (value: unknown) => named(value),
  fields: formFields,
  style: formStyle,
  consents: (value: unknown) => Array.isArray(value) && value.length <= 5 && value.every((consent) => formConsent(consent, true)),
  allowed_origins: (value: unknown) => stringList(value, 20) && new Set(value).size === value.length,
  turnstile_required: (value: unknown) => typeof value === "boolean",
  state: oneOf(["ACTIVE", "PAUSED", "ARCHIVED"] as const),
};
const formOptional = ["style", "consents", "allowed_origins", "turnstile_required"];

// Validate the portable console document without sending a workspace request.
export function formDraft(input: unknown): { format: "messagio.form.v1"; form: T.CrmFormCreateInput } {
  const value = fields(input, ["name", "fields"], formOptional, formChecks) as T.CrmFormCreateInput;
  const consents = value.consents ?? [];
  const keys = [...value.fields, ...consents].map(item => item.key);
  check(new Set(keys).size === keys.length && new TextEncoder().encode(JSON.stringify(value)).length <= formBodyBytes);
  check(formText(value.name, 64));
  const attributes = new Set<string>();
  for (const field of value.fields) {
    check(formText(field.label, 64) && (field.type === "select") === !!field.options?.length);
    check(!field.options || field.options.every(option => formText(option, 64)));
    if (field.maps_to === "attribute") {
      const key = field.attribute;
      check(field.type !== "phone" && !!key && !reservedAttributeKeys.includes(key) && !attributes.has(key));
      attributes.add(key);
    } else {
      check((field.maps_to === "none" || field.type === field.maps_to) && !field.attribute && !field.personal);
    }
  }
  for (const type of ["email", "phone"]) check(value.fields.filter(f => f.maps_to === type).length <= 1);
  for (const purpose of ["marketing", "email_marketing"]) check(consents.filter(c => c.purpose === purpose).length <= 1);
  for (const c of consents) check(formText(c.text, 2000, true) && !("version" in c));
  for (const origin of value.allowed_origins ?? []) {
    check(/^(https:\/\/(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+|https?:\/\/localhost)(:[0-9]{1,5})?$/.test(origin));
  }
  return { format: "messagio.form.v1", form: value };
}

// MemberCrmGrowth owns head 108's growth rows (CRM37-CRM50). Rules, settings and forms are
// written by OWNER and ADMIN; DEVELOPER reads them, and reads submissions with every value
// masked. Only the two creates declare an Idempotency-Key, and both require the caller's own.
export class MemberCrmGrowth {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // CRM37
  async listScoreRules(options: RequestOptions = {}): Promise<T.CrmScoreRuleList> {
    return scoreRuleList(await this.#call("/score-rules", "GET", 200, options));
  }
  // CRM38 (OWNER/ADMIN). An EVENT rule names an event name id, an ATTRIBUTE rule an attribute key.
  async createScoreRule(input: T.CrmScoreRuleCreateInput, options: SendOptions): Promise<T.CrmScoreRule> {
    check(visible(options?.idempotencyKey, 128));
    const body = fields(input, ["kind", "points"], ["name_id", "attribute_key", "condition"], {
      kind: oneOf(["EVENT", "ATTRIBUTE"] as const),
      points,
      name_id: (value) => bounded(value, 1, 500),
      attribute_key: (value) => typeof value === "string" && attributeKey.test(value),
      condition: scoreCondition,
    });
    check((body.kind === "EVENT") === ("name_id" in body) && (body.kind === "ATTRIBUTE") === ("attribute_key" in body));
    return scoreRule(await this.#call("/score-rules", "POST", 201, options, body, options.idempotencyKey));
  }
  // CRM39 (OWNER/ADMIN). Kind, name and attribute are immutable.
  async updateScoreRule(id: string, input: T.CrmScoreRulePatchInput, options: RequestOptions = {}): Promise<T.CrmScoreRule> {
    const body = patchFields(input, ["condition", "points", "state"], {
      condition: scoreCondition,
      points,
      state: oneOf(["ACTIVE", "ARCHIVED"] as const),
    });
    const answer = scoreRule(await this.#call(this.#rule(id), "PATCH", 200, options, body));
    refuse(answer.id === id);
    return answer;
  }
  // CRM40 (OWNER/ADMIN) archives the rule; its past awards stay.
  async archiveScoreRule(id: string, input: { expected_version: number }, options: RequestOptions = {}): Promise<void> {
    await this.#call(this.#rule(id) + this.#version(input), "DELETE", 204, options);
  }
  // CRM41. A workspace that never configured scoring reads the defaults at version 0.
  async getScoreSettings(options: RequestOptions = {}): Promise<T.CrmScoreSettings> {
    return scoreSettings(await this.#call("/score-settings", "GET", 200, options));
  }
  // CRM42 (OWNER/ADMIN). The first edit names version 0.
  async updateScoreSettings(input: T.CrmScoreSettingsPatchInput, options: RequestOptions = {}): Promise<T.CrmScoreSettings> {
    const body = patchFields(input, Object.keys(settingsChecks), settingsChecks, 0);
    return scoreSettings(await this.#call("/score-settings", "PATCH", 200, options, body));
  }
  // CRM43. The stored score beside a read-only recompute of the profile's retained history.
  async getProfileScore(profileId: string, options: RequestOptions = {}): Promise<T.CrmScorePreview> {
    check(typeof profileId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(profileId));
    return scorePreview(await this.#call(`/profiles/${profileId}/score`, "GET", 200, options));
  }
  // CRM44
  async listForms(options: RequestOptions = {}): Promise<T.CrmFormList> {
    return formList(await this.#call("/forms", "GET", 200, options, undefined, undefined, 1_048_576));
  }
  // CRM45 (OWNER/ADMIN). Consent versions are the server's; a version sent here is ignored.
  async createForm(input: T.CrmFormCreateInput, options: SendOptions): Promise<T.CrmForm> {
    check(visible(options?.idempotencyKey, 128));
    const body = fields(input, ["name", "fields"], formOptional, formChecks);
    return form(await this.#call("/forms", "POST", 201, options, body, options.idempotencyKey));
  }
  // CRM46
  async getForm(id: string, options: RequestOptions = {}): Promise<T.CrmForm> {
    const answer = form(await this.#call(this.#form(id), "GET", 200, options));
    refuse(answer.id === id);
    return answer;
  }
  // CRM47 (OWNER/ADMIN). A changed consent text takes the next version.
  async updateForm(id: string, input: T.CrmFormPatchInput, options: RequestOptions = {}): Promise<T.CrmForm> {
    const body = patchFields(input, ["name", "fields", ...formOptional, "state"], formChecks);
    const answer = form(await this.#call(this.#form(id), "PATCH", 200, options, body));
    refuse(answer.id === id);
    return answer;
  }
  // CRM48 (OWNER/ADMIN) archives the form; its submissions stay as evidence.
  async archiveForm(id: string, input: { expected_version: number }, options: RequestOptions = {}): Promise<void> {
    await this.#call(this.#form(id) + this.#version(input), "DELETE", 204, options);
  }
  // CRM49. Newest first, 50 per page; values are masked for DEVELOPER.
  async listFormSubmissions(id: string, query: T.CrmFormSubmissionQuery = {}, options: RequestOptions = {}): Promise<T.CrmFormSubmissionPage> {
    const { cursor } = fields(query, [], ["cursor"], {
      cursor: (value) => typeof value === "string" && submissionCursor.test(value),
    }) as T.CrmFormSubmissionQuery;
    const path = this.#form(id) + "/submissions" + queryString({ cursor });
    return submissionPage(await this.#call(path, "GET", 200, options, undefined, undefined, 1_048_576));
  }
  // CRM51 (OWNER/ADMIN). Links a submission whose number already belonged to a contact to that
  // contact, or dismisses the match; a checked marketing box then asks the person to confirm.
  // target "email" decides the email match instead (an address another profile holds): linking
  // merges nothing and, when the email_marketing box was checked, sends the confirmation email.
  async reviewFormSubmission(id: string, submissionID: string, input: T.CrmFormSubmissionReview,
    options: RequestOptions = {}): Promise<T.CrmFormSubmission> {
    check(typeof submissionID === "string" && submissionPattern.test(submissionID));
    const body = fields(input, ["resolution"], ["target"], {
      resolution: oneOf(["LINK", "DISMISS"] as const),
      target: oneOf(["contact", "email"] as const),
    });
    const answer = submission(await this.#call(this.#form(id) + "/submissions/" + submissionID + "/review", "POST", 200, options, body));
    refuse(answer.id === submissionID);
    return answer;
  }
  // CRM50. Omitted bounds are the server's (the last 30 days, 7-day attribution, 20 sends).
  async campaignMetrics(query: T.CrmCampaignQuery = {}, options: RequestOptions = {}): Promise<T.CrmCampaignReport> {
    const checked = fields(query, [], ["kind", "from", "to", "conversion_name_id", "goal_id", "window_days", "limit"], {
      kind: oneOf(campaignKinds),
      from: instant,
      to: instant,
      conversion_name_id: (value) => bounded(value, 1, 500),
      goal_id: (value) => typeof value === "string" && goalID.test(value),
      window_days: (value) => bounded(value, 1, 30),
      limit: (value) => limitOf(value, 50) !== undefined,
    }) as T.CrmCampaignQuery;
    const search = queryString({ kind: checked.kind, from: checked.from, to: checked.to,
      conversion_name_id: checked.conversion_name_id, goal_id: checked.goal_id, window_days: checked.window_days,
      limit: checked.limit });
    return campaignReport(await this.#call("/campaigns" + search, "GET", 200, options, undefined, undefined, 1_048_576));
  }
  #call(
    suffix: string,
    method: MemberMethod,
    expected: number,
    options: RequestOptions,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
    maximumResponseBytes?: number,
  ): Promise<unknown> {
    const path = this.#transport.v1("/crm" + suffix);
    const text = body === undefined ? undefined : JSON.stringify(body);
    const limit = text === undefined ? undefined : suffix.startsWith("/forms") ? formBodyBytes : bodyBytes;
    return this.#transport.request(path, method, expected, options, text, idempotencyKey, limit, maximumResponseBytes);
  }
  #version(input: { expected_version: number }): string {
    const { expected_version } = fields(input, ["expected_version"], [], {
      expected_version: (value) => Number.isSafeInteger(value) && Number(value) >= 1,
    });
    return queryString({ expected_version: expected_version as number });
  }
  #rule(id: string): string {
    check(typeof id === "string" && ruleID.test(id));
    return "/score-rules/" + id;
  }
  #form(id: string): string {
    check(typeof id === "string" && formID.test(id));
    return "/forms/" + id;
  }
}
