import { MsgmcpError } from "./errors.js";
import { limitOf } from "./member-query.js";
import { check } from "./validation.js";

// Shared primitives, declared enums and element shapes for the member RCS template family
// (RTM01-RTM10, RTM12, RTM13). The provider-opaque JSON objects the contract declares are
// retained verbatim as JSON values instead of being reprojected into invented vendor fields.
export type RcsTemplateJSONValue =
  | string
  | number
  | boolean
  | null
  | readonly RcsTemplateJSONValue[]
  | RcsTemplateOpaqueObject;
export interface RcsTemplateOpaqueObject {
  readonly [key: string]: RcsTemplateJSONValue;
}
export type RcsTemplateStatus = "UNKNOWN" | "ready" | "pause";
export type RcsTemplateApprovalState =
  | "UNKNOWN"
  | "저장"
  | "승인대기"
  | "검수시작"
  | "승인"
  | "반려"
  | "반려취소"
  | "승인요청취소"
  | "재승인요청"
  | "승인대기(수정)"
  | "검수시작(수정)"
  | "반려(수정)"
  | "승인완료";
export type RcsTemplateOperation =
  | "create_v1"
  | "create_v2"
  | "update_v1"
  | "update_v2"
  | "cancel"
  | "delete";
export type RcsTemplateFailure =
  | "parent_unavailable"
  | "template_unavailable"
  | "form_unavailable"
  | "form_invalid"
  | "state_conflict"
  | "preparation_failed"
  | "forbidden"
  | "not_found"
  | "file_invalid";
export type RcsTemplateProductCode = "sms" | "lms" | "mms" | "chat" | "tmplt";
export type RcsTemplateCardType =
  | "standalone"
  | "standalone media top"
  | "standalone horizontal"
  | "carousel medium"
  | "carousel small"
  | "Highlighted Image n Title"
  | "Highlighted Image"
  | "Thumbnail"
  | "SNS"
  | "format"
  | "formatBr";
export type RcsTemplateBizService =
  | "승인"
  | "입금"
  | "출금"
  | "출고"
  | "주문"
  | "배송"
  | "예약"
  | "회원가입"
  | "인증";
export type RcsTemplateFormParamType = "string" | "file" | "button" | "layout";
export type RcsTemplateLogoType = "icon" | "profile" | "background";

export interface RcsTemplateFormPolicy {
  readonly buttons_allowed: boolean;
  readonly ad_header_allowed: boolean;
  readonly ad_body_allowed: boolean;
  readonly card_count: number;
  readonly max_title_size: number;
  readonly max_button_count: number;
  readonly max_description_size: number;
  readonly max_media_size: number;
}
export interface RcsTemplateFormGuide {
  readonly max_line_count: number;
  readonly max_display_text: number;
  readonly max_description_size: number;
  readonly image_width: number;
  readonly image_height: number;
  readonly product_card_type?: string;
  readonly release_date?: string;
  readonly summary?: string;
  readonly characters_per_line?: RcsTemplateOpaqueObject;
  readonly combinations?: readonly RcsTemplateOpaqueObject[];
}
export interface RcsTemplateFormParam {
  readonly param: string;
  readonly mandatory: boolean;
  readonly type: RcsTemplateFormParamType;
  readonly content_type?: string;
  readonly str_size?: number;
  readonly file_size?: number;
  readonly regex?: string;
  readonly verification?: readonly string[];
  readonly image_width?: number;
  readonly image_height?: number;
  readonly coupling_id?: string;
  readonly input_text?: string;
  readonly relation_id?: string;
  readonly set_view_all?: true;
  readonly view_all?: number;
}
export interface RcsTemplateProviderFile {
  readonly id: string;
  readonly brand_id: string;
  readonly file_name: string;
  readonly width: number;
  readonly height: number;
}
export interface RcsTemplateFormLogo {
  readonly id: string;
  readonly file_name: string;
  readonly type_name?: RcsTemplateLogoType;
  readonly width?: number;
  readonly height?: number;
}
export interface RcsTemplateFileReference {
  readonly id: string;
  readonly digest: string;
}
export interface RcsTemplateTarget {
  readonly messagebase_id: string;
}

export const rcsFail = (): never => {
  throw new MsgmcpError("protocol");
};
export const rcsPathID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
export const rcsBrandID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,12}$/;
export const rcsProviderID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
export const rcsTemplateID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,39}$/;
export const rcsDigest = /^sha256:[0-9a-f]{64}$/;
export const rcsStatuses = ["UNKNOWN", "ready", "pause"];
export const rcsApprovals = [
  "UNKNOWN", "저장", "승인대기", "검수시작", "승인", "반려", "반려취소",
  "승인요청취소", "재승인요청", "승인대기(수정)", "검수시작(수정)", "반려(수정)",
  "승인완료",
];
export const rcsOperations = [
  "create_v1", "create_v2", "update_v1", "update_v2", "cancel", "delete",
];
export const rcsFailures = [
  "parent_unavailable", "template_unavailable", "form_unavailable", "form_invalid",
  "state_conflict", "preparation_failed", "forbidden", "not_found", "file_invalid",
];
export const rcsProducts = ["sms", "lms", "mms", "chat", "tmplt"];
export const rcsCardTypes = [
  "standalone", "standalone media top", "standalone horizontal", "carousel medium",
  "carousel small", "Highlighted Image n Title", "Highlighted Image", "Thumbnail", "SNS",
  "format", "formatBr",
];
export const rcsServices = [
  "승인", "입금", "출금", "출고", "주문", "배송", "예약", "회원가입", "인증",
];

// The contract admits non-ASCII provider text, so only the declared length and the server's
// control-character rule are enforced; no value is rewritten or trimmed.
export const rcsText = (value: unknown, max: number, min = 1): value is string =>
  typeof value === "string" &&
  value.length >= min &&
  value.length <= max &&
  value.isWellFormed() &&
  !/[\u0000-\u001f\u007f]/.test(value);
export const rcsCount = (value: unknown, max: number, min = 0): value is number =>
  Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;
export const rcsPick = <T>(allowed: readonly string[], value: unknown): T =>
  allowed.includes(value as string) ? (value as T) : rcsFail();
export function rcsOptionalText(
  row: Record<string, unknown>,
  keys: readonly string[],
  max: number,
): void {
  for (const key of keys) if (row[key] !== undefined && !rcsText(row[key], max, 0)) rcsFail();
}
export function rcsPickKeys(
  row: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) if (row[key] !== undefined) out[key] = row[key];
  return out;
}
// Opaque payloads are bounded by the declared byte-adjacent limits (depth, cumulative keys
// and key length) and otherwise retained exactly as the provider sent them.
export function rcsOpaque(
  value: unknown,
  keys = { left: 10000 },
  depth = 0,
): RcsTemplateOpaqueObject {
  if (!value || typeof value !== "object" || Array.isArray(value) || depth > 64) rcsFail();
  for (const [key, nested] of Object.entries(value as object)) {
    if (!rcsText(key, 256) || keys.left-- <= 0) rcsFail();
    rcsOpaqueValue(nested, keys, depth + 1);
  }
  return value as RcsTemplateOpaqueObject;
}
function rcsOpaqueValue(value: unknown, keys: { left: number }, depth: number): void {
  if (depth > 64) rcsFail();
  if (Array.isArray(value)) {
    for (const item of value) rcsOpaqueValue(item, keys, depth + 1);
    return;
  }
  if (value !== null && typeof value === "object") {
    rcsOpaque(value, keys, depth);
    return;
  }
  if (typeof value === "number" && !Number.isFinite(value)) rcsFail();
  if (typeof value === "string" && !value.isWellFormed()) rcsFail();
  if (
    value !== null &&
    typeof value !== "number" &&
    typeof value !== "string" &&
    typeof value !== "boolean"
  )
    rcsFail();
}

// The three closed list queries. An omitted offset or limit is the server's documented
// default and is never restated here.
export interface RcsTemplatePageQuery {
  readonly offset?: number;
  readonly limit?: number;
}
export interface RcsTemplateCommonQuery extends RcsTemplatePageQuery {
  readonly product_code?: RcsTemplateProductCode;
  readonly card_type?: RcsTemplateCardType;
}
export interface RcsTemplateFormQuery extends RcsTemplatePageQuery {
  readonly card_type?: RcsTemplateCardType;
  readonly biz_condition?: string;
  readonly biz_category?: string;
  readonly biz_service?: RcsTemplateBizService;
}
export function rcsPageQuery(
  query: RcsTemplatePageQuery,
  extra: readonly string[],
): { offset?: number; limit?: number } {
  check(
    query &&
      typeof query === "object" &&
      Object.keys(query).every(
        (key) => key === "offset" || key === "limit" || extra.includes(key),
      ),
  );
  if (query.offset !== undefined) check(rcsCount(query.offset, 2147483647));
  return { offset: query.offset, limit: limitOf(query.limit, 1000) };
}
