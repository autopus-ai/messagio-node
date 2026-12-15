import type { Shape } from "./operation.js";

// Strict decode of an answer against its generated shape: scalar types, integers, enum and const
// values, required properties, array items, map values, nullables and unions are checked.
// Properties the shape does not name are tolerated, so a server can add fields without
// breaking deployed clients. This is a type check, not a privacy boundary: callers that must
// not expose a field project the result themselves.

export type ShapeTable = Readonly<Record<string, Shape>>;

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function conforms(value: unknown, shape: Shape, table: ShapeTable): boolean {
  switch (shape) {
    case "*": return true;
    case "s": return typeof value === "string";
    case "n": return typeof value === "number";
    case "i": return Number.isInteger(value);
    case "b": return typeof value === "boolean";
    case "z": return value === null;
  }
  if ("r" in shape) {
    const target = table[shape.r];
    return target === undefined || conforms(value, target, table);
  }
  if ("a" in shape) return Array.isArray(value) && value.every((item) => conforms(item, shape.a, table));
  if ("m" in shape) return record(value) && Object.values(value).every((item) => conforms(item, shape.m, table));
  if ("e" in shape) return shape.e.includes(value as string | number);
  if ("c" in shape) return JSON.stringify(value) === JSON.stringify(shape.c);
  if ("u" in shape) return shape.u.some((member) => conforms(value, member, table));
  if ("n" in shape) return value === null || conforms(value, shape.n, table);
  if (!record(value)) return false;
  for (const [name, [property, required]] of Object.entries(shape.o)) {
    if (!Object.hasOwn(value, name)) {
      if (required) return false;
    } else if (!conforms(value[name], property, table)) return false;
  }
  return true;
}
