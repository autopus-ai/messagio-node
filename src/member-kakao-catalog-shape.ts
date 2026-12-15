import { MsgmcpError } from "./errors.js";
import { KAKAO_ASSET_ID_PATTERN } from "./member-kakao-catalog-types.js";

// The shape primitives the Kakao catalogue projections share. Each one refuses rather than
// reinterprets: a response this client cannot describe completely is a protocol failure, so
// these are the single place that decision is taken for the whole family.

export const fail = (): never => {
  throw new MsgmcpError("protocol");
};
export const flag = (value: unknown): boolean =>
  typeof value === "boolean" ? value : fail();
// Catalogue and template text admits non-ASCII, so a string is only required to be well formed.
export const text = (value: unknown): value is string =>
  typeof value === "string" && value.isWellFormed();
// A required string is present and non-empty. The catalogue's group name, inclusion and
// exclusion are the declared exceptions: they default to empty, so they use `text` directly.
export const required = (value: unknown): string =>
  text(value) && value.length > 0 ? value : fail();
// An empty collection is serialised as a null array by the server; that is the same absence as
// an empty one, and it is the only null this family accepts.
export const rows = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : value === null ? [] : fail();
export const count = (value: unknown): number =>
  Number.isSafeInteger(value) && Number(value) >= 0 ? (value as number) : fail();
export const positive = (value: unknown): number =>
  Number.isSafeInteger(value) && Number(value) >= 1 ? (value as number) : fail();
export const assetIdentifier = (value: unknown): string => {
  const id = required(value);
  return KAKAO_ASSET_ID_PATTERN.test(id) ? id : fail();
};
export const brandFormats: Record<string, true> = {
  TEXT: true,
  IMAGE: true,
  WIDE: true,
  WIDE_ITEM_LIST: true,
  CAROUSEL_FEED: true,
};
export const brandStatuses: Record<string, true> = {
  DRAFT: true,
  PENDING: true,
  APPROVED: true,
  REJECTED: true,
  DELETED: true,
};
