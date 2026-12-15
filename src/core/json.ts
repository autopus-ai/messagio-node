import { MsgmcpError } from "../errors.js";

// Strict JSON for the generated operations. Decoding refuses what JSON.parse would silently
// resolve (a duplicated key keeps the last value) and bounds nesting and token count, so a
// hostile or confused answer cannot pick which of two values a caller sees or exhaust memory.

export interface JsonLimits {
  // Containers nested deeper than this are refused; the outermost container counts 1.
  readonly depth: number;
  // Values (scalars and containers) beyond this count are refused.
  readonly tokens: number;
}

export type JsonFailure = "invalid_json" | "duplicate_key" | "depth_exceeded" | "token_limit";

export class JsonError extends Error {
  readonly reason: JsonFailure;
  constructor(reason: JsonFailure) {
    super(`json ${reason}`);
    this.reason = reason;
  }
}

const whitespace = new Set([" ", "\t", "\r", "\n"]);
const numberPattern = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const literals = [["true", true], ["false", false], ["null", null]] as const;

export function parseStrict(text: string, limits: JsonLimits): unknown {
  let at = 0;
  let tokens = 0;
  const fail = (reason: JsonFailure = "invalid_json"): never => {
    throw new JsonError(reason);
  };
  const space = () => {
    while (whitespace.has(text[at])) at++;
  };
  const string = (): string => {
    const start = at++;
    for (;;) {
      const c = text[at++];
      if (c === undefined) return fail();
      if (c === "\\") at++;
      else if (c === '"') break;
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(text.slice(start, at));
    } catch {
      return fail();
    }
    return (decoded as string).isWellFormed() ? (decoded as string) : fail();
  };
  const value = (depth: number): unknown => {
    space();
    if (++tokens > limits.tokens) fail("token_limit");
    const c = text[at];
    if (c === '"') return string();
    if (c === "{" || c === "[") {
      if (depth + 1 > limits.depth) fail("depth_exceeded");
      return c === "{" ? object(depth + 1) : array(depth + 1);
    }
    for (const [token, result] of literals)
      if (text.startsWith(token, at)) {
        at += token.length;
        return result;
      }
    numberPattern.lastIndex = at;
    const number = numberPattern.exec(text)?.[0];
    if (!number) return fail();
    at += number.length;
    const parsed = Number(number);
    return Number.isFinite(parsed) ? parsed : fail();
  };
  const object = (depth: number): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    at++;
    space();
    if (text[at] === "}") {
      at++;
      return result;
    }
    for (;;) {
      space();
      if (text[at] !== '"') fail();
      const key = string();
      space();
      if (text[at++] !== ":") fail();
      if (Object.hasOwn(result, key)) fail("duplicate_key");
      // defineProperty keeps "__proto__" an ordinary key instead of a prototype assignment.
      Object.defineProperty(result, key, { value: value(depth), enumerable: true, writable: true, configurable: true });
      space();
      const next = text[at++];
      if (next === "}") return result;
      if (next !== ",") fail();
    }
  };
  const array = (depth: number): unknown[] => {
    const result: unknown[] = [];
    at++;
    space();
    if (text[at] === "]") {
      at++;
      return result;
    }
    for (;;) {
      result.push(value(depth));
      space();
      const next = text[at++];
      if (next === "]") return result;
      if (next !== ",") fail();
    }
  };
  const result = value(0);
  space();
  if (at !== text.length) fail();
  return result;
}

// canonicalJSON encodes a request body: plain objects and arrays of finite numbers, strings,
// booleans and null only. Object keys are sorted; an undefined property is omitted; two keys
// that differ only by case are refused, because some servers fold case and would then see a
// duplicate. Anything else (a Date, a Map, a function, NaN, a cycle) is a caller error.
export function canonicalJSON(input: unknown): string {
  const seen = new Set<object>();
  const encode = (value: unknown): string => {
    if (value === null || typeof value === "boolean") return String(value);
    if (typeof value === "string") {
      if (!value.isWellFormed()) throw new MsgmcpError("validation");
      return JSON.stringify(value);
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new MsgmcpError("validation");
      return JSON.stringify(value);
    }
    if (typeof value !== "object" || seen.has(value)) throw new MsgmcpError("validation");
    seen.add(value);
    let out: string;
    if (Array.isArray(value)) out = `[${value.map(encode).join(",")}]`;
    else {
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) throw new MsgmcpError("validation");
      const keys = Object.keys(value).filter((k) => (value as Record<string, unknown>)[k] !== undefined).sort();
      const folded = new Set(keys.map((k) => k.toLowerCase()));
      if (folded.size !== keys.length) throw new MsgmcpError("validation");
      out = `{${keys.map((k) => `${encode(k)}:${encode((value as Record<string, unknown>)[k])}`).join(",")}}`;
    }
    seen.delete(value);
    return out;
  };
  return encode(input);
}
