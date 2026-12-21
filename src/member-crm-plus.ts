import { MemberTransport, type MemberMethod } from "./member-transport.js";
import { queryString, type QueryValue } from "./member-query.js";
import { check } from "./validation.js";
import type { RequestOptions } from "./types.js";
import { bounded, fields, profileID, record, segmentID, tagID } from "./member-crm-shape.js";
import {
  agentLimits,
  agentSettings,
  approvalModes,
  conversionGoal,
  conversionGoalList,
  eventName,
  frequencyPolicy,
  frequencyWindow,
  goalID,
  goalSources,
  profileTagLink,
  profileTagList,
  tagProfilesResult,
  touchChannel,
  touchPage,
} from "./member-crm-plus-projections.js";
import type {
  CrmAgentSettings,
  CrmAgentSettingsInput,
  CrmConversionGoal,
  CrmConversionGoalCreateInput,
  CrmConversionGoalList,
  CrmConversionGoalPatchInput,
  CrmFrequencyPolicy,
  CrmFrequencyPolicyInput,
  CrmProfileTagLink,
  CrmProfileTagList,
  CrmTagProfilesInput,
  CrmTagProfilesResult,
  CrmTouchPage,
  CrmTouchQuery,
} from "./member-crm-plus-types.js";
import {
  behaviorReport,
  growthSummary,
  eventPaths,
  type CrmGrowthSummary,
  type CrmEventPaths,
  type CrmBehaviorQuery,
  type CrmBehaviorReport,
  repurchaseCohort,
  segmentSizeChanges,
  segmentSizeHistory,
  type CrmRepurchaseCohort,
  type CrmRepurchaseCohortQuery,
  type CrmSegmentSizeChanges,
  type CrmSegmentSizeHistory,
  type CrmSegmentSizeHistoryQuery,
} from "./member-crm-insights.js";
export type * from "./member-crm-plus-types.js";
export type * from "./member-crm-insights.js";

// The registry's request ceiling of the largest CRM plus JSON body (CRM55, 64 KiB).
const bodyBytes = 65536;
const answerBytes = 262144;
const maxProfileIDs = 1000;
const anyVersion = (value: unknown) => bounded(value, 0, Number.MAX_SAFE_INTEGER);
const property = (value: unknown) => typeof value === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(value);

// rules checks a frequency policy's rules: at most eight, each ["all"] alone or distinct touch
// channels, a max of 1 to 100 per window and hours only on a rolling window. The server proves
// the rest (duplicates, byte size) and answers policy_invalid with its issues.
function rules(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > 8) return false;
  return value.every((row) => {
    if (!record(row) || !Object.keys(row).every((key) => ["channels", "max", "window", "hours"].includes(key)))
      return false;
    const channels = row.channels;
    const named =
      Array.isArray(channels) &&
      channels.length >= 1 &&
      new Set(channels).size === channels.length &&
      ((channels.length === 1 && channels[0] === "all") || channels.every((one) => touchChannel(one)));
    const rolling = row.window === "rolling_hours";
    return (
      named &&
      bounded(row.max, 1, 100) &&
      frequencyWindow(row.window) &&
      (rolling ? bounded(row.hours, 1, 168) : row.hours === undefined)
    );
  });
}
const goalChecks = {
  event_name: (value: unknown) => typeof value === "string" && eventName.test(value),
  window_days: (value: unknown) => bounded(value, 1, 30),
  revenue_property: property,
  currency_property: property,
  sources: goalSources,
  state: (value: unknown) => value === "ACTIVE" || value === "ARCHIVED",
  version: (value: unknown) => bounded(value, 1, Number.MAX_SAFE_INTEGER),
};
const goalMembers = ["event_name", "window_days", "revenue_property", "currency_property", "sources"];

// MemberCrmPlus owns head 119's CRM member rows: profile tags (CRM52-CRM55), the frequency
// policy (CRM64/CRM65), a profile's touches (CRM70), conversion goals (CRM66-CRM69) and the agent
// guardrails (CRM71/CRM72), and head 166's insight reads (CRM75-CRM77). No row takes an
// Idempotency-Key: the tag writes are idempotent by state, a retried goal create answers
// goal_exists, and every other write names the version the caller read, which this client never
// fills in.
export class MemberCrmPlus {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // CRM52: the profile's tags and, flagged via_contact, its linked contact's.
  async listProfileTags(profileId: string, options: RequestOptions = {}): Promise<CrmProfileTagList> {
    return profileTagList(await this.#call(this.#profile(profileId) + "/tags", "GET", 200, options));
  }
  // CRM53 is a put with an empty body; a second put answers the same link.
  async tagProfile(profileId: string, tagId: string, options: RequestOptions = {}): Promise<CrmProfileTagLink> {
    const path = this.#profile(profileId) + "/tags/" + this.#tagID(tagId);
    return profileTagLink(await this.#call(path, "PUT", 200, options, {}), tagId);
  }
  // CRM54 answers 204 also when the tag was not on the profile.
  async untagProfile(profileId: string, tagId: string, options: RequestOptions = {}): Promise<void> {
    await this.#call(this.#profile(profileId) + "/tags/" + this.#tagID(tagId), "DELETE", 204, options);
  }
  // CRM55 adds or removes one tag on up to 1000 profiles.
  async tagProfiles(tagId: string, input: CrmTagProfilesInput, options: RequestOptions = {}): Promise<CrmTagProfilesResult> {
    const body = fields(input, ["action", "profile_ids"], [], {
      action: (value) => value === "add" || value === "remove",
      profile_ids: (value) =>
        Array.isArray(value) &&
        value.length >= 1 &&
        value.length <= maxProfileIDs &&
        value.every((id) => typeof id === "string" && profileID.test(id)),
    });
    const path = "/tags/" + this.#tagID(tagId) + "/profiles";
    return tagProfilesResult(await this.#call(path, "POST", 200, options, body));
  }
  // CRM64, with today's counters when they answer in time.
  async getFrequencyPolicy(options: RequestOptions = {}): Promise<CrmFrequencyPolicy> {
    return frequencyPolicy(await this.#call("/frequency-policy", "GET", 200, options));
  }
  // CRM65 replaces the policy at the version read (0 saves the first one); OWNER and ADMIN only.
  async updateFrequencyPolicy(input: CrmFrequencyPolicyInput, options: RequestOptions = {}): Promise<CrmFrequencyPolicy> {
    const body = fields(input, ["enabled", "rules", "apply_to_api", "version"], [], {
      enabled: (value) => typeof value === "boolean",
      rules,
      apply_to_api: (value) => typeof value === "boolean",
      version: anyVersion,
    });
    return frequencyPolicy(await this.#call("/frequency-policy", "PUT", 200, options, body));
  }
  // CRM70: the profile's touches across channels, newest first; pass next_cursor back as cursor.
  async listProfileTouches(profileId: string, query: CrmTouchQuery = {}, options: RequestOptions = {}): Promise<CrmTouchPage> {
    const stated = fields(query, [], ["limit", "cursor", "channel"], {
      limit: (value) => bounded(value, 1, 100),
      cursor: (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,512}$/.test(value),
      channel: touchChannel,
    });
    const path = this.#profile(profileId) + "/touches" + queryString(stated as Record<string, QueryValue>);
    return touchPage(await this.#call(path, "GET", 200, options));
  }
  // CRM66
  async listConversionGoals(options: RequestOptions = {}): Promise<CrmConversionGoalList> {
    return conversionGoalList(await this.#call("/conversion-goals", "GET", 200, options));
  }
  // CRM67. One ACTIVE goal per event: a retried create answers 409 goal_exists.
  async createConversionGoal(input: CrmConversionGoalCreateInput, options: RequestOptions = {}): Promise<CrmConversionGoal> {
    const body = fields(input, ["event_name"], goalMembers.slice(1), goalChecks);
    return conversionGoal(await this.#call("/conversion-goals", "POST", 201, options, body));
  }
  // CRM68
  async getConversionGoal(goalId: string, options: RequestOptions = {}): Promise<CrmConversionGoal> {
    return conversionGoal(await this.#call(this.#goal(goalId), "GET", 200, options));
  }
  // CRM69 changes at least one member at the version read; state ARCHIVED retires the goal.
  async updateConversionGoal(
    goalId: string,
    input: CrmConversionGoalPatchInput,
    options: RequestOptions = {},
  ): Promise<CrmConversionGoal> {
    const body = fields(input, ["version"], [...goalMembers, "state"], goalChecks);
    check(Object.keys(body).length >= 2);
    return conversionGoal(await this.#call(this.#goal(goalId), "PATCH", 200, options, body));
  }
  // CRM71
  async getAgentSettings(options: RequestOptions = {}): Promise<CrmAgentSettings> {
    return agentSettings(await this.#call("/agent-settings", "GET", 200, options));
  }
  // CRM72 replaces every setting at the version read (0 saves the first row); OWNER and ADMIN only.
  async updateAgentSettings(input: CrmAgentSettingsInput, options: RequestOptions = {}): Promise<CrmAgentSettings> {
    const checks: Record<string, (value: unknown) => boolean> = {
      activation_requires_approval: approvalModes,
      version: anyVersion,
    };
    for (const [key, maximum] of Object.entries(agentLimits)) checks[key] = (value) => bounded(value, 0, maximum);
    const body = fields(input, Object.keys(checks), [], checks);
    return agentSettings(await this.#call("/agent-settings", "PUT", 200, options, body));
  }
  async getGrowthSummary(options: RequestOptions = {}): Promise<CrmGrowthSummary> {
    return growthSummary(await this.#call("/insights/growth", "GET", 200, options));
  }
  async getEventPaths(eventId: number, options: RequestOptions = {}): Promise<CrmEventPaths> {
    check(bounded(eventId, 1, 500));
    return eventPaths(await this.#call("/insights/paths", "POST", 200, options, { event_id: eventId }));
  }
  // CRM79 reads aggregate counts over completed KST days. A zero goal omits the funnel.
  async getBehaviorReport(input: CrmBehaviorQuery, options: RequestOptions = {}): Promise<CrmBehaviorReport> {
    const body = fields(input, ["event_id", "step_id", "goal_id", "hours"], [], {
      event_id: (value) => bounded(value, 1, 500),
      step_id: (value) => bounded(value, 0, 500),
      goal_id: (value) => bounded(value, 0, 500),
      hours: (value) => value === 24 || value === 168,
    });
    check(body.event_id !== body.goal_id);
    check(body.step_id === 0 || (body.goal_id !== 0 && body.step_id !== body.event_id && body.step_id !== body.goal_id));
    return behaviorReport(await this.#call("/insights/behavior", "POST", 200, options, body));
  }
  // CRM75: buyers by the KST month of their first order.paid and their later repurchases over
  // the last months months (1-12, the server defaults to 6).
  async getRepurchaseCohort(query: CrmRepurchaseCohortQuery = {}, options: RequestOptions = {}): Promise<CrmRepurchaseCohort> {
    const { months } = fields(query, [], ["months"], { months: (value) => bounded(value, 1, 12) });
    const path = "/insights/repurchase-cohort" + queryString({ months: months as number | undefined });
    return repurchaseCohort(await this.#call(path, "GET", 200, options));
  }
  // CRM76: one segment's daily size over the last days KST days (1-90, the server defaults to 30),
  // oldest first; a day the size pass did not count is absent.
  async getSegmentSizeHistory(
    segmentId: string,
    query: CrmSegmentSizeHistoryQuery = {},
    options: RequestOptions = {},
  ): Promise<CrmSegmentSizeHistory> {
    check(typeof segmentId === "string" && segmentID.test(segmentId));
    const { days } = fields(query, [], ["days"], { days: (value) => bounded(value, 1, 90) });
    const path = "/segments/" + segmentId + "/size-history" + queryString({ days: days as number | undefined });
    return segmentSizeHistory(await this.#call(path, "GET", 200, options), segmentId);
  }
  // CRM77: every active segment's latest size beside the size seven days before.
  async listSegmentSizeChanges(options: RequestOptions = {}): Promise<CrmSegmentSizeChanges> {
    return segmentSizeChanges(await this.#call("/insights/segment-sizes", "GET", 200, options));
  }
  #call(
    suffix: string,
    method: MemberMethod,
    expected: number,
    options: RequestOptions,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    const path = this.#transport.v1("/crm" + suffix);
    const text = body === undefined ? undefined : JSON.stringify(body);
    return this.#transport.request(path, method, expected, options, text, undefined, bodyBytes, answerBytes);
  }
  // Item paths are built only from well-formed ids, so a missing or traversing id can never
  // address the collection or a sibling route instead.
  #profile(profileId: string): string {
    check(typeof profileId === "string" && profileID.test(profileId));
    return "/profiles/" + profileId;
  }
  #tagID(tagId: string): string {
    check(typeof tagId === "string" && tagID.test(tagId));
    return tagId;
  }
  #goal(goalId: string): string {
    check(typeof goalId === "string" && goalID.test(goalId));
    return "/conversion-goals/" + goalId;
  }
}
