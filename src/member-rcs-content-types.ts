import { MsgmcpError } from "./errors.js";
import { exact, identifier } from "./member-projections.js";

// The member types of head 81: an agency's auto-replies, a brand's news feed entries and the
// immutable attachments either may pin.
//
// Nothing here is ever removed. A deleted auto-reply and a retired feed entry stay readable
// and terminal, and an attachment is immutable once bound: re-binding a slot mints a new pin
// and releases the old one, which remains the only path to the old bytes. That is why the
// asset reference below is nominal and read-only - a caller may pass back a reference it read,
// and cannot edit one into pointing somewhere else, because the server refuses exactly that.

const fail = (): never => {
  throw new MsgmcpError("protocol");
};

declare const assetReference: unique symbol;
/**
 * A reference to stored attachment bytes. It is minted by the intake that stored those bytes
 * and is only ever obtained by reading an attachment, so it cannot be constructed or rewritten
 * here: a bound attachment can never be re-pointed at other bytes, and a client type that let
 * a caller assemble one would be promising a rebind the storage refuses.
 */
export type RcsContentAssetRef = string & { readonly [assetReference]: true };

/** One attachment pin: the slot, the bytes it names, their digest and whether it is released. */
export interface RcsContentAttachment {
  readonly attachment_id: string;
  readonly slot: number;
  readonly asset: RcsContentAssetRef;
  readonly digest: string;
  readonly released: boolean;
}

/** ACTIVE is answering; DELETED is terminal and still readable. */
export type RcsAutoReplyStatus = "ACTIVE" | "DELETED";
/** A news entry's exposure. RETIRED is terminal: it never returns to live. */
export type RcsFeedExposure = "DRAFT" | "PUBLISHED" | "RETIRED";

/** The write shape of an auto-reply. The whole form is replaced on an update. */
export interface RcsAutoReplyForm {
  readonly name: string;
  readonly keyword: string;
  readonly reply_text: string;
}

export interface RcsAutoReply {
  readonly id: string;
  readonly agency_id: string;
  readonly name: string;
  readonly keyword: string;
  readonly reply_text: string;
  readonly status: RcsAutoReplyStatus;
  readonly version: number;
  readonly attachments: readonly RcsContentAttachment[];
}

/** The write shape of a news entry. */
export interface RcsFeedForm {
  readonly title: string;
  readonly body: string;
}

export interface RcsFeedEntry {
  readonly id: string;
  readonly brand_id: string;
  readonly title: string;
  readonly body: string;
  readonly exposure: RcsFeedExposure;
  readonly version: number;
  readonly attachments: readonly RcsContentAttachment[];
}

/** One bounded page. `total` counts the rows the same filter selects, not the page. */
export interface RcsAutoReplyPage {
  readonly items: readonly RcsAutoReply[];
  readonly total: number;
}
export interface RcsFeedPage {
  readonly items: readonly RcsFeedEntry[];
  readonly total: number;
}

/** The caller's page request. The limit is required: the route refuses a listing with none. */
export interface RcsContentPageQuery {
  readonly limit: number;
  readonly offset?: number;
}
/** The news listing may be narrowed to the live entries. */
export interface RcsFeedPageQuery extends RcsContentPageQuery {
  readonly live?: boolean;
}

/** The acknowledgement of a deleted auto-reply. The status it names is terminal. */
export interface RcsAutoReplyDeletion {
  readonly id: string;
  readonly status: "DELETED";
}
/** The acknowledgement of a released attachment pin. */
export interface RcsAttachmentRelease {
  readonly attachment_id: string;
  readonly status: "RELEASED";
}

const statuses: Record<string, true> = { ACTIVE: true, DELETED: true };
const exposures: Record<string, true> = {
  DRAFT: true,
  PUBLISHED: true,
  RETIRED: true,
};
const digest = (value: unknown): value is string =>
  typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
const counted = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;
const body = (value: unknown, maximum: number): value is string =>
  typeof value === "string" && value.length <= maximum;

export function rcsContentAttachment(value: unknown): RcsContentAttachment {
  const row = exact(value, [
    "attachment_id",
    "slot",
    "asset_id",
    "digest",
    "released",
  ]);
  if (
    !identifier(row.attachment_id) ||
    !Number.isInteger(row.slot) ||
    Number(row.slot) < 1 ||
    Number(row.slot) > 8 ||
    !identifier(row.asset_id) ||
    !digest(row.digest) ||
    typeof row.released !== "boolean"
  )
    return fail();
  return {
    attachment_id: row.attachment_id,
    slot: row.slot as number,
    asset: row.asset_id as RcsContentAssetRef,
    digest: row.digest,
    released: row.released,
  };
}

function attachments(value: unknown): RcsContentAttachment[] {
  if (!Array.isArray(value) || value.length > 6) return fail();
  return value.map(rcsContentAttachment);
}

export function rcsAutoReply(value: unknown, agencyID?: string): RcsAutoReply {
  const row = exact(value, [
    "id",
    "agency_id",
    "name",
    "keyword",
    "reply_text",
    "status",
    "version",
    "attachments",
  ]);
  if (
    !identifier(row.id) ||
    typeof row.agency_id !== "string" ||
    row.agency_id.length < 1 ||
    row.agency_id.length > 64 ||
    (agencyID !== undefined && row.agency_id !== agencyID) ||
    !body(row.name, 64) ||
    !body(row.keyword, 64) ||
    !body(row.reply_text, 1000) ||
    typeof row.status !== "string" ||
    statuses[row.status] !== true ||
    !Number.isSafeInteger(row.version) ||
    Number(row.version) < 1
  )
    return fail();
  return {
    id: row.id,
    agency_id: row.agency_id,
    name: row.name,
    keyword: row.keyword,
    reply_text: row.reply_text,
    status: row.status as RcsAutoReplyStatus,
    version: row.version as number,
    attachments: attachments(row.attachments),
  };
}

export function rcsAutoReplyPage(
  value: unknown,
  agencyID: string,
): RcsAutoReplyPage {
  const row = exact(value, ["items", "total"]);
  if (!Array.isArray(row.items) || row.items.length > 100 || !counted(row.total))
    return fail();
  const items = row.items.map((item) => rcsAutoReply(item, agencyID));
  // The total counts the same active rows the page draws from, so a page that holds more rows
  // than the total claims exist is drift rather than a page to be reported as read.
  if (items.length > row.total) return fail();
  return { items, total: row.total };
}

export function rcsFeedEntry(value: unknown, brandID?: string): RcsFeedEntry {
  const row = exact(value, [
    "id",
    "brand_id",
    "title",
    "body",
    "exposure",
    "version",
    "attachments",
  ]);
  if (
    !identifier(row.id) ||
    typeof row.brand_id !== "string" ||
    row.brand_id.length < 1 ||
    row.brand_id.length > 13 ||
    (brandID !== undefined && row.brand_id !== brandID) ||
    !body(row.title, 100) ||
    !body(row.body, 2000) ||
    typeof row.exposure !== "string" ||
    exposures[row.exposure] !== true ||
    !Number.isSafeInteger(row.version) ||
    Number(row.version) < 1
  )
    return fail();
  return {
    id: row.id,
    brand_id: row.brand_id,
    title: row.title,
    body: row.body,
    exposure: row.exposure as RcsFeedExposure,
    version: row.version as number,
    attachments: attachments(row.attachments),
  };
}

export function rcsFeedPage(value: unknown, brandID: string): RcsFeedPage {
  const row = exact(value, ["items", "total"]);
  if (!Array.isArray(row.items) || row.items.length > 100 || !counted(row.total))
    return fail();
  const items = row.items.map((item) => rcsFeedEntry(item, brandID));
  if (items.length > row.total) return fail();
  return { items, total: row.total };
}

export function rcsAutoReplyDeletion(
  value: unknown,
  autoReplyID: string,
): RcsAutoReplyDeletion {
  const row = exact(value, ["id", "status"]);
  if (row.id !== autoReplyID || row.status !== "DELETED") return fail();
  return { id: row.id as string, status: "DELETED" };
}

export function rcsAttachmentRelease(
  value: unknown,
  attachmentID: string,
): RcsAttachmentRelease {
  const row = exact(value, ["attachment_id", "status"]);
  if (row.attachment_id !== attachmentID || row.status !== "RELEASED")
    return fail();
  return { attachment_id: row.attachment_id as string, status: "RELEASED" };
}
