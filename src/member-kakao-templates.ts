import { MsgmcpError } from "./errors.js";
import { MemberTransport } from "./member-transport.js";
import { exact, version } from "./member-projections.js";
import { limitOf, queryString } from "./member-query.js";
import { check, segment, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";

// KKT01 and KKT02 administer already persisted DELETED Kakao templates. The trash read is
// closed to DELETED rows and restore is a local transition at an exact version: no provider
// un-delete is attempted or claimed here.
export type KakaoTemplateState =
  | "NEED_REVIEW"
  | "IN_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "DORMANT"
  | "DELETED";
export type KakaoTemplateProviderMode = "LIVE" | "SYNTHETIC";
export type KakaoTemplateResultStatus =
  | "UNKNOWN"
  | "SUCCEEDED"
  | "REJECTED"
  | "PARTIAL";

export interface KakaoTemplateContent {
  readonly name: string;
  readonly body: string;
  readonly category_code: string;
}
export interface KakaoTemplateRow {
  readonly id: string;
  readonly profile_id: string;
  readonly template_code: string;
  readonly content: KakaoTemplateContent;
  readonly state: KakaoTemplateState;
  readonly provider_mode: KakaoTemplateProviderMode;
  readonly version: number;
}
export interface KakaoTemplateTrashRow extends KakaoTemplateRow {
  readonly state: "DELETED";
}
export interface KakaoTemplateTrashQuery {
  readonly limit?: number;
  readonly cursor?: string;
}
export interface KakaoTemplateTrashPage {
  readonly templates: readonly KakaoTemplateTrashRow[];
  readonly next_cursor?: string;
}
export interface KakaoTemplateRestoreInput {
  readonly expected_version: number;
}
export interface KakaoTemplateEffects {
  readonly created: boolean;
  readonly updated: boolean;
  readonly review_requested: boolean;
  readonly review_canceled: boolean;
  readonly provider_removed: boolean;
  readonly local_removed: boolean;
  readonly local_restored: boolean;
}
export interface KakaoTemplateRestoreResult {
  readonly status: KakaoTemplateResultStatus;
  readonly template?: KakaoTemplateRow;
  readonly effects: KakaoTemplateEffects;
  readonly replayed: boolean;
}

const states: readonly KakaoTemplateState[] = [
  "NEED_REVIEW",
  "IN_REVIEW",
  "APPROVED",
  "REJECTED",
  "DORMANT",
  "DELETED",
];
const statuses: readonly KakaoTemplateResultStatus[] = [
  "UNKNOWN",
  "SUCCEEDED",
  "REJECTED",
  "PARTIAL",
];
const effectKeys: readonly (keyof KakaoTemplateEffects)[] = [
  "created",
  "updated",
  "review_requested",
  "review_canceled",
  "provider_removed",
  "local_removed",
  "local_restored",
];
const fail = (): never => {
  throw new MsgmcpError("protocol");
};
// The contract admits non-ASCII template text, so only the declared length and the server's
// control-character rule are enforced; no value is rewritten or trimmed.
const text = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= max &&
  value.isWellFormed() &&
  // eslint-disable-next-line no-control-regex
  !/[\u0000-\u001f\u007f]/.test(value);

function content(value: unknown): KakaoTemplateContent {
  const row = exact(value, ["name", "body", "category_code"]);
  if (
    !text(row.name, 800) ||
    !text(row.body, 4096) ||
    !text(row.category_code, 32)
  )
    return fail();
  return row as unknown as KakaoTemplateContent;
}
function template(
  value: unknown,
  profileID: string,
  state?: "DELETED",
): KakaoTemplateRow {
  const row = exact(value, [
    "id",
    "profile_id",
    "template_code",
    "content",
    "state",
    "provider_mode",
    "version",
  ]);
  if (
    !visible(row.id, 128) ||
    row.profile_id !== profileID ||
    !text(row.template_code, 128) ||
    !states.includes(row.state as KakaoTemplateState) ||
    (state !== undefined && row.state !== state) ||
    (row.provider_mode !== "LIVE" && row.provider_mode !== "SYNTHETIC") ||
    !version(row.version)
  )
    return fail();
  row.content = content(row.content);
  return row as unknown as KakaoTemplateRow;
}
function trashPage(
  value: unknown,
  profileID: string,
  limit: number | undefined,
): KakaoTemplateTrashPage {
  const page = exact(value, ["templates"], ["next_cursor"]);
  if (!Array.isArray(page.templates) || page.templates.length > (limit ?? 100))
    return fail();
  const seen = new Set<string>();
  page.templates = page.templates.map((row) => {
    const item = template(row, profileID, "DELETED");
    if (seen.has(item.id)) return fail();
    seen.add(item.id);
    return item;
  });
  if (page.next_cursor !== undefined && !text(page.next_cursor, 2048))
    return fail();
  return page as unknown as KakaoTemplateTrashPage;
}
function effects(value: unknown): KakaoTemplateEffects {
  const row = exact(value, effectKeys);
  if (effectKeys.some((key) => typeof row[key] !== "boolean")) return fail();
  return row as unknown as KakaoTemplateEffects;
}
function restoreResult(
  value: unknown,
  profileID: string,
  templateID: string,
): KakaoTemplateRestoreResult {
  const row = exact(
    value,
    ["status", "effects", "replayed"],
    ["template"],
  );
  if (
    !statuses.includes(row.status as KakaoTemplateResultStatus) ||
    typeof row.replayed !== "boolean"
  )
    return fail();
  row.effects = effects(row.effects);
  if (row.template !== undefined) {
    const item = template(row.template, profileID);
    if (item.id !== templateID) return fail();
    row.template = item;
  } else if (row.status === "SUCCEEDED" || row.status === "PARTIAL")
    return fail();
  return row as unknown as KakaoTemplateRestoreResult;
}

export class MemberKakaoTemplates {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  // KKT01: the trash read accepts only the declared limit and cursor. An omitted limit is the
  // server's documented default and is not restated here.
  async listTrash(
    profileID: string,
    query: KakaoTemplateTrashQuery = {},
    options: RequestOptions = {},
  ): Promise<KakaoTemplateTrashPage> {
    check(
      query && typeof query === "object" &&
        Object.keys(query).every((key) => key === "limit" || key === "cursor"),
    );
    const limit = limitOf(query.limit, 100);
    if (query.cursor !== undefined) check(text(query.cursor, 2048));
    const path =
      this.#transport.v1(
        "/kakao/profiles/" + segment(profileID) + "/templates/trash",
      ) + queryString({ limit, cursor: query.cursor });
    return trashPage(
      await this.#transport.request(path, "GET", 200, options),
      profileID,
      limit,
    );
  }
  // KKT02: restore carries the caller's exact expected version and the caller's idempotency
  // key. The client never reads the current version first and never mints a key.
  async restore(
    profileID: string,
    templateID: string,
    input: KakaoTemplateRestoreInput,
    options: SendOptions,
  ): Promise<KakaoTemplateRestoreResult> {
    check(
      input && typeof input === "object" &&
        Object.keys(input).length === 1 &&
        version(input.expected_version),
    );
    // KKT02 declares Idempotency-Key, so presence is this family's contract.
    check(visible(options?.idempotencyKey, 128));
    const path = this.#transport.v1(
      "/kakao/profiles/" +
        segment(profileID) +
        "/templates/" +
        segment(templateID) +
        "/restore",
    );
    const { idempotencyKey, ...rest } = options ?? {};
    return restoreResult(
      await this.#transport.request(
        path,
        "POST",
        200,
        rest,
        JSON.stringify({ expected_version: input.expected_version }),
        idempotencyKey,
      ),
      profileID,
      templateID,
    );
  }
}
