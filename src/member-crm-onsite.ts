import { MemberTransport, type MemberMethod } from "./member-transport.js";
import { exact } from "./member-projections.js";
import { queryString } from "./member-query.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";
import { bounded, fields, instant, instantOrNull, named, oneOf, patchFields, record, refuse, segmentID, style } from "./member-crm-shape.js";
import { copy } from "./member-automation-flows-shape.js";
import type * as T from "./member-crm-onsite-types.js";
export type * from "./member-crm-onsite-types.js";

export const onsiteMessageID = /^osm_[0-9a-f]{32}$/;
const formID = /^frm_[0-9a-f]{32}$/;
const bodyBytes = 16384;
const listAnswerBytes = 2 * 1048576;
const count = (value: unknown) => bounded(value, 0, Number.MAX_SAFE_INTEGER);
const https = (value: unknown) => typeof value === "string" && value.length <= 2048 && /^https:\/\/[^\s]+$/.test(value);
const text = (value: unknown, maximum: number) => typeof value === "string" && [...value].length <= maximum;
const placement = oneOf(["MODAL", "BOTTOM_SHEET", "BANNER_TOP", "BANNER_BOTTOM"] as const);
const onsiteState = oneOf(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"] as const);

// shaped reports whether value is a record of exactly the declared members with each one's check,
// the one rule both a request and an answer member is held to.
function shaped(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
  checks: Record<string, (member: unknown) => boolean>,
): value is Record<string, unknown> {
  if (!record(value)) return false;
  const keys = Object.keys(value);
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => (required.includes(key) || optional.includes(key)) && checks[key]?.(value[key]))
  );
}
// The schema's conditional rules (a LINK names its url, a SEGMENT its segment, a timed trigger
// its bound) are the server's to prove; the client holds every member to its declared shape.
const button = (value: unknown) =>
  shaped(value, ["label", "action"], ["url"], {
    label: (label) => named(label, 30),
    action: oneOf(["LINK", "CLOSE"] as const),
    url: https,
  });
const content = (value: unknown) =>
  shaped(value, ["title", "body"], ["image_url", "image_alt", "button", "form_id", "style"], {
    title: (title) => text(title, 80),
    body: (body) => text(body, 500),
    image_url: https,
    image_alt: (alt) => text(alt, 120),
    button,
    form_id: (id) => typeof id === "string" && formID.test(id),
    style,
  });
const pageRule = (value: unknown) =>
  shaped(value, ["match", "value"], [], {
    match: oneOf(["CONTAINS", "EQUALS", "STARTS_WITH"] as const),
    value: (rule) => named(rule, 512),
  });
const targeting = (value: unknown) =>
  shaped(value, ["pages", "audience"], ["segment_id"], {
    pages: (pages) => Array.isArray(pages) && pages.length <= 10 && pages.every(pageRule),
    audience: oneOf(["EVERYONE", "SEGMENT"] as const),
    segment_id: (id) => typeof id === "string" && segmentID.test(id),
  });
const trigger = (value: unknown) =>
  shaped(value, ["kind"], ["seconds", "percent"], {
    kind: oneOf(["ON_LOAD", "AFTER_SECONDS", "SCROLL_PERCENT", "EXIT_INTENT"] as const),
    seconds: (seconds) => bounded(seconds, 1, 600),
    percent: (percent) => bounded(percent, 1, 100),
  });
const frequency = (value: unknown) =>
  shaped(value, ["kind"], ["days"], {
    kind: oneOf(["ONCE_PER_VISITOR", "ONCE_PER_SESSION", "EVERY_N_DAYS"] as const),
    days: (days) => bounded(days, 1, 365),
  });
const flag = (value: unknown) => typeof value === "boolean";
const messageChecks: Record<string, (value: unknown) => boolean> = {
  name: (value) => named(value, 64),
  placement,
  content,
  advertisement: flag,
  targeting,
  trigger,
  frequency,
  dismissible_forever: flag,
  starts_at: instantOrNull,
  ends_at: instantOrNull,
};
const editable = ["advertisement", "targeting", "trigger", "frequency", "dismissible_forever", "starts_at", "ends_at"];

const messageFields = [
  "id", "name", "state", "placement", "content", "advertisement", "targeting", "trigger", "frequency",
  "dismissible_forever", "starts_at", "ends_at", "warnings", "version", "created_at", "updated_at",
];
export function onsiteMessage(value: unknown): T.CrmOnsiteMessage {
  const row = exact(value, messageFields);
  refuse(typeof row.id === "string" && onsiteMessageID.test(row.id) && onsiteState(row.state));
  for (const key of Object.keys(messageChecks)) refuse(messageChecks[key](row[key]));
  refuse(Array.isArray(row.warnings) && row.warnings.every((warning) => warning === "looks_like_advertisement"));
  refuse(bounded(row.version, 1, Number.MAX_SAFE_INTEGER) && instant(row.created_at) && instant(row.updated_at));
  // The checked members are copied onto plain records, as every other projection answers.
  for (const key of ["content", "targeting", "trigger", "frequency", "warnings"]) row[key] = copy(row[key]);
  return row as unknown as T.CrmOnsiteMessage;
}
function resultDay(value: unknown): T.CrmOnsiteResultDay {
  const row = exact(value, ["day", "impressions", "clicks", "form_submissions"]);
  refuse(typeof row.day === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(row.day));
  refuse(count(row.impressions) && count(row.clicks) && count(row.form_submissions));
  return row as unknown as T.CrmOnsiteResultDay;
}
export function onsiteResults(value: unknown, messageId: string): T.CrmOnsiteResults {
  const row = exact(value, [
    "message_id", "impressions", "clicks", "dismissals", "form_submissions", "ctr", "since", "as_of", "days",
  ]);
  refuse(row.message_id === messageId && count(row.impressions) && count(row.clicks));
  refuse(count(row.dismissals) && count(row.form_submissions));
  refuse(row.ctr === null || (typeof row.ctr === "number" && Number.isFinite(row.ctr) && row.ctr >= 0));
  refuse(instant(row.since) && instant(row.as_of) && Array.isArray(row.days) && row.days.length <= 30);
  return { ...(row as unknown as T.CrmOnsiteResults), days: (row.days as unknown[]).map(resultDay) };
}

// MemberCrmOnsite owns head 168's on-site message rows. OWNER, ADMIN and DEVELOPER read; OWNER and
// ADMIN write. Only the create declares an Idempotency-Key, and it is always the caller's; the
// update and the archive name the version the caller read.
export class MemberCrmOnsite {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // COS01
  async list(options: RequestOptions = {}): Promise<T.CrmOnsiteMessageList> {
    const row = exact(await this.#call("/onsite-messages", "GET", 200, options), ["messages"]);
    refuse(Array.isArray(row.messages));
    return { messages: row.messages.map(onsiteMessage) };
  }
  // COS02 (OWNER/ADMIN) creates a DRAFT.
  async create(input: T.CrmOnsiteMessageCreateInput, options: SendOptions): Promise<T.CrmOnsiteMessage> {
    check(visible(options?.idempotencyKey, 128));
    const body = fields(input, ["name", "placement", "content"], editable, messageChecks);
    return onsiteMessage(await this.#call("/onsite-messages", "POST", 201, options, body, options.idempotencyKey));
  }
  // COS03
  async get(messageId: string, options: RequestOptions = {}): Promise<T.CrmOnsiteMessage> {
    const answer = onsiteMessage(await this.#call(this.#message(messageId), "GET", 200, options));
    refuse(answer.id === messageId);
    return answer;
  }
  // COS04 (OWNER/ADMIN) changes at least one member at the version read; state moves it between
  // DRAFT, ACTIVE and PAUSED.
  async update(messageId: string, input: T.CrmOnsiteMessagePatchInput, options: RequestOptions = {}): Promise<T.CrmOnsiteMessage> {
    const body = patchFields(input, ["name", "placement", "content", ...editable, "state"], {
      ...messageChecks,
      state: oneOf(["DRAFT", "ACTIVE", "PAUSED"] as const),
    });
    const answer = onsiteMessage(await this.#call(this.#message(messageId), "PATCH", 200, options, body));
    refuse(answer.id === messageId);
    return answer;
  }
  // COS05 (OWNER/ADMIN) archives the message at the version read; it changes no more.
  async archive(messageId: string, input: { expected_version: number }, options: RequestOptions = {}): Promise<void> {
    const { expected_version } = fields(input, ["expected_version"], [], {
      expected_version: (value) => bounded(value, 1, Number.MAX_SAFE_INTEGER),
    });
    const path = this.#message(messageId) + queryString({ expected_version: expected_version as number });
    await this.#call(path, "DELETE", 204, options);
  }
  // COS06: the SDK's impression, click, dismiss and form-submit counts since the message's creation.
  async results(messageId: string, options: RequestOptions = {}): Promise<T.CrmOnsiteResults> {
    return onsiteResults(await this.#call(this.#message(messageId) + "/results", "GET", 200, options), messageId);
  }
  #call(
    suffix: string,
    method: MemberMethod,
    expected: number,
    options: RequestOptions,
    body?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const path = this.#transport.v1("/crm" + suffix);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const limit = payload === undefined ? undefined : bodyBytes;
    return this.#transport.request(path, method, expected, options, payload, idempotencyKey, limit, listAnswerBytes);
  }
  // Item paths are built only from well-formed ids, so a missing or traversing id can never
  // address the collection or a sibling route instead.
  #message(messageId: string): string {
    check(typeof messageId === "string" && onsiteMessageID.test(messageId));
    return "/onsite-messages/" + messageId;
  }
}
