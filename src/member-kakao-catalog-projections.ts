import { exact, identifier, instant } from "./member-projections.js";
import { KAKAO_CATEGORY_CODE_PATTERN } from "./member-kakao-catalog-types.js";
import {
  fail,
  flag,
  required,
  rows,
  text,
} from "./member-kakao-catalog-shape.js";
import type {
  KakaoFavouriteSet,
  KakaoQuickUsePage,
  KakaoQuickUseTemplate,
  KakaoTemplateCategory,
  KakaoTemplateCategoryPage,
} from "./member-kakao-catalog-types.js";

// Closed projections for the Kakao catalogue family. An unknown field, a missing required one
// or a value outside its declared shape is a protocol failure rather than a partly understood
// response: this client either describes the answer completely or refuses it.
//
// The two state flags are read, never derived. `populated` and `group_configured` are answers
// the server gives; neither is inferred from an empty array, because an empty synced catalogue
// and an unsynced one are different states and so are a configured empty group and an
// unconfigured one.

function category(value: unknown): KakaoTemplateCategory {
  const row = exact(value, [
    "code",
    "name",
    "group_name",
    "inclusion",
    "exclusion",
  ]);
  const code = required(row.code);
  if (!KAKAO_CATEGORY_CODE_PATTERN.test(code)) fail();
  // The group name, the inclusion and the exclusion default to empty: the vendor does not
  // carry them, so an empty string is the normal answer and not a missing value.
  return {
    code,
    name: required(row.name),
    group_name: text(row.group_name) ? row.group_name : fail(),
    inclusion: text(row.inclusion) ? row.inclusion : fail(),
    exclusion: text(row.exclusion) ? row.exclusion : fail(),
  };
}

export function kakaoCategoryPage(value: unknown): KakaoTemplateCategoryPage {
  const page = exact(value, ["populated", "categories"]);
  const categories = rows(page.categories).map(category);
  // A catalogue that claims to be populated while holding no row is describing neither state.
  const populated = flag(page.populated);
  if (populated !== categories.length > 0) fail();
  return { populated, categories };
}

function favouriteIDs(value: unknown): readonly string[] {
  const ids = rows(value).map((id) => (identifier(id) ? id : fail()));
  if (new Set(ids).size !== ids.length) fail();
  return ids;
}

function quickUseTemplate(value: unknown): KakaoQuickUseTemplate {
  const row = exact(value, [
    "id",
    "template_code",
    "display_name",
    "vendor_template_name",
    "content",
    "category_code",
    "updated_at",
    "created_at",
    "favourite",
  ]);
  return {
    id: identifier(row.id) ? row.id : fail(),
    template_code: required(row.template_code),
    display_name: required(row.display_name),
    vendor_template_name: required(row.vendor_template_name),
    content: required(row.content),
    category_code: required(row.category_code),
    updated_at: instant(row.updated_at) ? row.updated_at : fail(),
    created_at: instant(row.created_at) ? row.created_at : fail(),
    favourite: flag(row.favourite),
  };
}

export function kakaoQuickUsePage(
  value: unknown,
  favouritesOnly: boolean,
): KakaoQuickUsePage {
  const page = exact(value, [
    "group_configured",
    "templates",
    "favourite_ids",
  ]);
  const configured = flag(page.group_configured);
  const templates = rows(page.templates).map(quickUseTemplate);
  // An unconfigured shared group has no rows to answer with; a page that carried some would be
  // describing a group it just said it does not have.
  if (!configured && templates.length > 0) fail();
  const favourite_ids = favouriteIDs(page.favourite_ids);
  // The favourite flag on a row and the set must agree, and a favourites-only read that
  // returned an unfavourited row ignored the filter it was given.
  for (const row of templates) {
    if (row.favourite !== favourite_ids.includes(row.id)) fail();
    if (favouritesOnly && !row.favourite) fail();
  }
  return { group_configured: configured, templates, favourite_ids };
}

export function kakaoFavouriteSet(value: unknown): KakaoFavouriteSet {
  const set = exact(value, ["favourite_ids"]);
  return { favourite_ids: favouriteIDs(set.favourite_ids) };
}
