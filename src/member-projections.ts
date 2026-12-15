import { MsgmcpError } from "./errors.js";
import { check, visible } from "./validation.js";
import type {
  AdvertisingCompliance,
  AdvertisingElement,
  KakaoGroupAssignment,
  KakaoGroupAssignmentPage,
  KakaoGroupAssignmentQuery,
  PaymentMethod,
  PaymentMethodList,
  PaymentMethodVersionInput,
} from "./member-types.js";

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const fail = (): never => {
  throw new MsgmcpError("protocol");
};
// exact reads a response record forward-compatibly: every required member must be present (a
// missing one is a protocol failure), and the record is projected onto its declared members, so a
// member a newer server added is dropped - never refused and never passed on to the caller. Types,
// enums and bounds of the declared members stay each projection's own checks.
export function exact(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (!record(value) || required.some((key) => !Object.hasOwn(value, key)))
    return fail();
  const declared: Record<string, unknown> = {};
  for (const key of [...required, ...optional])
    if (Object.hasOwn(value, key)) declared[key] = value[key];
  return declared;
}
// closed is exact for content a member authored and the server stores verbatim (a brand
// template's body): an undeclared member is refused, because dropping it would hand the caller a
// body that a later update would silently write back without it.
export function closed(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (
    !record(value) ||
    Object.keys(value).some((key) => !required.includes(key) && !optional.includes(key))
  )
    return fail();
  return exact(value, required, optional);
}
export const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
export const cursor = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{1,2048}$/.test(value);
export const version = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 1;
export const instant = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value));

export function groupAssignment(
  value: unknown,
  profileID: string,
  groupID?: string,
): KakaoGroupAssignment {
  const row = exact(value, [
    "id",
    "profile_id",
    "group_id",
    "state",
    "version",
    "created_at",
    "updated_at",
  ]);
  if (
    !identifier(row.id) ||
    row.profile_id !== profileID ||
    !identifier(row.group_id) ||
    (groupID !== undefined && row.group_id !== groupID) ||
    (row.state !== "ACTIVE" && row.state !== "RELEASED") ||
    !version(row.version) ||
    !instant(row.created_at) ||
    !instant(row.updated_at)
  )
    return fail();
  return {
    id: row.id,
    profile_id: row.profile_id,
    group_id: row.group_id,
    state: row.state,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
export function groupAssignmentPage(
  value: unknown,
  profileID: string,
  query: KakaoGroupAssignmentQuery,
): KakaoGroupAssignmentPage {
  const root = exact(value, ["assignments", "next_after_group_id"]);
  if (
    !Array.isArray(root.assignments) ||
    root.assignments.length > (query.limit ?? 20) ||
    (root.next_after_group_id !== "" &&
      !identifier(root.next_after_group_id))
  )
    return fail();
  const seen = new Set<string>();
  const assignments = root.assignments.map((entry) => {
    const assignment = groupAssignment(entry, profileID);
    if (seen.has(assignment.group_id)) return fail();
    seen.add(assignment.group_id);
    return assignment;
  });
  return {
    assignments,
    next_after_group_id: root.next_after_group_id as string,
  };
}
export function paymentMethod(
  value: unknown,
  expectedID?: string,
): PaymentMethod {
  // The kind decides which single field the row projects, so the declared key set is
  // decided before the row is read: an account carrying `card_company`, or a card carrying
  // `bank_code`, carries a field its kind does not declare, which is dropped, never projected.
  const kind = record(value) ? value.kind : undefined;
  if (kind !== "CARD" && kind !== "ACCOUNT") return fail();
  const row = exact(value, [
    "id",
    "role",
    "kind",
    kind === "CARD" ? "card_company" : "bank_code",
    "masked_number",
    "registered_at",
    "version",
    "verification_warning",
  ]);
  if (
    !visible(row.id, 128) ||
    (expectedID !== undefined && row.id !== expectedID) ||
    (row.role !== "PRIMARY" && row.role !== "SECONDARY") ||
    typeof row.masked_number !== "string" ||
    !/^[0-9*-]{8,32}$/.test(row.masked_number) ||
    !instant(row.registered_at) ||
    !version(row.version) ||
    typeof row.verification_warning !== "boolean"
  )
    return fail();
  const shared = {
    id: row.id as string,
    role: row.role as "PRIMARY" | "SECONDARY",
    masked_number: row.masked_number,
    registered_at: row.registered_at as string,
    version: row.version as number,
    verification_warning: row.verification_warning,
  };
  if (kind === "ACCOUNT") {
    // A bank code is the provider's three-digit institution code, and it is the whole of
    // what an account projects besides its masked number.
    if (typeof row.bank_code !== "string" || !/^[0-9]{3}$/.test(row.bank_code))
      return fail();
    // The registration is the authentication: an account has no probe debit to fail.
    if (row.verification_warning) return fail();
    return { ...shared, kind: "ACCOUNT", bank_code: row.bank_code };
  }
  if (
    typeof row.card_company !== "string" ||
    row.card_company.length < 1 ||
    row.card_company.length > 64
  )
    return fail();
  return { ...shared, kind: "CARD", card_company: row.card_company };
}
export function paymentMethodList(value: unknown): PaymentMethodList {
  const root = exact(value, ["methods"]);
  if (!Array.isArray(root.methods) || root.methods.length > 5) return fail();
  const seen = new Set<string>();
  const methods = root.methods.map((entry) => {
    const method = paymentMethod(entry);
    if (seen.has(method.id)) return fail();
    seen.add(method.id);
    return method;
  });
  // A stored instrument set carries at most one primary method; two would leave the caller
  // guessing which instrument a charge would use.
  if (methods.filter((method) => method.role === "PRIMARY").length > 1)
    return fail();
  return { methods };
}
// The element vocabulary. An unrecognised value is rejected rather than shown.
const advertisingElements: Record<string, true> = {
  AD_PREFIX: true,
  UNSUBSCRIBE_NUMBER: true,
  COMPANY_NAME: true,
};
// advertisingCompliance projects the computed label state. The server omits `missing` when
// nothing is missing, which is the only shape freedom here: every other field is stated, and
// an element name this client does not know is a protocol failure, because a composer shown
// an unnamed requirement cannot satisfy it.
export function advertisingCompliance(value: unknown): AdvertisingCompliance {
  const row = exact(
    value,
    ["required", "complete", "enforced", "stage"],
    ["missing"],
  );
  if (
    typeof row.required !== "boolean" ||
    typeof row.complete !== "boolean" ||
    typeof row.enforced !== "boolean" ||
    (row.stage !== "WARN" && row.stage !== "ENFORCE") ||
    // The stage is the enforced flag spelled out; a pair that disagreed would leave the
    // caller choosing which half to believe.
    row.enforced !== (row.stage === "ENFORCE") ||
    (row.missing !== undefined && !Array.isArray(row.missing))
  )
    return fail();
  const missing = ((row.missing as unknown[]) ?? []).map((element) =>
    typeof element === "string" && advertisingElements[element]
      ? (element as AdvertisingElement)
      : fail(),
  );
  // Completeness is exactly "nothing is missing"; a state that claimed otherwise would make
  // the flag and the list two different answers.
  if (row.complete !== (missing.length === 0)) return fail();
  if (new Set(missing).size !== missing.length) return fail();
  // Nothing is required of a non-advertising send, so it can never be missing an element.
  if (!row.required && missing.length > 0) return fail();
  return {
    required: row.required,
    complete: row.complete,
    missing,
    enforced: row.enforced,
    stage: row.stage,
  };
}
// pageQuery builds the bounded limit/cursor query the member reads share. No default limit is
// sent: an omitted limit is the server's documented default, not a value this client invents.
export function pageQuery(
  value: unknown,
  cursorName: "cursor" | "after_group_id",
  maximum: number,
): string {
  check(
    record(value) &&
      Object.keys(value).every(
        (key) => key === "limit" || key === cursorName,
      ),
  );
  const params = new URLSearchParams();
  if (value.limit !== undefined) {
    check(
      Number.isInteger(value.limit) &&
        Number(value.limit) >= 1 &&
        Number(value.limit) <= maximum,
    );
    params.set("limit", String(value.limit));
  }
  const position = value[cursorName];
  if (position !== undefined) {
    check(cursorName === "cursor" ? cursor(position) : identifier(position));
    params.set(cursorName, position as string);
  }
  return params.size === 0 ? "" : "?" + params.toString();
}
export function expectedVersionBody(input: PaymentMethodVersionInput): string {
  check(
    record(input) &&
      Object.keys(input).length === 1 &&
      version(input.expected_version),
  );
  return JSON.stringify({ expected_version: input.expected_version });
}
