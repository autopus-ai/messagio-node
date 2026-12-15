import { MsgmcpError } from "./errors.js";
import { exact, version } from "./member-projections.js";
import { check } from "./validation.js";

// Shared shape checks of the head-108 CRM family. An answer outside the contract is a protocol
// failure, never a repaired value; a request outside it is refused before anything is sent.
export function refuse(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("protocol");
}
export const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
export const oneOf = <T extends string>(values: readonly T[]) => (value: unknown): value is T =>
  values.includes(value as T);
// Head 108 answers RFC 3339 instants; an explicit offset is the same instant as its Z form.
export const instant = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  Number.isFinite(Date.parse(value));
export const instantOrNull = (value: unknown): value is string | null =>
  value === null || instant(value);
export const bounded = (value: unknown, minimum: number, maximum: number): value is number =>
  Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
// JSON Schema counts characters as code points, so a surrogate pair is one character.
export const named = (value: unknown, maximum = 64): value is string =>
  typeof value === "string" && [...value].length >= 1 && [...value].length <= maximum;
export const stringList = (value: unknown, maximum: number, length = 255): value is string[] =>
  Array.isArray(value) &&
  value.length <= maximum &&
  value.every((item) => typeof item === "string" && item.length >= 1 && item.length <= length);

export const tagID = /^tag_[0-9a-f]{32}$/;
export const segmentID = /^seg_[0-9a-f]{32}$/;
export const keyID = /^[0-9a-f]{32}$/;
export const kidPattern = /^ik_[0-9a-f]{16}$/;
export const profileID = /^prf_[0-9a-f]{32}$/;
export const attributeKey = /^[a-z][a-z0-9_]{0,39}$/;
export const contactID = /^[A-Za-z0-9_-]{1,128}$/;
export const reservedAttributeKeys = ["phone", "email", "name", "external_id"];

// item answers the projected row of one list member, so every list is checked row by row.
export function listOf<T>(value: unknown, member: string, item: (row: unknown) => T): Record<string, T[]> {
  const row = exact(value, [member]);
  refuse(Array.isArray(row[member]));
  return { [member]: (row[member] as unknown[]).map(item) };
}
// stamped checks the common version and timestamps of a versioned row.
export function stamped(row: Record<string, unknown>, keys: readonly string[]): void {
  refuse(version(row.version));
  for (const key of keys) refuse(instant(row[key]));
}

// fields copies the declared fields a caller stated and refuses any other key, so the body is
// exactly what the caller wrote and never a value this client invented. checks validates each
// stated field; a field without a check is refused, which keeps the two lists in step.
export function fields(
  input: unknown,
  required: readonly string[],
  optional: readonly string[],
  checks: Record<string, (value: unknown) => boolean>,
): Record<string, unknown> {
  check(record(input));
  const keys = Object.keys(input);
  check(required.every((key) => keys.includes(key)));
  check(keys.every((key) => required.includes(key) || optional.includes(key)));
  const body: Record<string, unknown> = {};
  for (const key of [...required, ...optional]) {
    if (!keys.includes(key)) continue;
    check(checks[key]?.(input[key]));
    body[key] = input[key];
  }
  return body;
}
// A patch names its base version and changes at least one field (minProperties: 2).
export function patchFields(
  input: unknown,
  optional: readonly string[],
  checks: Record<string, (value: unknown) => boolean>,
  minimumVersion = 1,
): Record<string, unknown> {
  const body = fields(input, ["expected_version"], optional, {
    ...checks,
    expected_version: (value) => bounded(value, minimumVersion, Number.MAX_SAFE_INTEGER),
  });
  check(Object.keys(body).length >= 2);
  return body;
}
// A condition is an object of at most 16 members whose JSON stays within the 4 KiB the server
// stores; anything else is refused before it can reach the evaluator.
export const condition = (value: unknown): value is Record<string, unknown> =>
  record(value) &&
  Object.keys(value).length <= 16 &&
  new TextEncoder().encode(JSON.stringify(value)).length <= 4096;

const hexColor = /^#[0-9a-fA-F]{6}$/;
// style holds a look to its declared members (the style of crm-growth.schema.json and crm-onsite.schema.json); the server proves the rest.
export function style(value: unknown): boolean {
  if (!record(value)) return false;
  const checks: Record<string, (member: unknown) => boolean> = {
    accent: (color) => typeof color === "string" && hexColor.test(color),
    accent_text: (color) => typeof color === "string" && hexColor.test(color),
    background: (color) => typeof color === "string" && hexColor.test(color),
    text: (color) => typeof color === "string" && hexColor.test(color),
    radius: (radius) => Number.isInteger(radius) && (radius as number) >= 0 && (radius as number) <= 24,
    button: oneOf(["filled", "outline"] as const),
    logo_url: (url) => typeof url === "string" && url.length <= 512 && url.startsWith("https://"),
  };
  return Object.entries(value).every(([key, member]) => Object.hasOwn(checks, key) && checks[key](member));
}
