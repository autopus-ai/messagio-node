import { closed, exact, identifier, instant } from "./member-projections.js";
import {
  assetIdentifier,
  brandFormats,
  brandStatuses,
  count,
  fail,
  positive,
  rows,
  required,
  text,
} from "./member-kakao-catalog-shape.js";
import type {
  KakaoAsset,
  KakaoAssetFormat,
  KakaoBrandBody,
  KakaoBrandButton,
  KakaoBrandCarousel,
  KakaoBrandCoupon,
  KakaoBrandDeletionResult,
  KakaoBrandFormat,
  KakaoBrandItemList,
  KakaoBrandStatus,
  KakaoBrandTemplate,
  KakaoBrandWideItem,
} from "./member-kakao-catalog-types.js";

// Projections for the brand-message template aggregate and its owned image assets. The template
// body is authored content stored verbatim, so it is closed: a body member this client cannot
// describe is refused rather than dropped. The envelope and the assets read forward-compatibly
// (an undeclared member is dropped); a format or status outside the closed set, an asset
// identifier of the wrong shape, or - for an asset - a workspace that is not the caller's own is
// refused.

function button(value: unknown): KakaoBrandButton {
  const row = closed(value, ["name", "link_type"], ["link_mobile", "link_pc"]);
  return {
    name: required(row.name),
    link_type: required(row.link_type),
    ...(row.link_mobile === undefined
      ? {}
      : { link_mobile: required(row.link_mobile) }),
    ...(row.link_pc === undefined ? {} : { link_pc: required(row.link_pc) }),
  };
}

function coupon(value: unknown): KakaoBrandCoupon {
  const row = closed(
    value,
    ["title", "link_type"],
    ["description", "link_mobile", "link_pc"],
  );
  return {
    title: required(row.title),
    link_type: required(row.link_type),
    ...(row.description === undefined
      ? {}
      : { description: required(row.description) }),
    ...(row.link_mobile === undefined
      ? {}
      : { link_mobile: required(row.link_mobile) }),
    ...(row.link_pc === undefined ? {} : { link_pc: required(row.link_pc) }),
  };
}

function wideItem(value: unknown): KakaoBrandWideItem {
  const row = closed(value, ["title", "asset_id"], ["summary"]);
  return {
    title: required(row.title),
    asset_id: assetIdentifier(row.asset_id),
    ...(row.summary === undefined ? {} : { summary: required(row.summary) }),
  };
}

function itemList(value: unknown): KakaoBrandItemList {
  const row = closed(value, ["header", "main", "subs"]);
  return {
    header: required(row.header),
    main: wideItem(row.main),
    subs: rows(row.subs).map(wideItem),
  };
}

function carousel(value: unknown): KakaoBrandCarousel {
  const row = closed(value, ["items"], ["tail"]);
  const items = rows(row.items).map((item) => {
    const card = closed(
      item,
      ["content", "asset_id"],
      ["header", "buttons", "coupon"],
    );
    return {
      content: required(card.content),
      asset_id: assetIdentifier(card.asset_id),
      ...(card.header === undefined ? {} : { header: required(card.header) }),
      ...(card.buttons === undefined
        ? {}
        : { buttons: rows(card.buttons).map(button) }),
      ...(card.coupon === undefined ? {} : { coupon: coupon(card.coupon) }),
    };
  });
  return {
    items,
    ...(row.tail === undefined ? {} : { tail: required(row.tail) }),
  };
}

function body(value: unknown): KakaoBrandBody {
  const row = closed(
    value,
    [],
    [
      "content",
      "asset_id",
      "asset_name",
      "buttons",
      "coupon",
      "item_list",
      "carousel",
    ],
  );
  return {
    ...(row.content === undefined ? {} : { content: required(row.content) }),
    ...(row.asset_id === undefined
      ? {}
      : { asset_id: assetIdentifier(row.asset_id) }),
    ...(row.asset_name === undefined
      ? {}
      : { asset_name: required(row.asset_name) }),
    ...(row.buttons === undefined
      ? {}
      : { buttons: rows(row.buttons).map(button) }),
    ...(row.coupon === undefined ? {} : { coupon: coupon(row.coupon) }),
    ...(row.item_list === undefined
      ? {}
      : { item_list: itemList(row.item_list) }),
    ...(row.carousel === undefined
      ? {}
      : { carousel: carousel(row.carousel) }),
  };
}

export function kakaoBrandTemplate(
  value: unknown,
  profileID?: string,
): KakaoBrandTemplate {
  const row = exact(
    value,
    [
      "id",
      "workspace_id",
      "profile_id",
      "name",
      "format",
      "body",
      "status",
      "version",
    ],
    ["vendor_code", "created_at", "updated_at"],
  );
  const format =
    text(row.format) && brandFormats[row.format]
      ? (row.format as KakaoBrandFormat)
      : fail();
  const profile = identifier(row.profile_id) ? row.profile_id : fail();
  if (profileID !== undefined && profile !== profileID) fail();
  return {
    id: identifier(row.id) ? row.id : fail(),
    workspace_id: identifier(row.workspace_id) ? row.workspace_id : fail(),
    profile_id: profile,
    name: required(row.name),
    format,
    body: body(row.body),
    status:
      text(row.status) && brandStatuses[row.status]
        ? (row.status as KakaoBrandStatus)
        : fail(),
    ...(row.vendor_code === undefined
      ? {}
      : { vendor_code: required(row.vendor_code) }),
    version: positive(row.version),
    ...(row.created_at === undefined
      ? {}
      : { created_at: instant(row.created_at) ? row.created_at : fail() }),
    ...(row.updated_at === undefined
      ? {}
      : { updated_at: instant(row.updated_at) ? row.updated_at : fail() }),
  };
}

export function kakaoBrandTemplatePage(
  value: unknown,
  profileID: string,
): readonly KakaoBrandTemplate[] {
  return rows(value).map((row) => kakaoBrandTemplate(row, profileID));
}

export function kakaoBrandDeletionResult(
  value: unknown,
): KakaoBrandDeletionResult {
  const row = exact(value, ["deleted"]);
  return { deleted: count(row.deleted) };
}

function asset(value: unknown): KakaoAsset {
  const row = exact(
    value,
    [
      "id",
      "workspace_id",
      "format",
      "width",
      "height",
      "byte_size",
      "content_type",
      "url",
    ],
    ["created_at"],
  );
  // TEXT owns no image, so an asset can never carry that format.
  const format =
    text(row.format) && brandFormats[row.format] && row.format !== "TEXT"
      ? (row.format as KakaoAssetFormat)
      : fail();
  const type =
    row.content_type === "image/jpeg" || row.content_type === "image/png"
      ? row.content_type
      : fail();
  return {
    id: assetIdentifier(row.id),
    workspace_id: identifier(row.workspace_id) ? row.workspace_id : fail(),
    format,
    width: positive(row.width),
    height: positive(row.height),
    byte_size: positive(row.byte_size),
    content_type: type,
    url: required(row.url),
    ...(row.created_at === undefined
      ? {}
      : { created_at: instant(row.created_at) ? row.created_at : fail() }),
  };
}

export function kakaoAssetPage(
  value: unknown,
  workspaceID: string,
): readonly KakaoAsset[] {
  return rows(value).map((row) => {
    const record = asset(row);
    // An asset is owned by a workspace, and a template referencing a foreign one is refused
    // by the server; a list that carried one would be describing another workspace's image.
    if (record.workspace_id !== workspaceID) fail();
    return record;
  });
}
