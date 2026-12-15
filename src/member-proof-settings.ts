import { MemberTransport } from "./member-transport.js";
import { MsgmcpError } from "./errors.js";
import { exact, instant } from "./member-projections.js";
import { check, visible } from "./validation.js";
import type { RequestOptions, SendOptions } from "./types.js";

export type ProofSettingsTaxType =
  | "CHARGE" | "USAGE" | "BILLING" | "MINUS" | "SAVEPLAN" | "REFUND_FEE";
export type ProofSettingsCashType = "INCOME_DEDUCTION" | "EXPENSE_PROOF";
export type ProofSettingsVerificationState = "NOT_REQUIRED" | "UNVERIFIED";

export interface ProofSettingsNone {
  method: "NONE";
}
// A request may carry the hyphenated business number the contract allows; a response only
// ever carries the ten-digit canonical form the server stored.
export interface ProofSettingsTax {
  method: "TAX_INVOICE";
  type: ProofSettingsTaxType;
  business_number: string;
  emails: string[];
  company_name: string;
  representative_name: string;
  business_type: string;
  business_item: string;
  address: string;
  address_detail?: string;
}
interface ProofSettingsCash {
  method: "CASH_RECEIPT";
  type: ProofSettingsCashType;
  name: string;
}
// A request may offer a cash identity; a response only ever carries its mask.
export interface ProofSettingsCashInput extends ProofSettingsCash {
  identity_number?: string;
}
export interface ProofSettingsCashView extends ProofSettingsCash {
  identity_mask: string;
}
export type ProofSettingsInput =
  ProofSettingsNone | ProofSettingsTax | ProofSettingsCashInput;
export type ProofSettingsDocument =
  ProofSettingsNone | ProofSettingsTax | ProofSettingsCashView;
export interface ProofSettingsView {
  workspace_id: string;
  version: number;
  settings: ProofSettingsDocument;
  verification_state: ProofSettingsVerificationState;
  updated_at?: string;
}
export interface ProofSettingsReplaceInput {
  expected_version: number;
  settings: ProofSettingsInput;
}

const maxVersion = 9007199254740991;
const taxTypes: Record<string, true> = {
  CHARGE: true, USAGE: true, BILLING: true,
  MINUS: true, SAVEPLAN: true, REFUND_FEE: true,
};
const cashTypes: Record<string, true> = {
  INCOME_DEDUCTION: true, EXPENSE_PROOF: true,
};
const taxFields = [
  "method", "type", "business_number", "emails", "company_name",
  "representative_name", "business_type", "business_item", "address",
] as const;
const drift = (): never => {
  throw new MsgmcpError("protocol");
};
// settingsVersion is zero-based here: an unset preference is version 0, unlike the member
// families whose versions start at 1, so the shared version guard does not apply.
const settingsVersion = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= maxVersion;
const text = (value: unknown, min: 0 | 1): value is string =>
  typeof value === "string" &&
  value.length >= min &&
  new TextEncoder().encode(value).length <= 2000 &&
  !/[\p{Cc}]/u.test(value.replace(/[\t\r\n]/g, "")) &&
  (min === 0 || value.trim().length > 0);
const mailbox = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length >= 1 &&
  value.length <= 320 &&
  !/[\s\p{Cc}]/u.test(value);

function settingsDocument(value: unknown): ProofSettingsDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) return drift();
  const method = (value as Record<string, unknown>).method;
  if (method === "NONE") {
    return exact(value, ["method"]) as { method: "NONE" };
  }
  if (method === "TAX_INVOICE") {
    const row = exact(value, taxFields, ["address_detail"]);
    if (
      taxTypes[row.type as string] !== true ||
      !(
        typeof row.business_number === "string" &&
        /^[0-9]{10}$/.test(row.business_number)
      ) ||
      !Array.isArray(row.emails) ||
      row.emails.length < 1 ||
      row.emails.length > 2 ||
      !row.emails.every(mailbox) ||
      !text(row.company_name, 1) ||
      !text(row.representative_name, 0) ||
      !text(row.business_type, 1) ||
      !text(row.business_item, 1) ||
      !text(row.address, 1) ||
      (Object.hasOwn(row, "address_detail") && !text(row.address_detail, 0))
    )
      return drift();
    const tax: ProofSettingsTax = {
      method: "TAX_INVOICE",
      type: row.type as ProofSettingsTaxType,
      business_number: row.business_number,
      emails: [...row.emails],
      company_name: row.company_name,
      representative_name: row.representative_name,
      business_type: row.business_type,
      business_item: row.business_item,
      address: row.address,
    };
    if (Object.hasOwn(row, "address_detail"))
      tax.address_detail = row.address_detail as string;
    return tax;
  }
  if (method === "CASH_RECEIPT") {
    const row = exact(value, ["method", "type", "name", "identity_mask"]);
    if (
      cashTypes[row.type as string] !== true ||
      !text(row.name, 1) ||
      !(
        typeof row.identity_mask === "string" &&
        /^\*{6,14}[0-9]{4}$/.test(row.identity_mask)
      )
    )
      return drift();
    return {
      method: "CASH_RECEIPT",
      type: row.type as ProofSettingsCashType,
      name: row.name,
      identity_mask: row.identity_mask,
    };
  }
  return drift();
}

// The view's declared invariants are part of the contract: version 0 is the unset preference
// with no revision timestamp, and only the NONE method is NOT_REQUIRED.
function view(value: unknown): ProofSettingsView {
  const row = exact(
    value,
    ["workspace_id", "version", "settings", "verification_state"],
    ["updated_at"],
  );
  if (
    !(typeof row.workspace_id === "string" && /^[!-~]{1,128}$/.test(row.workspace_id)) ||
    !settingsVersion(row.version) ||
    (row.verification_state !== "NOT_REQUIRED" &&
      row.verification_state !== "UNVERIFIED") ||
    (Object.hasOwn(row, "updated_at") && !instant(row.updated_at))
  )
    return drift();
  const settings = settingsDocument(row.settings);
  const stamped = Object.hasOwn(row, "updated_at");
  const required = settings.method === "NONE" ? "NOT_REQUIRED" : "UNVERIFIED";
  if (
    row.verification_state !== required ||
    (row.version === 0 && (settings.method !== "NONE" || stamped)) ||
    (row.version > 0 && !stamped)
  )
    return drift();
  const projected: ProofSettingsView = {
    workspace_id: row.workspace_id,
    version: row.version,
    settings,
    verification_state: row.verification_state,
  };
  if (stamped) projected.updated_at = row.updated_at as string;
  return projected;
}

function settingsBody(input: ProofSettingsInput): Record<string, unknown> {
  check(input && typeof input === "object" && !Array.isArray(input));
  const keys = Object.keys(input);
  if (input.method === "NONE") {
    check(keys.length === 1);
    return { method: "NONE" };
  }
  if (input.method === "TAX_INVOICE") {
    check(
      keys.every(
        (key) =>
          key === "address_detail" ||
          (taxFields as readonly string[]).includes(key),
      ) && taxFields.every((field) => keys.includes(field)),
    );
    check(
      taxTypes[input.type] === true &&
        typeof input.business_number === "string" &&
        /^-*([0-9]-*){10}$/.test(input.business_number) &&
        Array.isArray(input.emails) &&
        input.emails.length >= 1 &&
        input.emails.length <= 2 &&
        input.emails.every(mailbox) &&
        text(input.company_name, 1) &&
        text(input.representative_name, 0) &&
        text(input.business_type, 1) &&
        text(input.business_item, 1) &&
        text(input.address, 1),
    );
    const body: Record<string, unknown> = {
      method: "TAX_INVOICE",
      type: input.type,
      business_number: input.business_number,
      emails: input.emails,
      company_name: input.company_name,
      representative_name: input.representative_name,
      business_type: input.business_type,
      business_item: input.business_item,
      address: input.address,
    };
    if (keys.includes("address_detail")) {
      check(text(input.address_detail, 0));
      body.address_detail = input.address_detail;
    }
    return body;
  }
  check(input.method === "CASH_RECEIPT");
  check(
    keys.includes("type") &&
      keys.includes("name") &&
      keys.every((key) =>
        ["method", "type", "name", "identity_number"].includes(key),
      ) &&
      cashTypes[input.type] === true &&
      text(input.name, 1),
  );
  const body: Record<string, unknown> = {
    method: "CASH_RECEIPT",
    type: input.type,
    name: input.name,
  };
  // An omitted cash identity preserves an existing same-type identity server-side; this
  // client never invents one.
  if (keys.includes("identity_number")) {
    check(typeof input.identity_number === "string" && input.identity_number.length >= 10);
    body.identity_number = input.identity_number;
  }
  return body;
}

// MemberProofSettings owns the member-facing proof preference document (PFS01, PFS02). The
// operator routes PFS03/PFS04 are not part of the member surface.
export class MemberProofSettings {
  #transport: MemberTransport;
  constructor(transport: MemberTransport) {
    this.#transport = transport;
  }
  async get(options: RequestOptions = {}): Promise<ProofSettingsView> {
    return view(
      await this.#transport.request(this.#path(), "GET", 200, options),
    );
  }
  // The PUT carries the caller's expected version: the write is a compare-and-set and this
  // client never reads the current version to discover it.
  async replace(
    input: ProofSettingsReplaceInput,
    options: SendOptions,
  ): Promise<ProofSettingsView> {
    check(input && typeof input === "object");
    check(
      Object.keys(input).length === 2 &&
        Object.hasOwn(input, "expected_version") &&
        Object.hasOwn(input, "settings"),
    );
    check(settingsVersion(input.expected_version));
    check(visible(options?.idempotencyKey, 128));
    const body = JSON.stringify({
      expected_version: input.expected_version,
      settings: settingsBody(input.settings),
    });
    return view(
      await this.#transport.request(
        this.#path(),
        "PUT",
        200,
        options,
        body,
        options.idempotencyKey,
      ),
    );
  }
  #path(): string {
    return this.#transport.v1("/proof-settings");
  }
}
