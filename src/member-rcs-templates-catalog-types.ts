import { exact } from "./member-projections.js";
import {
  rcsApprovals,
  rcsCount,
  rcsFail,
  rcsOpaque,
  rcsOptionalText,
  rcsPick,
  rcsPickKeys,
  rcsProducts,
  rcsProviderID,
  rcsStatuses,
  rcsTemplateID,
  rcsText,
} from "./member-rcs-templates-types.js";
import type {
  RcsTemplateApprovalState,
  RcsTemplateFormGuide,
  RcsTemplateFormLogo,
  RcsTemplateFormParam,
  RcsTemplateFormPolicy,
  RcsTemplateOpaqueObject,
  RcsTemplateProductCode,
  RcsTemplateProviderFile,
  RcsTemplateStatus,
} from "./member-rcs-templates-types.js";

// Catalog reads: templates (RTM01/RTM02), common formats (RTM03/RTM04) and forms
// (RTM05/RTM06/RTM07), plus the three closed list queries.
export interface RcsTemplateSummary {
  readonly id: string;
  readonly name: string;
  readonly form_id: string;
  readonly brand_id: string;
  readonly status: RcsTemplateStatus;
  readonly approval_result: RcsTemplateApprovalState;
  readonly group_id?: string;
  readonly approval_reason?: string;
  readonly register_date?: string;
  readonly approval_date?: string;
  readonly update_date?: string;
  readonly register_id?: string;
  readonly update_id?: string;
}
export interface RcsTemplateDetail extends RcsTemplateSummary {
  readonly product_code: string;
  readonly spec: string;
  readonly formatted_string: RcsTemplateOpaqueObject;
  readonly guide_info: RcsTemplateFormGuide;
  readonly policy_info: RcsTemplateFormPolicy;
  readonly params: readonly RcsTemplateFormParam[];
  readonly files: readonly RcsTemplateProviderFile[];
  readonly card_type: string;
  readonly attributes: readonly string[];
  readonly input_text?: string;
}
export interface RcsTemplateCommonSummary extends RcsTemplateSummary {
  readonly brand_id: "common";
}
export interface RcsTemplateCommonDetail extends RcsTemplateDetail {
  readonly brand_id: "common";
  readonly product_code: RcsTemplateProductCode;
}
export interface RcsTemplatePage {
  readonly templates: readonly RcsTemplateSummary[];
  readonly offset: number;
  readonly limit: number;
  readonly total: number;
}
export interface RcsTemplateCommonPage {
  readonly formats: readonly RcsTemplateCommonSummary[];
  readonly offset: number;
  readonly limit: number;
  readonly total: number;
}
export interface RcsTemplateFormSummary {
  readonly id: string;
  readonly name: string;
  readonly card_type: string;
  readonly biz_conditions: readonly string[];
  readonly biz_category: string;
  readonly biz_service: string;
  readonly register_date?: string;
  readonly update_date?: string;
}
export interface RcsTemplateFormDetail extends RcsTemplateFormSummary {
  readonly product_code: string;
  readonly spec: string;
  readonly messagebase_info: RcsTemplateOpaqueObject;
  readonly policy_info: RcsTemplateFormPolicy;
  readonly params: readonly RcsTemplateFormParam[];
  readonly formatted_string: RcsTemplateOpaqueObject;
  readonly media: readonly RcsTemplateFormLogo[];
  readonly guide_info: RcsTemplateFormGuide;
  readonly detail_info: RcsTemplateOpaqueObject;
}
export interface RcsTemplateFormPage {
  readonly forms: readonly RcsTemplateFormSummary[];
  readonly offset: number;
  readonly limit: number;
  readonly total: number;
}

const summaryKeys = ["id", "name", "form_id", "brand_id", "status", "approval_result"];
const summaryOptional = [
  "group_id", "approval_reason", "register_date", "approval_date", "update_date",
  "register_id", "update_id",
];
const detailKeys = [
  ...summaryKeys, "product_code", "spec", "formatted_string", "guide_info", "policy_info",
  "params", "files", "card_type", "attributes",
];
const formKeys = ["id", "name", "card_type", "biz_conditions", "biz_category", "biz_service"];
const formOptional = ["register_date", "update_date"];
const guideKeys = [
  "max_line_count", "max_display_text", "max_description_size", "image_width", "image_height",
];
const policyBooleans = ["buttons_allowed", "ad_header_allowed", "ad_body_allowed"];
const policyNumbers = [
  "card_count", "max_title_size", "max_button_count", "max_description_size", "max_media_size",
];
const paramTypes = ["string", "file", "button", "layout"];
const logoTypes = ["icon", "profile", "background"];
const dateKeys = [
  "group_id", "register_date", "approval_date", "update_date", "register_id", "update_id",
];

function guide(value: unknown): RcsTemplateFormGuide {
  const row = exact(value, guideKeys, [
    "product_card_type", "release_date", "summary", "characters_per_line", "combinations",
  ]);
  if (guideKeys.some((key) => !rcsCount(row[key], 100000))) rcsFail();
  rcsOptionalText(row, ["product_card_type", "release_date", "summary"], 10000);
  if (row.characters_per_line !== undefined) rcsOpaque(row.characters_per_line);
  if (row.combinations !== undefined) {
    if (!Array.isArray(row.combinations)) rcsFail();
    for (const item of row.combinations as unknown[]) rcsOpaque(item);
  }
  return row as unknown as RcsTemplateFormGuide;
}
function policy(value: unknown): RcsTemplateFormPolicy {
  const row = exact(value, [...policyBooleans, ...policyNumbers]);
  if (
    policyBooleans.some((key) => typeof row[key] !== "boolean") ||
    policyNumbers.some((key) => !rcsCount(row[key], 2097152000))
  )
    rcsFail();
  return row as unknown as RcsTemplateFormPolicy;
}
function params(value: unknown): RcsTemplateFormParam[] {
  if (!Array.isArray(value)) rcsFail();
  return (value as unknown[]).map((item) => {
    const row = exact(item, ["param", "mandatory", "type"], [
      "content_type", "str_size", "file_size", "regex", "verification", "image_width",
      "image_height", "coupling_id", "input_text", "relation_id", "set_view_all", "view_all",
    ]);
    if (!rcsText(row.param, 80) || typeof row.mandatory !== "boolean") rcsFail();
    rcsPick(paramTypes, row.type);
    for (const key of ["str_size", "file_size", "image_width", "image_height"])
      if (row[key] !== undefined && !rcsCount(row[key], 20971520, 1)) rcsFail();
    if (row.view_all !== undefined && !rcsCount(row.view_all, 9007199254740991)) rcsFail();
    if (row.set_view_all !== undefined && row.set_view_all !== true) rcsFail();
    rcsOptionalText(
      row,
      ["content_type", "regex", "coupling_id", "input_text", "relation_id"],
      1024,
    );
    if (row.verification !== undefined) {
      if (!Array.isArray(row.verification)) rcsFail();
      for (const entry of row.verification as unknown[]) if (!rcsText(entry, 1024)) rcsFail();
    }
    return row as unknown as RcsTemplateFormParam;
  });
}
function providerFiles(value: unknown, brand: string): RcsTemplateProviderFile[] {
  if (!Array.isArray(value)) rcsFail();
  return (value as unknown[]).map((item) => {
    const row = exact(item, ["id", "brand_id", "file_name", "width", "height"]);
    if (
      !rcsProviderID.test(String(row.id)) ||
      (row.brand_id !== brand && row.brand_id !== "common") ||
      !rcsText(row.file_name, 255) ||
      !rcsCount(row.width, 16384, 1) ||
      !rcsCount(row.height, 16384, 1)
    )
      rcsFail();
    return row as unknown as RcsTemplateProviderFile;
  });
}
export function rcsLogo(value: unknown): RcsTemplateFormLogo {
  const row = exact(value, ["id", "file_name"], ["type_name", "width", "height"]);
  if (!rcsProviderID.test(String(row.id)) || !rcsText(row.file_name, 255)) rcsFail();
  if (row.type_name !== undefined) rcsPick(logoTypes, row.type_name);
  for (const key of ["width", "height"])
    if (row[key] !== undefined && !rcsCount(row[key], 16384, 1)) rcsFail();
  return row as unknown as RcsTemplateFormLogo;
}
export function rcsSummary(
  value: unknown,
  brand: string,
  id?: string,
  wide = false,
): RcsTemplateSummary {
  const row = exact(value, summaryKeys, summaryOptional);
  if (
    !(wide ? rcsProviderID : rcsTemplateID).test(String(row.id)) ||
    (id !== undefined && row.id !== id) ||
    !rcsText(row.name, wide ? 200 : 40) ||
    !rcsTemplateID.test(String(row.form_id)) ||
    row.brand_id !== brand
  )
    rcsFail();
  rcsPick(rcsStatuses, row.status);
  rcsPick(rcsApprovals, row.approval_result);
  if (row.approval_reason !== undefined && !rcsText(row.approval_reason, 2000, 0)) rcsFail();
  rcsOptionalText(row, dateKeys, 128);
  return row as unknown as RcsTemplateSummary;
}
export function rcsDetail(
  value: unknown,
  brand: string,
  id: string,
  wide: boolean,
): RcsTemplateDetail {
  const row = exact(value, detailKeys, [...summaryOptional, "input_text"]);
  // projection-lint: validate-only (the summary members are scalars of row itself)
  rcsSummary(rcsPickKeys(row, [...summaryKeys, ...summaryOptional]), brand, id, wide);
  if (!rcsText(row.spec, 1000) || !rcsText(row.card_type, 100)) rcsFail();
  if (wide) rcsPick(rcsProducts, row.product_code);
  else if (!rcsText(row.product_code, 100)) rcsFail();
  rcsOpaque(row.formatted_string);
  row.guide_info = guide(row.guide_info);
  row.policy_info = policy(row.policy_info);
  row.params = params(row.params);
  row.files = providerFiles(row.files, brand);
  if (!Array.isArray(row.attributes)) rcsFail();
  for (const entry of row.attributes as unknown[]) if (!rcsText(entry, 200)) rcsFail();
  if (row.input_text !== undefined && !rcsText(row.input_text, 10000, 0)) rcsFail();
  return row as unknown as RcsTemplateDetail;
}
export function rcsFormSummary(value: unknown, id?: string): RcsTemplateFormSummary {
  const row = exact(value, formKeys, formOptional);
  if (
    !rcsTemplateID.test(String(row.id)) ||
    (id !== undefined && row.id !== id) ||
    !rcsText(row.name, 200) ||
    !rcsText(row.card_type, 100) ||
    !rcsText(row.biz_category, 200, 0) ||
    !rcsText(row.biz_service, 100, 0) ||
    !Array.isArray(row.biz_conditions)
  )
    rcsFail();
  for (const entry of row.biz_conditions as unknown[]) if (!rcsText(entry, 200)) rcsFail();
  rcsOptionalText(row, formOptional, 128);
  return row as unknown as RcsTemplateFormSummary;
}
export function rcsFormDetail(value: unknown, id: string): RcsTemplateFormDetail {
  const row = exact(
    value,
    [...formKeys, "product_code", "spec", "messagebase_info", "policy_info", "params",
      "formatted_string", "media", "guide_info", "detail_info"],
    formOptional,
  );
  // projection-lint: validate-only (the summary members are scalars of row itself)
  rcsFormSummary(rcsPickKeys(row, [...formKeys, ...formOptional]), id);
  if (!rcsText(row.product_code, 100) || !rcsText(row.spec, 1000)) rcsFail();
  rcsOpaque(row.messagebase_info);
  rcsOpaque(row.formatted_string);
  rcsOpaque(row.detail_info);
  row.policy_info = policy(row.policy_info);
  row.params = params(row.params);
  row.guide_info = guide(row.guide_info);
  if (!Array.isArray(row.media)) rcsFail();
  row.media = (row.media as unknown[]).map((item) => rcsLogo(item));
  return row as unknown as RcsTemplateFormDetail;
}
// A page echoes the canonical request window, so a page that disagrees with the window this
// client asked for is drift rather than a silently accepted result.
export function rcsPage(
  value: unknown,
  rows: string,
  offset: number | undefined,
  limit: number | undefined,
): Record<string, unknown> {
  const row = exact(value, [rows, "offset", "limit", "total"]);
  if (
    !Array.isArray(row[rows]) ||
    !rcsCount(row.offset, 2147483647) ||
    !rcsCount(row.limit, 1000, 1) ||
    !rcsCount(row.total, 9007199254740991) ||
    (offset !== undefined && row.offset !== offset) ||
    (limit !== undefined && row.limit !== limit) ||
    (row[rows] as unknown[]).length > Number(row.limit)
  )
    rcsFail();
  return row;
}
