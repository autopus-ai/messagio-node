import { MsgmcpError } from "./errors.js";
import { visible } from "./validation.js";
import type {
  CurrentPricing,
  Money,
  PricingRate,
  Quote,
  QuoteInput,
  WalletBalance,
  WalletEntriesPage,
  WalletEntriesQuery,
} from "./types.js";
const fail = (): never => {
  throw new MsgmcpError("protocol");
};
function object(
  value: unknown,
  required: readonly string[],
  optional?: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return fail();
  const names = Object.keys(value);
  if (
    required.some((key) => !Object.hasOwn(value, key)) ||
    names.some((key) => !required.includes(key) && !optional?.includes(key))
  )
    return fail();
  return value as Record<string, unknown>;
}
function money(
  value: unknown,
  kind: "signed" | "nonnegative" | "positive" = "nonnegative",
): Money {
  const m = object(value, ["currency", "scale", "amount_minor"]);
  if (
    m.currency !== "KRW" ||
    m.scale !== 2 ||
    !Number.isSafeInteger(m.amount_minor) ||
    (kind === "positive" && Number(m.amount_minor) < 1) ||
    (kind === "nonnegative" && Number(m.amount_minor) < 0)
  )
    return fail();
  return { currency: "KRW", scale: 2, amount_minor: m.amount_minor as number };
}
function instant(value: unknown): bigint {
  if (typeof value !== "string") return fail();
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(
    value,
  );
  if (!m || value.startsWith("0000-")) return fail();
  const ms = Date.parse(m[1] + "Z");
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19) !== m[1])
    return fail();
  const fraction = BigInt((m[2] ?? "").padEnd(9, "0"));
  if (m[1] === "0001-01-01T00:00:00" && fraction === 0n) return fail();
  return BigInt(ms) * 1000000n + fraction;
}
export function pricingResult(value: unknown): CurrentPricing {
  const root = object(value, ["as_of", "rates"]),
    asOf = instant(root.as_of);
  if (
    !Array.isArray(root.rates) ||
    root.rates.length < 2 ||
    root.rates.length > 3
  )
    return fail();
  const seen = new Set<string>();
  const rates = root.rates.map((value) => {
    const row = object(value, [
      "rate_id",
      "version_id",
      "product_code",
      "scope",
      "unit",
      "effective_from",
      "effective_until",
    ]);
    if (
      !visible(row.rate_id, 128) ||
      !visible(row.version_id, 128) ||
      !["message.sms", "message.lms", "message.mms"].includes(
        row.product_code as string,
      ) ||
      seen.has(row.product_code as string) ||
      !["GLOBAL", "WORKSPACE"].includes(row.scope as string)
    )
      return fail();
    const from = instant(row.effective_from),
      until =
        row.effective_until === null ? null : instant(row.effective_until);
    if (asOf < from || (until !== null && (until <= from || asOf >= until)))
      return fail();
    seen.add(row.product_code as string);
    return {
      ...row,
      unit: money(row.unit, "positive"),
    } as unknown as PricingRate;
  });
  if (!seen.has("message.sms") || !seen.has("message.lms")) return fail();
  return { as_of: root.as_of as string, rates };
}
