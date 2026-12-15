import { MsgmcpError } from "./errors.js";
const fail = (): never => {
  throw new MsgmcpError("protocol");
};
// A bounded JSON reader preserves integer lexemes and rejects duplicate keys. Money is always an
// integer; a member answer may also carry a finite ratio (a head-119 conversion rate), so
// fractions admits a plain decimal fraction there while every integer lexeme stays exact.
export function financeJSON(raw: string, fractions = false): unknown {
  let at = 0,
    tokens = 0;
  const space = () => {
    while (/[\x20\t\r\n]/.test(raw[at] ?? "!") && at < raw.length) at++;
  };
  function string(): string {
    const start = at++;
    while (at < raw.length) {
      const c = raw[at++];
      if (c === "\\") {
        at++;
        continue;
      }
      if (c === '"') {
        let value: unknown;
        try {
          value = JSON.parse(raw.slice(start, at));
        } catch {
          return fail();
        }
        if (typeof value !== "string" || !value.isWellFormed()) return fail();
        return value;
      }
    }
    return fail();
  }
  function value(depth: number): unknown {
    space();
    if (depth > 16 || ++tokens > 4096) return fail();
    const c = raw[at];
    if (c === '"') return string();
    if (c === "{" || c === "[") {
      const object = c === "{",
        close = object ? "}" : "]";
      const result: Record<string, unknown> | unknown[] = object
        ? Object.create(null)
        : [];
      at++;
      space();
      if (raw[at] === close) {
        at++;
        return result;
      }
      for (;;) {
        if (object) {
          space();
          if (raw[at] !== '"') return fail();
          const key = string();
          space();
          if (Object.hasOwn(result, key) || raw[at++] !== ":") return fail();
          (result as Record<string, unknown>)[key] = value(depth + 1);
        } else (result as unknown[]).push(value(depth + 1));
        space();
        const next = raw[at++];
        if (next === close) return result;
        if (next !== ",") return fail();
      }
    }
    for (const [token, result] of [
      ["true", true],
      ["false", false],
      ["null", null],
    ] as const) {
      if (raw.startsWith(token, at)) {
        at += token.length;
        return result;
      }
    }
    const number = /^-?(?:0|[1-9][0-9]*)/.exec(raw.slice(at))?.[0];
    if (!number || number === "-0" || !Number.isSafeInteger(Number(number)))
      return fail();
    at += number.length;
    const fraction = fractions ? /^\.[0-9]{1,17}/.exec(raw.slice(at))?.[0] : undefined;
    if (fraction === undefined) return Number(number);
    at += fraction.length;
    return Number(number + fraction);
  }
  const result = value(0);
  space();
  if (at !== raw.length) return fail();
  return result;
}
