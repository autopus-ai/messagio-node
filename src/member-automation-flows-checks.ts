// The member checks every automation definition shape shares (contracts/v1/automation-flow.schema.json):
// closed records, bounded text and integers, the filter operand rule and a variable's source.

export const nodeID = /^[a-z][a-z0-9_]{0,31}$/;
export const eventName = /^[a-z][a-z0-9_.:]{0,63}$/;
export const attributeKey = /^[a-z][a-z0-9_]{0,39}$/;
export const segmentID = /^seg_[0-9a-f]{32}$/;
export const clock = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const path = "(\\.[A-Za-z0-9_]{1,64}){0,2}";
const attribute = "profile\\.attributes\\.[a-z][a-z0-9_]{0,39}";
export const triggerField = new RegExp(`^(event\\.name|properties\\.[A-Za-z0-9_]{1,64}${path})$`);
export const propertyField = new RegExp(`^properties\\.[A-Za-z0-9_]{1,64}${path}$`);
export const variableField = new RegExp(`^(event\\.name|properties\\.[A-Za-z0-9_]{1,64}${path}|${attribute})$`);
export const conditionField = new RegExp(
  `^(event\\.name|profile\\.(consent_marketing|consent_analytics|has_contact|score)|properties\\.[A-Za-z0-9_]{1,64}${path}|${attribute})$`,
);

export type Row = Record<string, unknown>;
export const record = (value: unknown): value is Row =>
  !!value && typeof value === "object" && !Array.isArray(value);
// only answers whether a record carries the required keys and nothing undeclared.
export function only(value: unknown, required: string[], optional: string[] = []): value is Row {
  if (!record(value)) return false;
  const keys = Object.keys(value);
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  );
}
export const text = (value: unknown, maximum: number, minimum = 0) =>
  typeof value === "string" && value.length >= minimum && value.length <= maximum;
export const matches = (value: unknown, pattern: RegExp) =>
  typeof value === "string" && pattern.test(value);
export const integer = (value: unknown, minimum: number, maximum = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
const scalar = (value: unknown) =>
  text(value, 256) || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
const ops = ["eq", "neq", "in", "gt", "gte", "lt", "lte", "exists"];

// operand applies the shared op rule: exists takes no value, in takes 1 to 20 scalars and every
// other op one scalar.
export function operand(row: Row): boolean {
  if (!ops.includes(row.op as string)) return false;
  if (row.op === "exists") return !("value" in row);
  if (row.op === "in")
    return Array.isArray(row.value) && row.value.length >= 1 && row.value.length <= 20 && row.value.every(scalar);
  return scalar(row.value);
}
export const predicate = (value: unknown) => only(value, ["op"], ["value"]) && operand(value);
// filters checks at most three filters on fields the pattern admits.
export const filters = (value: unknown, field: RegExp) =>
  Array.isArray(value) &&
  value.length <= 3 &&
  value.every((row) => only(row, ["field", "op"], ["value"]) && matches(row.field, field) && operand(row));

// variable is a value source: exactly one of a readable field and a literal.
export function variable(value: unknown): boolean {
  if (!only(value, [], ["field", "literal"])) return false;
  if (("field" in value) === ("literal" in value)) return false;
  return "field" in value ? matches(value.field, variableField) : text(value.literal, 256);
}
// values checks a map of at most maximum value sources under keys of the attribute-key shape.
export const values = (value: unknown, maximum: number) =>
  record(value) &&
  Object.keys(value).length <= maximum &&
  Object.entries(value).every(([key, row]) => attributeKey.test(key) && variable(row));
