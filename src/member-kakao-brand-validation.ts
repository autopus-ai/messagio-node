import { check } from "./validation.js";
import {
  KAKAO_ASSET_ID_PATTERN,
  KAKAO_BRAND_CAROUSEL_HEADERED_MAX,
  KAKAO_BRAND_CAROUSEL_HEADERLESS_MIN,
  KAKAO_BRAND_CAROUSEL_ITEM_MAX,
  KAKAO_BRAND_CAROUSEL_ITEM_MIN,
  KAKAO_BRAND_IMAGE_BUTTON_MAX,
  KAKAO_BRAND_ITEM_LIST_BUTTON_MAX,
  KAKAO_BRAND_ITEM_LIST_SUB_MAX,
  KAKAO_BRAND_ITEM_LIST_SUB_MIN,
  KAKAO_BRAND_TEXT_BUTTON_MAX,
  KAKAO_BRAND_WIDE_BUTTON_MAX,
} from "./member-kakao-catalog-types.js";
import type {
  KakaoAssetUploadInput,
  KakaoBrandDraft,
} from "./member-kakao-catalog-types.js";

// Per-format validation of a brand-message draft, run before the request is issued.
//
// What is checked here is exactly what the contract states as a rule or a number: which body
// members each format declares, the component counts, the asset identifier shape, and the
// carousel's header-dependent card counts. What is deliberately not checked here is every
// vendor ceiling - content lengths, coupon bounds, image dimensions, ratios, the upload count
// maximum and the byte ceiling - because each is server-side configuration carrying a vendor
// value, and a client that guessed one would refuse a draft the server accepts.

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
// Template text admits non-ASCII, so only presence, well-formedness and the server's control
// character rule are enforced; no length is invented and no value is rewritten.
const text = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.isWellFormed() &&
  // eslint-disable-next-line no-control-regex
  !/[\u0000-\u001f\u007f]/.test(value);
const optionalText = (value: unknown): boolean =>
  value === undefined || text(value);
const assetID = (value: unknown): value is string =>
  typeof value === "string" && KAKAO_ASSET_ID_PATTERN.test(value);
const link = (value: unknown): boolean =>
  value === undefined || (typeof value === "string" && text(value));

// An undeclared member is refused rather than ignored, and so is a declared member whose value
// is explicitly undefined: dropping it would save a template the caller did not describe.
function keys(value: Record<string, unknown>, declared: readonly string[]): void {
  for (const key of Object.keys(value))
    check(declared.includes(key) && value[key] !== undefined);
}

function present(value: Record<string, unknown>, names: readonly string[]): void {
  for (const name of names) check(value[name] !== undefined);
}

function button(value: unknown): void {
  check(record(value));
  keys(value, ["name", "link_type", "link_mobile", "link_pc"]);
  present(value, ["name", "link_type"]);
  check(text(value.name) && text(value.link_type));
  check(link(value.link_mobile) && link(value.link_pc));
}

function buttons(value: unknown, maximum: number): void {
  if (value === undefined) return;
  check(Array.isArray(value) && value.length <= maximum);
  for (const row of value) button(row);
}

function coupon(value: unknown): void {
  if (value === undefined) return;
  check(record(value));
  keys(value, ["title", "description", "link_type", "link_mobile", "link_pc"]);
  present(value, ["title", "link_type"]);
  check(text(value.title) && text(value.link_type));
  check(optionalText(value.description));
  check(link(value.link_mobile) && link(value.link_pc));
}

function wideItem(value: unknown): void {
  check(record(value));
  keys(value, ["title", "summary", "asset_id"]);
  present(value, ["title", "asset_id"]);
  check(text(value.title) && assetID(value.asset_id) && optionalText(value.summary));
}

function itemList(value: unknown): void {
  check(record(value));
  keys(value, ["header", "main", "subs"]);
  present(value, ["header", "main", "subs"]);
  check(text(value.header));
  wideItem(value.main);
  const subs = value.subs;
  check(
    Array.isArray(subs) &&
      subs.length >= KAKAO_BRAND_ITEM_LIST_SUB_MIN &&
      subs.length <= KAKAO_BRAND_ITEM_LIST_SUB_MAX,
  );
  for (const row of subs as readonly unknown[]) wideItem(row);
}

// A feed whose cards carry headers admits at most five; a feed without them needs at least
// two, because a single headerless card is a plain image message and not a feed.
function carousel(value: unknown): void {
  check(record(value));
  keys(value, ["items", "tail"]);
  present(value, ["items"]);
  check(optionalText(value.tail));
  const items = value.items;
  check(
    Array.isArray(items) &&
      items.length >= KAKAO_BRAND_CAROUSEL_ITEM_MIN &&
      items.length <= KAKAO_BRAND_CAROUSEL_ITEM_MAX,
  );
  let headed = 0;
  for (const row of items as readonly unknown[]) {
    check(record(row));
    keys(row, ["header", "content", "asset_id", "buttons", "coupon"]);
    present(row, ["content", "asset_id"]);
    check(text(row.content) && assetID(row.asset_id));
    buttons(row.buttons, KAKAO_BRAND_WIDE_BUTTON_MAX);
    coupon(row.coupon);
    if (row.header !== undefined) {
      check(text(row.header));
      headed += 1;
    }
  }
  const count = (items as readonly unknown[]).length;
  if (headed > 0) check(count <= KAKAO_BRAND_CAROUSEL_HEADERED_MAX);
  else check(count >= KAKAO_BRAND_CAROUSEL_HEADERLESS_MIN);
}

function textBody(value: Record<string, unknown>, maximum: number): void {
  keys(value, ["content", "buttons", "coupon"]);
  present(value, ["content"]);
  check(text(value.content));
  buttons(value.buttons, maximum);
  coupon(value.coupon);
}

function imageBody(value: Record<string, unknown>, maximum: number): void {
  keys(value, ["content", "asset_id", "asset_name", "buttons", "coupon"]);
  present(value, ["content", "asset_id", "asset_name"]);
  check(text(value.content) && assetID(value.asset_id) && text(value.asset_name));
  buttons(value.buttons, maximum);
  coupon(value.coupon);
}

/**
 * Validates a draft against its own format and refuses a body member the format does not
 * declare. Throws MsgmcpError("validation") before any request is issued.
 */
export function checkKakaoBrandDraft(draft: KakaoBrandDraft): void {
  check(record(draft));
  keys(draft as unknown as Record<string, unknown>, ["name", "format", "body"]);
  present(draft as unknown as Record<string, unknown>, ["name", "format", "body"]);
  check(text(draft.name));
  const body = draft.body as unknown;
  check(record(body));
  switch (draft.format) {
    case "TEXT":
      textBody(body, KAKAO_BRAND_TEXT_BUTTON_MAX);
      return;
    case "IMAGE":
      imageBody(body, KAKAO_BRAND_IMAGE_BUTTON_MAX);
      return;
    case "WIDE":
      imageBody(body, KAKAO_BRAND_WIDE_BUTTON_MAX);
      return;
    case "WIDE_ITEM_LIST":
      keys(body, ["item_list", "buttons", "coupon"]);
      present(body, ["item_list"]);
      itemList(body.item_list);
      buttons(body.buttons, KAKAO_BRAND_ITEM_LIST_BUTTON_MAX);
      coupon(body.coupon);
      return;
    case "CAROUSEL_FEED":
      keys(body, ["carousel"]);
      present(body, ["carousel"]);
      carousel(body.carousel);
      return;
    default:
      check(false);
  }
}

/**
 * Validates an asset declaration. Every measurement is the caller's own: this client carries no
 * bytes, and the per-format dimension, ratio, count and size rules are vendor configuration the
 * server applies before it calls the credential-blocked image host.
 */
export function checkKakaoAssetUpload(input: KakaoAssetUploadInput): void {
  check(record(input));
  keys(input as unknown as Record<string, unknown>, ["format", "uploads"]);
  present(input as unknown as Record<string, unknown>, ["format", "uploads"]);
  check(
    input.format === "IMAGE" ||
      input.format === "WIDE" ||
      input.format === "WIDE_ITEM_LIST" ||
      input.format === "CAROUSEL_FEED",
  );
  check(Array.isArray(input.uploads) && input.uploads.length >= 1);
  for (const row of input.uploads) {
    check(record(row));
    keys(row, ["name", "content_type", "width", "height", "byte_size"]);
    present(row, ["name", "content_type", "width", "height", "byte_size"]);
    check(text(row.name));
    check(row.content_type === "image/jpeg" || row.content_type === "image/png");
    for (const measure of [row.width, row.height, row.byte_size])
      check(Number.isSafeInteger(measure) && Number(measure) >= 1);
  }
}

// The wire shapes. An optional member the caller omitted stays omitted: JSON.stringify drops an
// undefined value, so nothing is defaulted into the request.
export function kakaoBrandDraftBody(draft: KakaoBrandDraft): string {
  checkKakaoBrandDraft(draft);
  return JSON.stringify({
    name: draft.name,
    format: draft.format,
    body: draft.body,
  });
}

export function kakaoAssetUploadBody(input: KakaoAssetUploadInput): string {
  checkKakaoAssetUpload(input);
  return JSON.stringify({ format: input.format, uploads: input.uploads });
}
