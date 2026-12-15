import { queryString } from "./member-query.js";
import { check } from "./validation.js";
import type {
  RcsAutoReplyForm,
  RcsContentAssetRef,
  RcsFeedForm,
  RcsFeedPageQuery,
} from "./member-rcs-content-types.js";

// The request halves of head 81. Every bound here is the contract's own declared ceiling, and
// every one of them is checked before a request is issued: an over-long keyword or a page
// limit past the ceiling is the caller's mistake, and answering it locally costs nothing.

export function autoReplyBody(form: RcsAutoReplyForm): string {
  check(!!form && typeof form === "object" && !Array.isArray(form));
  for (const [value, maximum] of [
    [form.name, 64],
    [form.keyword, 64],
    [form.reply_text, 1000],
  ] as const)
    check(
      typeof value === "string" && value.length >= 1 && value.length <= maximum,
    );
  return JSON.stringify({
    name: form.name,
    keyword: form.keyword,
    reply_text: form.reply_text,
  });
}

export function feedBody(form: RcsFeedForm): string {
  check(!!form && typeof form === "object" && !Array.isArray(form));
  check(
    typeof form.title === "string" &&
      form.title.length >= 1 &&
      form.title.length <= 100,
  );
  check(
    typeof form.body === "string" &&
      form.body.length >= 1 &&
      form.body.length <= 2000,
  );
  return JSON.stringify({ title: form.title, body: form.body });
}

// The binding names an asset the caller read from an attachment. Nothing else can be named:
// the reference is the only field, so a binding cannot carry bytes or a digest of its own.
export function bindingBody(asset: RcsContentAssetRef): string {
  check(typeof asset === "string" && asset.length >= 1);
  return JSON.stringify({ asset_id: asset });
}

/** The slot a pin occupies. The ceiling of eight is the contract's. */
export function slotSegment(slot: number): string {
  check(Number.isInteger(slot) && slot >= 1 && slot <= 8);
  return String(slot);
}

// The limit is required by both listings and is never defaulted here: a page size this client
// invented would answer a question the caller did not ask.
export function contentPage(query: RcsFeedPageQuery): string {
  check(!!query && typeof query === "object" && !Array.isArray(query));
  check(Number.isInteger(query.limit) && query.limit >= 1 && query.limit <= 100);
  if (query.offset !== undefined)
    check(Number.isInteger(query.offset) && query.offset >= 0);
  if (query.live !== undefined) check(typeof query.live === "boolean");
  return queryString({
    offset: query.offset,
    limit: query.limit,
    live: query.live,
  });
}
