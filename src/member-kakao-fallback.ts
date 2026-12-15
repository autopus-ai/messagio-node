import { MemberTransport } from "./member-transport.js";
import {
  advertisingCompliance,
  exact,
  identifier,
} from "./member-projections.js";
import {
  count,
  fail,
  flag,
  required,
  rows,
  text,
} from "./member-kakao-catalog-shape.js";
import { KAKAO_CATALOG_REQUEST_BYTES } from "./member-kakao-catalog-types.js";
import { check, segment } from "./validation.js";
import type { RequestOptions } from "./types.js";
import type {
  KakaoFallback,
  KakaoFallbackChannel,
  KakaoFallbackDeletion,
  KakaoFallbackInput,
  KakaoFallbackScope,
  KakaoFallbackSenderUpdate,
  KakaoFallbackSenderUpdateResult,
} from "./member-kakao-fallback-types.js";

export type * from "./member-kakao-fallback-types.js";

const channels: Record<string, true> = { SMS: true, LMS: true, MMS: true };
const scopes: Record<string, true> = { TEMPLATE: true, TEMPLATE_GROUP: true };
/** The declared batch minimum. The scan cap itself is server-side configuration. */
const senderBatchMin = 1;

function imageList(value: unknown): readonly string[] {
  return rows(value).map(required);
}

function fallback(value: unknown): KakaoFallback {
  const row = exact(
    value,
    [
      "id",
      "workspace_id",
      "scope",
      "channel",
      "sender_number",
      "body",
      "advertising",
      // Every read and every acceptance of a configuration carries the computed label
      // state. It is stated, never derived here: this client has the body but not the
      // rule, and a state it invented would disagree with the one the send is judged by.
      "advertising_compliance",
    ],
    [
      "template_id",
      "template_group_key",
      "title",
      "images",
      "unsubscribe_number",
      "unsubscribe_code",
      "company_name",
    ],
  );
  const scope =
    text(row.scope) && scopes[row.scope] ? (row.scope as KakaoFallbackScope) : fail();
  const channel =
    text(row.channel) && channels[row.channel]
      ? (row.channel as KakaoFallbackChannel)
      : fail();
  // A template row names its template and a group row names its group key; a row that named
  // neither, or both, would not identify what it configures.
  const scoped = scope === "TEMPLATE" ? row.template_id : row.template_group_key;
  if (scoped === undefined) fail();
  if (row.template_id !== undefined && row.template_group_key !== undefined) fail();
  const images = row.images === undefined ? undefined : imageList(row.images);
  // Images belong to the MMS fallback alone.
  if (channel !== "MMS" && images !== undefined && images.length > 0) fail();
  return {
    id: identifier(row.id) ? row.id : fail(),
    workspace_id: identifier(row.workspace_id) ? row.workspace_id : fail(),
    scope,
    ...(row.template_id === undefined
      ? {}
      : { template_id: required(row.template_id) }),
    ...(row.template_group_key === undefined
      ? {}
      : { template_group_key: required(row.template_group_key) }),
    channel,
    sender_number: required(row.sender_number),
    body: required(row.body),
    ...(row.title === undefined ? {} : { title: required(row.title) }),
    advertising: flag(row.advertising),
    ...(images === undefined ? {} : { images }),
    ...(row.unsubscribe_number === undefined
      ? {}
      : { unsubscribe_number: required(row.unsubscribe_number) }),
    ...(row.unsubscribe_code === undefined
      ? {}
      : { unsubscribe_code: required(row.unsubscribe_code) }),
    ...(row.company_name === undefined
      ? {}
      : { company_name: required(row.company_name) }),
    advertising_compliance: advertisingCompliance(row.advertising_compliance),
  };
}

// The request body. An omitted optional member stays omitted: the advertising default is the
// server's, and substituting it here would hide which value the caller chose.
function fallbackBody(input: KakaoFallbackInput): string {
  check(!!input && typeof input === "object" && !Array.isArray(input));
  const declared = [
    "channel",
    "sender_number",
    "body",
    "title",
    "advertising",
    "images",
    "unsubscribe_number",
    "unsubscribe_code",
    "company_name",
  ];
  for (const key of Object.keys(input))
    check(declared.includes(key) && input[key as keyof KakaoFallbackInput] !== undefined);
  check(typeof input.channel === "string" && !!channels[input.channel]);
  // The sender-number pattern is server-side configuration carrying the reference's value, so
  // only presence is checked here; inventing a pattern would refuse numbers the server accepts.
  check(typeof input.sender_number === "string" && input.sender_number.length > 0);
  check(typeof input.body === "string" && input.body.length > 0 && input.body.isWellFormed());
  if (input.title !== undefined)
    check(typeof input.title === "string" && input.title.length > 0);
  if (input.advertising !== undefined) check(typeof input.advertising === "boolean");
  if (input.images !== undefined) {
    // Images are MMS-only, and an empty array is not an image list.
    check(input.channel === "MMS" && Array.isArray(input.images) && input.images.length > 0);
    for (const image of input.images)
      check(typeof image === "string" && image.length > 0);
  }
  // The advertising trio is stored and surfaced, never required: a caller may state none, some
  // or all of it, and nothing here refuses a fallback for lacking it.
  for (const name of ["unsubscribe_number", "unsubscribe_code", "company_name"] as const)
    if (input[name] !== undefined)
      check(typeof input[name] === "string" && (input[name] as string).length > 0);
  return JSON.stringify({ fallback: input });
}

/**
 * MemberKakaoFallback speaks the locally reachable half of head 72: the per-template Kakao-to-SMS
 * fallback configuration (KBF09-KBF11) and the batch sender-number update (KBF12).
 *
 * Nothing here sends anything. The fallback fires server-side, once, after result aggregation
 * and only for the failures, and it carries this untemplated body verbatim. The broadcast
 * routes, their pause, resume and terminate, both estimates and the group dispatch and
 * cancellation are credential-blocked vendor calls and are not reachable from this client.
 *
 * No route in this family declares an idempotency key, so none is sent or minted.
 */
export class MemberKakaoFallback {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  /** KBF09. An absent fallback is a 404 from the server, never an empty row invented here. */
  async get(templateID: string, options: RequestOptions = {}): Promise<KakaoFallback> {
    return fallback(
      await this.#transport.request(this.#fallback(templateID), "GET", 200, options),
    );
  }
  /**
   * KBF10: configures or replaces the template's fallback. The body is untemplated and is sent
   * exactly as configured. An omitted advertising flag means true on the server.
   */
  async replace(
    templateID: string,
    input: KakaoFallbackInput,
    options: RequestOptions = {},
  ): Promise<KakaoFallback> {
    return fallback(
      await this.#transport.request(
        this.#fallback(templateID),
        "PUT",
        200,
        options,
        fallbackBody(input),
        undefined,
        KAKAO_CATALOG_REQUEST_BYTES,
      ),
    );
  }
  /** KBF11. The answer says whether a row was actually removed, so a repeat is safe. */
  async remove(
    templateID: string,
    options: RequestOptions = {},
  ): Promise<KakaoFallbackDeletion> {
    const row = exact(
      await this.#transport.request(this.#fallback(templateID), "DELETE", 200, options),
      ["deleted"],
    );
    return { deleted: flag(row.deleted) };
  }
  /**
   * KBF12: points a batch of templates' fallbacks at one sender number. Only templates that
   * already carry a fallback are touched, so the answer counts what was updated rather than
   * what was asked for. The scan cap is the server's configuration.
   */
  async updateSenderNumber(
    input: KakaoFallbackSenderUpdate,
    options: RequestOptions = {},
  ): Promise<KakaoFallbackSenderUpdateResult> {
    check(!!input && typeof input === "object" && !Array.isArray(input));
    check(Object.keys(input).length === 2);
    check(typeof input.sender_number === "string" && input.sender_number.length > 0);
    check(Array.isArray(input.template_ids) && input.template_ids.length >= senderBatchMin);
    const ids = input.template_ids.map((id) => {
      check(typeof id === "string");
      segment(id);
      return id;
    });
    check(new Set(ids).size === ids.length);
    const row = exact(
      await this.#transport.request(
        this.#transport.v1("/kakao/fallback-sender-updates"),
        "POST",
        200,
        options,
        JSON.stringify({ template_ids: ids, sender_number: input.sender_number }),
        undefined,
        KAKAO_CATALOG_REQUEST_BYTES,
      ),
      ["updated"],
    );
    return { updated: count(row.updated) };
  }
  #fallback(templateID: string): string {
    return (
      this.#transport.v1("/kakao/brand-templates/") + segment(templateID) + "/fallback"
    );
  }
}
