import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { cursor, exact, identifier, instant } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import type {
  AutomationEventClaim,
  AutomationEventResult,
  AutomationEventSettlement,
  AutomationExclusion,
  AutomationExclusionList,
  AutomationExclusionQuery,
  AutomationExclusionRelease,
  AutomationFeatureKey,
  AutomationPreview,
  AutomationPreviewTarget,
  AutomationRoutine,
  AutomationRoutineList,
  AutomationRoutineSetting,
  AutomationUnsubscribeEvent,
  AutomationUnsubscribeLink,
} from "./member-automation-types.js";

export type * from "./member-automation-types.js";

// The offered catalog is a closed enum in the contract: a caller's key is validated against it
// before any path is framed, and no key is ever defaulted.
export const automationFeatureKeys: readonly AutomationFeatureKey[] = [
  "BLOCKLIST_REGISTERED", "CONSENT_REGISTERED", "CONSENT_REEXPIRE_2Y",
];
// The claim vocabulary and the settlement vocabulary are closed in the contract. An excluded
// recipient, a disabled routine and a foreign workspace are three separate claims, so a caller
// can tell them apart without reading prose.
export const automationEventClaims: readonly AutomationEventClaim[] = [
  "ACCEPTED", "ROUTINE_DISABLED", "AUTHORITY_LAPSED", "SENDER_UNUSABLE",
  "RECIPIENT_FOREIGN", "RECIPIENT_EXCLUDED", "RECIPIENT_OFF", "RECENTLY_NOTIFIED",
];
export const automationEventSettlements: readonly AutomationEventSettlement[] = [
  "NOTIFIED", "SEND_REFUSED", "OUTCOME_UNKNOWN",
];

const featureKey = (value: unknown): value is AutomationFeatureKey =>
  automationFeatureKeys.includes(value as AutomationFeatureKey);
const bounded = (value: unknown, min: number, max: number): value is number =>
  Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.isWellFormed();
const mask = (value: unknown): value is string =>
  typeof value === "string" && /^\+[0-9]+\*{2,}[0-9]{4}$/.test(value);
const recipient = (value: unknown): value is string =>
  typeof value === "string" && /^\+[1-9][0-9]{7,14}$/.test(value);
// sound guards a projected field: a value this client cannot describe is protocol drift, never
// a coerced or defaulted value.
function sound(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}

// The routine body carries the copy the member authored and the sender they own. The server
// rejects one without the other, so a half-authored routine never leaves the client.
function settingBody(input: AutomationRoutineSetting): string {
  check(!!input && typeof input === "object");
  check(typeof input.enabled === "boolean");
  check(bounded(input.weekdays, 1, 127));
  check(bounded(input.send_hour, 8, 20));
  check(bounded(input.expected_version, 0, Number.MAX_SAFE_INTEGER));
  check((input.sender_id === undefined) === (input.body === undefined));
  const framed: Record<string, unknown> = { enabled: input.enabled };
  if (input.sender_id !== undefined) {
    check(identifier(input.sender_id));
    check(text(input.body, 2000));
    framed.sender_id = input.sender_id;
    framed.body = input.body;
  }
  framed.weekdays = input.weekdays;
  framed.send_hour = input.send_hour;
  framed.expected_version = input.expected_version;
  return JSON.stringify(framed);
}

function routine(value: unknown, expected?: AutomationFeatureKey): AutomationRoutine {
  const row = exact(value, ["feature_key", "enabled", "weekdays", "send_hour", "version"],
    ["sender_id", "body"]);
  sound(featureKey(row.feature_key));
  sound(expected === undefined || row.feature_key === expected);
  sound(typeof row.enabled === "boolean");
  sound(bounded(row.weekdays, 1, 127));
  sound(bounded(row.send_hour, 8, 20));
  sound(bounded(row.version, 0, Number.MAX_SAFE_INTEGER));
  const projected: AutomationRoutine = {
    feature_key: row.feature_key as AutomationFeatureKey,
    enabled: row.enabled as boolean,
    weekdays: row.weekdays as number,
    send_hour: row.send_hour as number,
    version: row.version as number,
  };
  if (Object.hasOwn(row, "sender_id")) {
    sound(identifier(row.sender_id));
    projected.sender_id = row.sender_id as string;
  }
  if (Object.hasOwn(row, "body")) {
    sound(text(row.body, 2000));
    projected.body = row.body as string;
  }
  return projected;
}

function exclusion(value: unknown): AutomationExclusion {
  const row = exact(value, ["exclusion_id", "recipient_mask", "source", "state", "version",
    "created_at"]);
  sound(identifier(row.exclusion_id));
  sound(mask(row.recipient_mask));
  sound(row.source === "MEMBER" || row.source === "PUBLIC_TOKEN");
  sound(row.state === "ACTIVE");
  sound(bounded(row.version, 1, Number.MAX_SAFE_INTEGER));
  sound(instant(row.created_at));
  return {
    exclusion_id: row.exclusion_id as string,
    recipient_mask: row.recipient_mask as string,
    source: row.source as AutomationExclusion["source"],
    state: "ACTIVE",
    version: row.version as number,
    created_at: row.created_at as string,
  };
}

function target(value: unknown): AutomationPreviewTarget {
  const row = exact(value, ["recipient_id", "recipient_mask", "decision"],
    ["last_notified_at"]);
  sound(identifier(row.recipient_id));
  sound(mask(row.recipient_mask));
  sound(row.decision === "PENDING" || row.decision === "DISABLED" ||
    row.decision === "EXCLUDED" || row.decision === "RECENTLY_NOTIFIED");
  const projected: AutomationPreviewTarget = {
    recipient_id: row.recipient_id as string,
    recipient_mask: row.recipient_mask as string,
    decision: row.decision as AutomationPreviewTarget["decision"],
  };
  if (Object.hasOwn(row, "last_notified_at")) {
    sound(instant(row.last_notified_at));
    projected.last_notified_at = row.last_notified_at as string;
  }
  return projected;
}

// MemberAutomation speaks the automation routine and exclusion routes. Every write takes the
// caller's idempotency key and, where the route declares it, the caller's expected version.
export class MemberAutomation {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async listRoutines(options: RequestOptions = {}): Promise<AutomationRoutineList> {
    const answer = await this.#transport.request(
      this.#transport.v1("/automation-routines"), "GET", 200, options);
    const body = exact(answer, ["routines"]);
    sound(Array.isArray(body.routines) && body.routines.length === 3);
    return { routines: (body.routines as unknown[]).map((row) => routine(row)) };
  }
  async setRoutine(key: AutomationFeatureKey, setting: AutomationRoutineSetting,
    options: SendOptions): Promise<AutomationRoutine> {
    check(featureKey(key));
    check(visible(options?.idempotencyKey, 128));
    const framed = settingBody(setting);
    const answer = await this.#transport.request(
      this.#transport.v1("/automation-routines/" + segment(key)), "POST", 200, options,
      framed, options.idempotencyKey);
    return routine(answer, key);
  }
  async listExclusions(query: AutomationExclusionQuery = {},
    options: RequestOptions = {}): Promise<AutomationExclusionList> {
    check(!!query && typeof query === "object" &&
      Object.keys(query).every((key) => key === "limit" || key === "cursor"));
    check(query.cursor === undefined || cursor(query.cursor));
    const search = queryString({ limit: limitOf(query.limit, 100), cursor: query.cursor });
    const answer = await this.#transport.request(
      this.#transport.v1("/automation-exclusions" + search), "GET", 200, options);
    const body = exact(answer, ["exclusions"], ["next_cursor"]);
    sound(Array.isArray(body.exclusions) && body.exclusions.length <= 100);
    const page: AutomationExclusionList = {
      exclusions: (body.exclusions as unknown[]).map(exclusion),
    };
    if (Object.hasOwn(body, "next_cursor")) {
      sound(cursor(body.next_cursor));
      page.next_cursor = body.next_cursor as string;
    }
    return page;
  }
  async createExclusion(number: string, options: SendOptions): Promise<AutomationExclusion> {
    check(recipient(number));
    check(visible(options?.idempotencyKey, 128));
    const answer = await this.#transport.request(
      this.#transport.v1("/automation-exclusions"), "POST", 201, options,
      JSON.stringify({ recipient: number }), options.idempotencyKey);
    return exclusion(answer);
  }
  async releaseExclusion(exclusionID: string, expectedVersion: number,
    options: SendOptions): Promise<AutomationExclusionRelease> {
    check(identifier(exclusionID));
    check(bounded(expectedVersion, 1, Number.MAX_SAFE_INTEGER));
    check(visible(options?.idempotencyKey, 128));
    const answer = await this.#transport.request(
      this.#transport.v1("/automation-exclusions/" + segment(exclusionID) + "/release"),
      "POST", 200, options, JSON.stringify({ expected_version: expectedVersion }),
      options.idempotencyKey);
    const row = exact(answer, ["exclusion_id", "version", "state"]);
    sound(identifier(row.exclusion_id) && row.exclusion_id === exclusionID);
    sound(bounded(row.version, 2, Number.MAX_SAFE_INTEGER));
    sound(row.state === "RELEASED");
    return {
      exclusion_id: row.exclusion_id as string,
      version: row.version as number,
      state: "RELEASED",
    };
  }
  async createExclusionLinks(number: string,
    options: SendOptions): Promise<AutomationUnsubscribeLink> {
    check(recipient(number));
    check(visible(options?.idempotencyKey, 128));
    const answer = await this.#transport.request(
      this.#transport.v1("/automation-exclusions/links"), "POST", 200, options,
      JSON.stringify({ recipient: number }), options.idempotencyKey);
    const row = exact(answer, ["token", "expires_at"]);
    sound(text(row.token, 512));
    sound(instant(row.expires_at));
    return { token: row.token as string, expires_at: row.expires_at as string };
  }
  // pendingPreview reports what the next run would consider. It changes nothing, so its answer
  // must never be presented as having sent anything.
  async pendingPreview(key: AutomationFeatureKey,
    options: RequestOptions = {}): Promise<AutomationPreview> {
    check(featureKey(key));
    const answer = await this.#transport.request(
      this.#transport.v1("/automation-routines/" + segment(key) + "/pending-preview"),
      "GET", 200, options);
    const row = exact(answer, ["feature_key", "enabled", "pending", "targets"], ["next_at"]);
    sound(row.feature_key === key);
    sound(typeof row.enabled === "boolean");
    sound(bounded(row.pending, 0, 10));
    sound(Array.isArray(row.targets) && row.targets.length <= 10);
    const preview: AutomationPreview = {
      feature_key: key,
      enabled: row.enabled as boolean,
      pending: row.pending as number,
      targets: (row.targets as unknown[]).map(target),
    };
    if (Object.hasOwn(row, "next_at")) {
      sound(instant(row.next_at));
      preview.next_at = row.next_at as string;
    }
    return preview;
  }
  // deliverUnsubscribeEvent hands one inbound unsubscribe event to the named routine. The
  // answer names the routine's claim on the event, what an accepted claim then settled, and
  // whether this exact event identity had already been delivered. The server's identity is the
  // idempotency: a duplicate delivery answers a replay, so this client reports that replay and
  // never re-sends anything on the caller's behalf.
  async deliverUnsubscribeEvent(key: AutomationFeatureKey,
    event: AutomationUnsubscribeEvent, options: SendOptions): Promise<AutomationEventResult> {
    check(featureKey(key));
    check(!!event && typeof event === "object" && Object.keys(event).length === 3);
    check(identifier(event.event_id));
    check(recipient(event.recipient));
    check(instant(event.occurred_at));
    check(visible(options?.idempotencyKey, 128));
    const answer = await this.#transport.request(
      this.#transport.v1("/automation-routines/" + segment(key) + "/events"), "POST", 200,
      options, JSON.stringify({
        event_id: event.event_id, recipient: event.recipient, occurred_at: event.occurred_at,
      }), options.idempotencyKey);
    const row = exact(answer, ["event_id", "claim", "replay"], ["settled", "notice_id"]);
    sound(row.event_id === event.event_id);
    sound(automationEventClaims.includes(row.claim as AutomationEventClaim));
    sound(typeof row.replay === "boolean");
    const result = {
      event_id: event.event_id,
      claim: row.claim as AutomationEventClaim,
      replay: row.replay as boolean,
    } as AutomationEventResult;
    if (Object.hasOwn(row, "settled")) {
      sound(automationEventSettlements.includes(row.settled as AutomationEventSettlement));
      result.settled = row.settled as AutomationEventSettlement;
    }
    if (Object.hasOwn(row, "notice_id")) {
      sound(text(row.notice_id, 128));
      result.notice_id = row.notice_id as string;
    }
    return result;
  }
}
