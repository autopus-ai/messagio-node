import { check } from "./validation.js";

export type QueryValue = string | number | boolean | undefined;

// queryString serialises a member read's declared parameters in a deterministic order. An
// omitted parameter is left out entirely: the server's documented default is never restated
// here, so this client cannot invent a business value such as a page size or a window.
export function queryString(values: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(values)) {
    const value = values[key];
    if (value === undefined) continue;
    check(typeof value !== "number" || Number.isFinite(value));
    params.set(key, String(value));
  }
  return params.size === 0 ? "" : "?" + params.toString();
}
// limitOf validates a caller-supplied page size against the route's declared maximum and
// leaves an omitted size absent.
export function limitOf(value: unknown, maximum: number): number | undefined {
  if (value === undefined) return undefined;
  check(Number.isInteger(value) && Number(value) >= 1 && Number(value) <= maximum);
  return value as number;
}
