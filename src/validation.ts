import { MsgmcpError } from "./errors.js";

export function check(ok: unknown): asserts ok {
  if (!ok) throw new MsgmcpError("validation");
}
export function visible(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    /^[!-~]+$/.test(value)
  );
}
export function origin(input: string): string {
  try {
    const url = new URL(input);
    check(
      !url.username &&
        !url.password &&
        !url.search &&
        !url.hash &&
        url.pathname === "/",
    );
    check(
      url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)),
    );
    return url.origin;
  } catch {
    throw new MsgmcpError("validation");
  }
}
export function segment(value: string): string {
  check(
    visible(value, 128) &&
      value !== "." &&
      value !== ".." &&
      !/[\\/?#%]/.test(value),
  );
  return encodeURIComponent(value);
}
